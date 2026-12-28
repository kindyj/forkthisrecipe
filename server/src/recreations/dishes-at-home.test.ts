import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, recipeSchema } from '@forkthisrecipe/shared';

import type { AllowanceLimits } from '../allowance/index.ts';
import { AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { askForDish, recreatedRecipe } from '../testing/recreations.ts';
import { startTestServer, TEST_LIMITS } from '../testing/test-server.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

async function start(t: TestContext, limits: Partial<AllowanceLimits> = {}) {
  const allowance_limits = { ...TEST_LIMITS, ...limits };
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

async function usesLeft(member: TestMember) {
  const allowance = await (await member.api('GET', '/ai-allowance')).json();
  return aiAllowanceSchema.parse(allowance).uses_left;
}

test('a dish the household has already costs no use, and gives the recipe it has', async (t) => {
  const { server, ada } = await start(t);
  const first = await recreatedRecipe(ada, 'Omelette');
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  assert.equal(await usesLeft(ada), 4);

  const id = randomUUID();
  for (const [member, uses_left] of [
    [ada, 4],
    [ada, 4],
    [bob, 5],
  ] as const) {
    const again = await askForDish(member, 'omelette', id);
    assert.equal(again.status, 200);
    assert.equal(recipeSchema.parse(await again.json()).id, first.id);
    assert.equal(await usesLeft(member), uses_left);
  }
  // What the AI was paid for is still kept.
  const uses = server.database.all('SELECT is_free, input_tokens FROM ai_uses');
  assert.deepEqual(
    uses.map(({ is_free, input_tokens }) => [is_free, input_tokens]),
    [
      [0, 2400],
      [1, 1200],
      [1, 1200],
      [1, 1200],
    ],
  );
});

test('a dish that only another household has costs a use', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(addMember(server, 'eve@example.test'), 'Omelette');
  await recreatedRecipe(ada, 'Omelette');
  assert.equal(await usesLeft(ada), 4);
});

test('a request that was refused costs one use, however often it is sent', async (t) => {
  const { server, ada } = await start(t, { free_uses_per_month: 1 });
  server.recipe_ai.identify = async () => ({ kind: 'no_dish', why: 'unclear', spend: SPEND });
  const id = randomUUID();
  for (let sent = 0; sent < 3; sent += 1) {
    await refusalOf(askForDish(ada, 'Soup', id), 422);
    assert.equal(await usesLeft(ada), 0);
  }
  server.recipe_ai.identify = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  await refusalOf(askForDish(ada, 'Soup', id), 503);
  const uses = server.database.all('SELECT is_free FROM ai_uses');
  assert.deepEqual(
    uses.map(({ is_free }) => is_free),
    [0, 1, 1, 1],
  );

  assert.match(await refusalOf(askForDish(ada, 'Soup'), 429), /You have used your 1 AI uses/);
});

test('a request that is sent more than 20 times a day is a use again', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.identify = async () => ({ kind: 'no_dish', why: 'unclear', spend: SPEND });
  const id = randomUUID();
  for (let sent = 0; sent < 21; sent += 1) await refusalOf(askForDish(ada, 'Soup', id), 422);
  assert.equal(await usesLeft(ada), 4);
  await refusalOf(askForDish(ada, 'Soup', id), 422);
  assert.equal(await usesLeft(ada), 3);
});

test('the same id from another member is another request', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  server.recipe_ai.identify = async () => ({ kind: 'no_dish', why: 'unclear', spend: SPEND });
  const id = randomUUID();
  await refusalOf(askForDish(ada, 'Soup', id), 422);
  await refusalOf(askForDish(eve, 'Soup', id), 422);
  assert.deepEqual([await usesLeft(ada), await usesLeft(eve)], [4, 4]);
});

test('a member has so many of them free a day, and then they are uses', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(ada, 'Omelette');
  for (let asked = 0; asked < 20; asked += 1) {
    assert.equal((await askForDish(ada, 'Omelette')).status, 200);
  }
  assert.equal(await usesLeft(ada), 4);
  await askForDish(ada, 'Omelette');
  assert.equal(await usesLeft(ada), 3);

  server.clock.advance(DAY_MS);
  await askForDish(ada, 'Omelette');
  assert.equal(await usesLeft(ada), 3);
});

test('what is free is not among the uses of the whole site', async (t) => {
  const { server, ada } = await start(t, { site_uses_per_day: 2 });
  await recreatedRecipe(ada, 'Omelette');
  await askForDish(ada, 'Omelette');
  await askForDish(ada, 'Omelette');
  await recreatedRecipe(addMember(server, 'eve@example.test'), 'Soup');
  const bob = addMember(server, 'bob@example.test');
  assert.match(await refusalOf(askForDish(bob, 'Stew'), 429), /^Everybody together/);
});

test('a use does not say which recipe it was for', async (t) => {
  const { server, ada } = await start(t);
  const { id } = await recreatedRecipe(ada, 'Omelette');
  await askForDish(ada, 'Omelette');
  assert.ok(!JSON.stringify(server.database.all('SELECT * FROM ai_uses')).includes(id));
  const uses = server.database.all('SELECT request_id FROM ai_uses');
  assert.deepEqual(
    uses.map(({ request_id }) => request_id),
    [null, null],
  );
});
