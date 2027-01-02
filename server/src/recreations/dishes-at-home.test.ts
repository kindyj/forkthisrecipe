import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, recipeSchema } from '@forkthisrecipe/shared';

import type { AllowanceLimits } from '../allowance/index.ts';
import { AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { askForDish, recreatedRecipe } from '../testing/recreations.ts';
import { startTestServer, TEST_LIMITS, type TestServer } from '../testing/test-server.ts';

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

test('a dish that turns out, once written, to be one the household has costs no use', async (t) => {
  const { server, ada } = await start(t);
  const { invent } = server.recipe_ai;
  const maker_name = 'Example Diner';
  server.recipe_ai.identify = async (dish_name) => ({
    ...{ kind: 'dish', dish: { maker_name, dish_name } },
    ...{ is_search_needed: false, spend: SPEND },
  });
  const first = await recreatedRecipe(ada, 'Big One');
  server.recipe_ai.invent = (_dish, may_search) =>
    invent({ maker_name, dish_name: 'Big One' }, may_search);
  const again = await askForDish(ada, 'Large One');
  assert.equal(recipeSchema.parse(await again.json()).id, first.id);
  assert.equal(await usesLeft(ada), 4);
});

/** Holds back what the AI says of a dish until two have asked, and then lets both answers go at once. */
function answerTwoAtOnce({ recipe_ai }: TestServer, question: 'identify' | 'invent' | 'look') {
  const both_asked = Promise.withResolvers<void>();
  let asked_count = 0;
  const hold = async () => {
    asked_count += 1;
    if (asked_count === 2) both_asked.resolve();
    await both_asked.promise;
  };
  const { identify, invent, look } = recipe_ai;
  if (question === 'identify') {
    recipe_ai.identify = (dish_text) => hold().then(() => identify(dish_text));
  } else if (question === 'invent') {
    recipe_ai.invent = (...asked) => hold().then(() => invent(...asked));
  } else recipe_ai.look = () => hold().then(() => look());
}

const sendPictures = (member: TestMember) =>
  member.api('POST', '/recipes/from-pictures', {
    ...{ id: randomUUID(), pictures: [jpeg()], may_recreate_dish: true },
  });

for (const { name, is_on_site, question, ask } of [
  { name: 'the site has', is_on_site: true, question: 'identify', ask: askForDish },
  { name: 'is written for both', is_on_site: false, question: 'invent', ask: askForDish },
  { name: 'is in the pictures of both', is_on_site: true, question: 'look', ask: sendPictures },
] as const) {
  test(`a dish that ${name}, for two of a household at once, is a use of one`, async (t) => {
    const { server, ada } = await start(t);
    const bob = addMember(server, 'bob@example.test', ada.household_id);
    server.recipe_ai.look = async () => ({
      ...{ kind: 'dish', dish: { dish_name: 'Omelette', maker_name: null } },
      ...{ is_search_needed: false, spend: SPEND },
    });
    if (is_on_site) await recreatedRecipe(addMember(server, 'eve@example.test'), 'Omelette');
    server.database.run('DELETE FROM ai_uses');
    answerTwoAtOnce(server, question);

    const answers = await Promise.all([ask(ada, 'Omelette'), ask(bob, 'Omelette')]);

    assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 201]);
    const uses = server.database.all('SELECT is_free FROM ai_uses ORDER BY is_free');
    assert.deepEqual(
      uses.map(({ is_free }) => is_free),
      [0, 1],
    );
    assert.deepEqual([await usesLeft(ada), await usesLeft(bob)].sort(), [4, 5]);
  });
}

test('a request sent again after it was refused asks the AI again, and is a use again', async (t) => {
  const { server, ada } = await start(t);
  const { identify } = server.recipe_ai;
  const id = randomUUID();
  const refuse = async () => ({ kind: 'no_dish', why: 'unclear', spend: SPEND }) as const;
  server.recipe_ai.identify = refuse;
  await refusalOf(askForDish(ada, 'Soup', id), 422);
  await refusalOf(askForDish(ada, 'Soup', id), 422);
  assert.equal(await usesLeft(ada), 3);

  // The same id for something else, and again once its recipe is deleted.
  server.recipe_ai.identify = identify;
  for (const [dish_text, uses_left] of [
    ['Stew', 2],
    ['Pie', 1],
  ] as const) {
    assert.equal((await askForDish(ada, dish_text, id)).status, 201);
    assert.equal(await usesLeft(ada), uses_left);
    // Its recipe is there, so this is the same request.
    assert.equal((await askForDish(ada, dish_text, id)).status, 200);
    assert.equal(await usesLeft(ada), uses_left);
    assert.equal((await ada.api('DELETE', `/recipes/${id}`)).status, 204);
  }
});

test('a member has so many of them free a day, and then they are uses', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(ada, 'Omelette');
  for (let asked = 0; asked < 5; asked += 1) {
    assert.equal((await askForDish(ada, 'Omelette')).status, 200);
  }
  assert.equal(await usesLeft(ada), 4);
  await askForDish(ada, 'Omelette');
  assert.equal(await usesLeft(ada), 3);
  // Those of another member are counted apart.
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await askForDish(bob, 'Omelette');
  assert.equal(await usesLeft(bob), 5);

  server.clock.advance(DAY_MS);
  await askForDish(ada, 'Omelette');
  assert.equal(await usesLeft(ada), 3);
});

test('what is free is not among the uses of the whole site', async (t) => {
  const { server, ada } = await start(t, { site_uses_per_day: 2 });
  await recreatedRecipe(ada, 'Omelette');
  for (let asked = 0; asked < 5; asked += 1) await askForDish(ada, 'Omelette');
  const eve = addMember(server, 'eve@example.test');
  await recreatedRecipe(eve, 'Soup');
  assert.match(await refusalOf(askForDish(eve, 'Pie'), 429), /^Everybody together/);
});

test('the site has so many free ones a day, and then they are uses of who asks', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(ada, 'Omelette');
  const haveFree = (count: number) => {
    for (let made = 0; made < count; made += 1) {
      server.database.run(
        `INSERT INTO ai_uses (id, member_id, tier, kind, used_at_ms, is_free)
         VALUES (?, NULL, 'free', 'recreation', ?, 1)`,
        ...[randomUUID(), server.clock.now().getTime()],
      );
    }
  };
  haveFree(199);
  assert.equal((await askForDish(ada, 'Omelette')).status, 200);
  assert.equal(await usesLeft(ada), 4);
  assert.equal((await askForDish(ada, 'Omelette')).status, 200);
  assert.equal(await usesLeft(ada), 3);
  server.clock.advance(DAY_MS);
  await askForDish(ada, 'Omelette');
  assert.equal(await usesLeft(ada), 3);
});

test('a use does not say which recipe it was for', async (t) => {
  const { server, ada } = await start(t);
  const id = randomUUID();
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  await refusalOf(askForDish(ada, 'Omelette', id), 503);
  server.recipe_ai.invent = invent;
  assert.equal((await askForDish(ada, 'Omelette', id)).status, 201);
  assert.ok(!JSON.stringify(server.database.all('SELECT * FROM ai_uses')).includes(id));
});
