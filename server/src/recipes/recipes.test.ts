import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import {
  recipeContentSchema,
  recipeListSchema,
  recipeSchema,
  versionListSchema,
  versionSchema,
  type Recipe,
} from '@forkthisrecipe/shared';

import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, slowDown } from '../testing/recipe-ports.ts';
import { cook, readRecipe, refusalOf, typeRecipe } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

async function boxOf(member: TestMember, query = '') {
  return recipeListSchema.parse(await (await member.api('GET', `/recipes${query}`)).json());
}

async function addVersion(member: TestMember, recipe: Recipe, title: string, id = randomUUID()) {
  const body = { id, content: { ...PANCAKES, title }, change_summary: `Now ${title}` };
  const response = await member.api('POST', `/recipes/${recipe.id}/versions`, body);
  return { status: response.status, recipe: recipeSchema.parse(await response.json()) };
}

test('a typed recipe needs no AI, and the whole household has it', async (t) => {
  const { server, ada } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const content = { title: 'Toast', ingredients: [{ name: 'bread' }], steps: ['Toast it.'] };
  const id = randomUUID();

  const recipe = await typeRecipe(ada, { id, content });

  const now_ms = server.clock.now().getTime();
  const { current_version, versions, ...rest } = recipe;
  assert.deepEqual(rest, {
    id,
    title: 'Toast',
    current_version_number: 1,
    times_cooked: 0,
    last_cooking: null,
    open_next_time_count: 0,
    created_at_ms: now_ms,
    added_by_member_id: ada.id,
    source: null,
    recreation: null,
    where_from: null,
    versions_next_cursor: null,
    open_next_time_notes: [],
  });
  const summary = {
    id: current_version.id,
    version_number: 1,
    change_summary: null,
    made_by: 'member',
    made_by_member_id: ada.id,
    created_at_ms: now_ms,
    is_current: true,
  };
  assert.deepEqual(versions, [summary]);
  assert.deepEqual(current_version, {
    ...summary,
    content: recipeContentSchema.parse(content),
    check: null,
  });
  assert.deepEqual(await readRecipe(bob, recipe), recipe);
  assert.equal(server.recipe_ai.asked.length, 0);
  assert.deepEqual(await (await ada.api('GET', '/ai-allowance')).json(), {
    tier: 'free',
    uses_allowed: 5,
    uses_left: 5,
    renews_at_ms: Date.UTC(2026, 1, 1),
  });
});

test('a recipe sent twice is added once, typed or pasted', async (t) => {
  const { server, ada } = await start(t);
  const typed = { id: randomUUID(), content: PANCAKES };
  const pasted = { id: randomUUID(), text: 'Mix and fry.' };
  for (const [path, body] of [
    ['/recipes', typed],
    ['/recipes/from-text', pasted],
  ] as const) {
    const first = await ada.api('POST', path, body);
    const second = await ada.api('POST', path, body);
    assert.deepEqual([first.status, second.status], [201, 200]);
    assert.deepEqual(await second.json(), await first.json());
  }
  assert.equal((await boxOf(ada)).recipes.length, 2);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test('pasted text is read by the AI and credits nobody', async (t) => {
  const { server, ada } = await start(t);
  const text = 'Mix 200 g flour with salt and fry.';
  const response = await ada.api('POST', '/recipes/from-text', { id: randomUUID(), text });
  assert.equal(response.status, 201);
  const { source, current_version } = recipeSchema.parse(await response.json());
  assert.equal(source, null);
  assert.equal(current_version.made_by, 'import');
  assert.deepEqual(current_version.content, PANCAKES);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'text', about: text }]);
});

test('a recipe that is not one is refused with the field that is wrong', async (t) => {
  const { ada } = await start(t);
  const wrong = { id: randomUUID(), content: { ...PANCAKES, steps: [] } };
  assert.match(await refusalOf(ada.api('POST', '/recipes', wrong), 400), /^content\.steps: /);
  const huge = { ...PANCAKES, steps: Array(100).fill('a'.repeat(2000)) };
  const too_long = ada.api('POST', '/recipes', { id: randomUUID(), content: huge });
  assert.equal(await refusalOf(too_long, 413), 'That is too long to save.');
});

test('the box shows how each recipe went, the newest first', async (t) => {
  const { server, ada } = await start(t);
  const pancakes = await typeRecipe(ada);
  server.clock.advance(1000);
  const toast = await typeRecipe(ada, { content: { ...PANCAKES, title: 'Toast' } });
  await cook(ada, pancakes, { cooked_at_ms: 9000, verdict: 'fine', next_time_note: 'More salt' });
  await cook(ada, pancakes, { cooked_at_ms: 5000, verdict: 'never_again' });

  const { recipes, next_cursor } = await boxOf(ada);

  assert.equal(next_cursor, null);
  assert.deepEqual(
    recipes.map(({ id }) => id),
    [toast.id, pancakes.id],
  );
  assert.deepEqual(recipes[1], {
    id: pancakes.id,
    title: 'Pancakes',
    current_version_number: 1,
    times_cooked: 2,
    last_cooking: { cooked_at_ms: 9000, utc_offset_mins: -300, verdict: 'fine' },
    open_next_time_count: 1,
    created_at_ms: pancakes.created_at_ms,
  });
});

test('the box comes in pages, without losing recipes added in the same moment', async (t) => {
  const { ada } = await start(t);
  const added = new Set<string>();
  for (let number = 0; number < 53; number += 1) added.add((await typeRecipe(ada)).id);

  const first = await boxOf(ada);
  const second = await boxOf(ada, `?cursor=${first.next_cursor}`);

  assert.deepEqual([first.recipes.length, second.recipes.length], [50, 3]);
  assert.equal(second.next_cursor, null);
  const shown = [...first.recipes, ...second.recipes].map(({ id }) => id);
  assert.deepEqual(new Set(shown), added);
});

test('a cursor no list gave is refused', async (t) => {
  const { ada } = await start(t);
  const { id } = await typeRecipe(ada);
  for (const path of ['/recipes', `/recipes/${id}/versions`, `/recipes/${id}/cookings`]) {
    for (const cursor of ['x', '', '1&cursor=2']) {
      assert.match(await refusalOf(ada.api('GET', `${path}?cursor=${cursor}`), 400), /^cursor: /);
    }
  }
});

test('a version written by hand is the current one, and the older are kept', async (t) => {
  const { ada } = await start(t);
  const first = await typeRecipe(ada);

  const { status, recipe } = await addVersion(ada, first, 'Thin pancakes');

  assert.equal(status, 201);
  assert.equal(recipe.title, 'Thin pancakes');
  assert.equal(recipe.current_version_number, 2);
  assert.deepEqual(
    recipe.versions.map(({ version_number, change_summary, made_by, is_current }) => [
      ...[version_number, change_summary, made_by, is_current],
    ]),
    [
      [2, 'Now Thin pancakes', 'member', true],
      [1, null, 'member', false],
    ],
  );
  const path = `/recipes/${first.id}/versions/${first.current_version.id}`;
  const kept = versionSchema.parse(await (await ada.api('GET', path)).json());
  assert.deepEqual(kept, { ...first.current_version, is_current: false });
});

test('a version sent twice is added once, and its id serves one recipe', async (t) => {
  const { ada } = await start(t);
  const [recipe, other] = [await typeRecipe(ada), await typeRecipe(ada)];
  const id = randomUUID();
  await addVersion(ada, recipe, 'Thin', id);
  const again = await addVersion(ada, recipe, 'Thin', id);
  assert.deepEqual([again.status, again.recipe.versions.length], [200, 2]);

  const body = { id, content: PANCAKES, change_summary: 'x' };
  const elsewhere = ada.api('POST', `/recipes/${other.id}/versions`, body);
  assert.match(await refusalOf(elsewhere, 409), /another recipe/);
});

test('any version can be made current again, and the next is numbered after the last', async (t) => {
  const { ada } = await start(t);
  const first = await typeRecipe(ada);
  await addVersion(ada, first, 'Thin');
  const path = `/recipes/${first.id}/current-version`;

  const response = await ada.api('PUT', path, { version_id: first.current_version.id });

  assert.equal(response.status, 200);
  const recipe = recipeSchema.parse(await response.json());
  assert.deepEqual([recipe.title, recipe.current_version_number], ['Pancakes', 1]);
  assert.deepEqual(
    recipe.versions.map(({ is_current }) => is_current),
    [false, true],
  );
  const { recipe: third } = await addVersion(ada, first, 'Thick');
  assert.equal(third.current_version_number, 3);

  const other = await typeRecipe(ada);
  for (const version_id of [other.current_version.id, randomUUID()]) {
    assert.match(await refusalOf(ada.api('PUT', path, { version_id }), 404), /That version/);
  }
});

test('versions come in pages', async (t) => {
  const { ada } = await start(t);
  const recipe = await typeRecipe(ada);
  for (let number = 0; number < 51; number += 1) await addVersion(ada, recipe, 'More');

  const { versions, versions_next_cursor } = await readRecipe(ada, recipe);
  const path = `/recipes/${recipe.id}/versions?cursor=${versions_next_cursor}`;
  const rest = versionListSchema.parse(await (await ada.api('GET', path)).json());

  assert.equal(versions.length, 50);
  assert.deepEqual(
    rest.versions.map(({ version_number }) => version_number),
    [2, 1],
  );
  assert.equal(rest.next_cursor, null);
});

test('a deleted recipe is gone with its versions and cookings, and not the others', async (t) => {
  const { server, ada } = await start(t);
  const [recipe, other] = [await typeRecipe(ada), await typeRecipe(ada)];
  await cook(ada, recipe, { change_note: 'Half the salt' });

  assert.equal((await ada.api('DELETE', `/recipes/${recipe.id}`)).status, 204);

  for (const [method, path] of [
    ['GET', ''],
    ['DELETE', ''],
    ['GET', '/versions'],
    ['GET', '/cookings'],
  ] as const) {
    const answer = ada.api(method, `/recipes/${recipe.id}${path}`);
    assert.equal(await refusalOf(answer, 404), 'That recipe is not in your recipe box.');
  }
  const rows = (table: string) => server.database.all(`SELECT id FROM ${table}`).length;
  assert.deepEqual(['recipes', 'recipe_versions', 'cookings'].map(rows), [1, 1, 0]);
  assert.equal((await readRecipe(ada, other)).id, other.id);
});

test('pasted text sent twice at once is read once, and is one recipe', async (t) => {
  const { server, ada } = await start(t);
  slowDown(server.recipe_ai);
  const pasted = { id: randomUUID(), text: 'Mix and fry.' };
  const send = () => ada.api('POST', '/recipes/from-text', pasted);

  const answers = await Promise.all([send(), send()]);

  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 201]);
  const [first, second] = await Promise.all(answers.map((answer) => answer.json()));
  assert.deepEqual(first, second);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(server.database.all('SELECT id FROM ai_uses').length, 1);
});

test('two households may paste text under one id at once, each with its own reading', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  slowDown(server.recipe_ai);
  const pasted = { id: randomUUID(), text: 'Mix and fry.' };
  const answers = await Promise.all(
    [ada, eve].map((member) => member.api('POST', '/recipes/from-text', pasted)),
  );
  assert.deepEqual(
    answers.map(({ status }) => status),
    [201, 201],
  );
  assert.equal(server.recipe_ai.asked.length, 2);
});
