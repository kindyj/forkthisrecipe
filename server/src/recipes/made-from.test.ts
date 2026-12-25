import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { versionSchema, type Recipe } from '@forkthisrecipe/shared';

import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, SPEND } from '../testing/recipe-ports.ts';
import { cook, cookingOf, readRecipe, refusalOf, typeRecipe } from '../testing/recipes.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';

/** A server whose AI answers a check with the titles of the two recipes it was given. */
async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  server.recipe_ai.inspect = async (content, earlier) => ({
    check: { summary: `${content.title} after ${earlier?.title ?? 'nothing'}`, findings: [] },
    spend: SPEND,
  });
  server.recipe_ai.revise = async (content, change_note) => ({
    kind: 'recipe',
    content: { ...content, title: `${content.title}, ${change_note}` },
    change_summary: change_note,
    spend: SPEND,
  });
  const ada = addMember(server, 'ada@example.test');
  return { server, ada, recipe: await typeRecipe(ada) };
}

interface Writing {
  id?: string;
  made_from_version_id?: string;
}

const sendVersion = (member: TestMember, recipe: Recipe, title: string, fields: Writing = {}) =>
  member.api('POST', `/recipes/${recipe.id}/versions`, {
    ...{ id: randomUUID(), content: { ...PANCAKES, title }, change_summary: `Now ${title}` },
    ...fields,
  });

async function addVersion(member: TestMember, recipe: Recipe, title: string, fields?: Writing) {
  const response = await sendVersion(member, recipe, title, fields);
  assert.equal(response.status, 201);
  return (await readRecipe(member, recipe)).current_version.id;
}

/** Which recipes the AI is given when a version is checked. */
async function givenToCheck(member: TestMember, recipe: Recipe, version_id: string) {
  const path = `/recipes/${recipe.id}/versions/${version_id}/check`;
  const response = await member.api('POST', path);
  assert.equal(response.status, 200);
  return versionSchema.parse(await response.json()).check?.summary;
}

function madeFrom({ database }: TestServer, version_id: string) {
  return database.get('SELECT made_from_version_id FROM recipe_versions WHERE id = ?', version_id)
    ?.made_from_version_id;
}

test('a version by hand records the one it was made from, though another was added since', async (t) => {
  const { server, ada, recipe } = await start(t);
  const first_id = recipe.current_version.id;
  await addVersion(ada, recipe, 'Thin', { made_from_version_id: first_id });

  const third_id = await addVersion(ada, recipe, 'Thick', { made_from_version_id: first_id });

  assert.equal(madeFrom(server, third_id), first_id);
  assert.equal(await givenToCheck(ada, recipe, third_id), 'Thick after Pancakes');
});

test('a fork of an older version made ours again is checked against that version', async (t) => {
  const { server, ada, recipe } = await start(t);
  const second_id = await addVersion(ada, recipe, 'Thin');
  await addVersion(ada, recipe, 'Thick');
  const path = `/recipes/${recipe.id}/current-version`;
  assert.equal((await ada.api('PUT', path, { version_id: second_id })).status, 200);

  const { current_version: ours } = await readRecipe(ada, recipe);
  const fork_id = await addVersion(ada, recipe, 'Crisp', { made_from_version_id: ours.id });

  assert.equal(madeFrom(server, fork_id), second_id);
  assert.equal(await givenToCheck(ada, recipe, fork_id), 'Crisp after Thin');
});

test('a version from a cooking records the one cooked, also once the cooking is deleted', async (t) => {
  const { server, ada, recipe } = await start(t);
  await addVersion(ada, recipe, 'Thin');
  // Version 1 is cooked, though version 2 is current.
  const { cooking } = await cook(ada, recipe, { change_note: 'less salt' });
  const third_id = cooking.new_version_id ?? '';
  assert.equal(madeFrom(server, third_id), recipe.current_version.id);

  assert.equal((await ada.api('DELETE', `/cookings/${cooking.id}`)).status, 204);

  assert.equal(await givenToCheck(ada, recipe, third_id), 'Pancakes, less salt after Pancakes');
});

test('where nothing was recorded it is the version cooked, or else the one before', async (t) => {
  const { server, ada, recipe } = await start(t);
  const second_id = await addVersion(ada, recipe, 'Thin');
  const { cooking } = await cook(ada, recipe, { change_note: 'less salt' });
  const third_id = cooking.new_version_id ?? '';
  // As a version made before this was recorded has it.
  server.database.run('UPDATE recipe_versions SET made_from_version_id = NULL');

  const first_id = recipe.current_version.id;
  assert.equal(await givenToCheck(ada, recipe, first_id), 'Pancakes after nothing');
  assert.equal(await givenToCheck(ada, recipe, second_id), 'Thin after Pancakes');
  assert.equal(await givenToCheck(ada, recipe, third_id), 'Pancakes, less salt after Pancakes');
  await ada.api('DELETE', `/cookings/${cooking.id}`);
  assert.equal(await givenToCheck(ada, recipe, third_id), 'Pancakes, less salt after Thin');
});

test('a version is made only from another of the same recipe', async (t) => {
  const { ada, recipe } = await start(t);
  const other = await typeRecipe(ada);
  const id = randomUUID();
  for (const made_from_version_id of [other.current_version.id, randomUUID(), id]) {
    const answer = sendVersion(ada, recipe, 'Thin', { id, made_from_version_id });
    assert.equal(await refusalOf(answer, 404), 'That version is not in your recipe box.');
  }
  const wrong = sendVersion(ada, recipe, 'Thin', { made_from_version_id: 'x' });
  assert.match(await refusalOf(wrong, 400), /^made_from_version_id: /);
  assert.deepEqual(await readRecipe(ada, recipe), recipe);
});

test('a version sent twice keeps what it was first made from', async (t) => {
  const { server, ada, recipe } = await start(t);
  const id = randomUUID();
  const first_id = recipe.current_version.id;
  await addVersion(ada, recipe, 'Thin', { id, made_from_version_id: first_id });
  const again = await sendVersion(ada, recipe, 'Thin', { id, made_from_version_id: id });
  assert.equal(again.status, 200);
  assert.equal(madeFrom(server, id), first_id);
});

test('two households with the same ids are each checked against their own', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  const [recipe_id, second_id, third_id, fourth_id] = Array.from({ length: 4 }, () => randomUUID());
  const fill = async (member: TestMember, name: string, made_from_version_id?: string) => {
    const content = { ...PANCAKES, title: `${name} 1` };
    const recipe = await typeRecipe(member, { id: recipe_id, content });
    await addVersion(member, recipe, `${name} 2`, { id: second_id });
    await addVersion(member, recipe, `${name} 3`, { id: third_id });
    await addVersion(member, recipe, `${name} 4`, { id: fourth_id, made_from_version_id });
    return recipe;
  };
  const adas = await fill(ada, 'Ada', second_id);
  const eves = await fill(eve, 'Eve');

  assert.equal(await givenToCheck(ada, adas, fourth_id ?? ''), 'Ada 4 after Ada 2');
  assert.equal(await givenToCheck(eve, eves, fourth_id ?? ''), 'Eve 4 after Eve 3');
});

test('a cooking put back with another version while the AI rewrites: no version is made', async (t) => {
  const { server, ada, recipe } = await start(t);
  const second_id = await addVersion(ada, recipe, 'Thin');
  const sent = cookingOf(recipe, { change_note: 'less salt' });
  const { revise } = server.recipe_ai;
  server.recipe_ai.revise = async (...asked) => {
    await ada.api('DELETE', `/cookings/${sent.id}`);
    await cook(ada, recipe, { id: sent.id, version_id: second_id });
    return revise(...asked);
  };

  const answer = ada.api('POST', `/recipes/${recipe.id}/cookings`, sent);

  assert.equal(await refusalOf(answer, 404), 'That cooking is not in your recipe box.');
  assert.equal((await readRecipe(ada, recipe)).current_version.id, second_id);
});
