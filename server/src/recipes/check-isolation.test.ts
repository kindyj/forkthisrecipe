import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { versionSchema } from '@forkthisrecipe/shared';

import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, SPEND } from '../testing/recipe-ports.ts';
import { cook, typeRecipe } from '../testing/recipes.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';

const recipe_id = randomUUID();
const [second_id, third_id, fourth_id] = [randomUUID(), randomUUID(), randomUUID()];

/** A recipe of four versions, all but the first under ids that the other household uses too. */
async function fillBox(member: TestMember, name: string) {
  const content = (number: number) => ({ ...PANCAKES, title: `${name} ${number}` });
  const recipe = await typeRecipe(member, { id: recipe_id, content: content(1) });
  for (const [index, id] of [second_id, third_id, fourth_id].entries()) {
    const body = { id, content: content(index + 2), change_summary: 'Changed' };
    const response = await member.api('POST', `/recipes/${recipe_id}/versions`, body);
    assert.equal(response.status, 201);
  }
  return recipe;
}

const checkPath = (version_id: string) => `/recipes/${recipe_id}/versions/${version_id}/check`;

/** Who asks for a check, and of which version. */
type Asking = [TestMember, string];

/**
 * Sends a second request for a check while the AI works on the first, and gives what each was told,
 * which here is the title the AI was given. The first answer is held until the second request has
 * read its version: from there it joins a check or starts its own without waiting.
 */
async function checkAtOnce(server: TestServer, first: Asking, second: Asking) {
  const asked = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  server.recipe_ai.inspect = async (content) => {
    if (server.recipe_ai.asked.length === 1) {
      asked.resolve();
      await released.promise;
    }
    return { check: { summary: content.title, findings: [] }, spend: SPEND };
  };
  const ask = async ([member, version_id]: Asking) => {
    const response = await member.api('POST', checkPath(version_id));
    assert.equal(response.status, 200);
    return versionSchema.parse(await response.json()).check?.summary;
  };

  const first_told = ask(first);
  await asked.promise;
  server.database.interrupt(/FROM recipe_versions/, released.resolve);
  const second_told = ask(second);
  // A second request that has its answer has no more need of the first being held.
  void second_told.finally(released.resolve);
  return Promise.all([first_told, second_told]);
}

test('two households with the same ids each have their own checks and earlier versions', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const eve = addMember(server, 'eve@example.test');
  await fillBox(ada, 'Ada');
  const { cooking } = await cook(eve, await fillBox(eve, 'Eve'));
  // Only Eve's fourth version was made by a cooking, of her first.
  server.database.run(
    'UPDATE cookings SET new_version_id = ? WHERE household_id = ? AND id = ?',
    ...[fourth_id, eve.household_id, cooking.id],
  );
  server.recipe_ai.inspect = async (content, earlier) => ({
    check: { summary: `${content.title} after ${earlier?.title}`, findings: [] },
    spend: SPEND,
  });
  const summaryOf = async (member: TestMember, method: string, version_id: string) => {
    const path = `/recipes/${recipe_id}/versions/${version_id}${method === 'POST' ? '/check' : ''}`;
    const response = await member.api(method, path);
    assert.equal(response.status, 200);
    return versionSchema.parse(await response.json()).check?.summary;
  };

  assert.equal(await summaryOf(ada, 'POST', second_id), 'Ada 2 after Ada 1');
  assert.equal(await summaryOf(eve, 'GET', second_id), undefined);
  assert.equal(await summaryOf(eve, 'POST', second_id), 'Eve 2 after Eve 1');
  assert.equal(await summaryOf(ada, 'POST', third_id), 'Ada 3 after Ada 2');
  assert.equal(await summaryOf(eve, 'POST', third_id), 'Eve 3 after Eve 2');
  assert.equal(await summaryOf(ada, 'POST', fourth_id), 'Ada 4 after Ada 3');
  assert.equal(await summaryOf(eve, 'POST', fourth_id), 'Eve 4 after Eve 1');

  assert.equal(await summaryOf(ada, 'GET', third_id), 'Ada 3 after Ada 2');
  assert.equal(await summaryOf(eve, 'GET', third_id), 'Eve 3 after Eve 2');
});

test('two households with the same ids, checking at once, each get their own check', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const eve = addMember(server, 'eve@example.test');
  await fillBox(ada, 'Ada');
  await fillBox(eve, 'Eve');

  const told = await checkAtOnce(server, [ada, second_id], [eve, second_id]);

  assert.deepEqual(told, ['Ada 2', 'Eve 2']);
  const uses = server.database.all('SELECT member_id FROM ai_uses');
  assert.deepEqual(uses.map((use) => use.member_id).sort(), [ada.id, eve.id].sort());
});

test('two versions of one recipe, checked at once, each get their own check', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  await fillBox(ada, 'Ada');

  const told = await checkAtOnce(server, [ada, second_id], [ada, third_id]);

  assert.deepEqual(told, ['Ada 2', 'Ada 3']);
});

test('two members of one household, checking at once, each get a check of their own', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await fillBox(ada, 'Ada');

  const told = await checkAtOnce(server, [ada, second_id], [bob, second_id]);

  assert.deepEqual(told, ['Ada 2', 'Ada 2']);
  assert.equal(server.recipe_ai.asked.length, 2);
  const uses = server.database.all('SELECT member_id FROM ai_uses');
  assert.deepEqual(uses.map((use) => use.member_id).sort(), [ada.id, bob.id].sort());
});
