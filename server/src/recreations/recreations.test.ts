import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, recipeSchema, type NamedDish } from '@forkthisrecipe/shared';

import { AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, slowDown, SPEND, WEB_SEARCH } from '../testing/recipe-ports.ts';
import { cook, readRecipe, refusalOf } from '../testing/recipes.ts';
import { askForDish, recreatedRecipe } from '../testing/recreations.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';

const BIG_ONE: NamedDish = { maker_name: 'Example Diner', dish_name: 'Big One' };

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  const [ada, eve] = [addMember(server, 'ada@example.test'), addMember(server, 'eve@example.test')];
  return { server, ada, eve };
}

/** Whatever is typed names the Big One, which the AI does not know without a search. */
function knowOnlyByName({ recipe_ai }: TestServer) {
  recipe_ai.identify = async () => ({
    ...{ kind: 'dish', dish: BIG_ONE, is_search_needed: true, spend: SPEND },
  });
}

async function usesLeft(member: TestMember) {
  const allowance = await (await member.api('GET', '/ai-allowance')).json();
  return aiAllowanceSchema.parse(allowance).uses_left;
}

const rowsOf = ({ database }: TestServer, table: string) =>
  database.all(`SELECT * FROM ${table}`).map((row) => ({ ...row }));
const askedKinds = ({ recipe_ai }: TestServer) => recipe_ai.asked.map(({ kind }) => kind);

test('a dish the AI knows is recreated without a search, for one use', async (t) => {
  const { server, ada } = await start(t);

  const recipe = await recreatedRecipe(ada, 'Omelette');

  assert.equal(recipe.title, 'Homemade Omelette');
  const { recreation_id = '', ...credit } = recipe.recreation ?? {};
  assert.deepEqual(credit, { dish_name: 'Omelette', maker_name: null, is_removed: false });
  assert.match(recreation_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual([recipe.source, recipe.where_from, recipe.web_search], [null, null, null]);
  assert.deepEqual(askedKinds(server), ['dish', 'recreation']);
  assert.equal(await usesLeft(ada), 4);
  const [use] = rowsOf(server, 'ai_uses');
  // Both questions together.
  assert.deepEqual([use?.kind, use?.input_tokens], ['recreation', 2 * 1200]);
});

test('a dish it does not know is searched for, still for one use, and only the asker sees the search', async (t) => {
  const { server, ada, eve } = await start(t);
  knowOnlyByName(server);

  const recipe = await recreatedRecipe(ada, 'that big one');

  assert.deepEqual(recipe.web_search, WEB_SEARCH);
  assert.deepEqual(askedKinds(server), ['dish', 'searching recreation']);
  assert.equal(await usesLeft(ada), 4);
  const { web_search, ...kept } = recipe;
  assert.ok(web_search);
  assert.deepEqual(await readRecipe(ada, recipe), kept);
  assert.equal((await recreatedRecipe(eve, 'that big one')).web_search, null);
  const tables = server.database.all("SELECT name FROM sqlite_schema WHERE type = 'table'");
  const everything = JSON.stringify(tables.map(({ name }) => rowsOf(server, String(name))));
  assert.ok(!everything.includes('Suggested searches'));
});

test('another household that asks for the same dish is given the one that is kept', async (t) => {
  const { server, ada, eve } = await start(t);
  knowOnlyByName(server);
  const first = await recreatedRecipe(ada, 'that big one');
  server.recipe_ai.asked = [];

  const second = await recreatedRecipe(eve, 'the big one of that diner');

  assert.deepEqual(askedKinds(server), ['dish']);
  assert.deepEqual(second.recreation, first.recreation);
  assert.deepEqual(second.current_version.content, first.current_version.content);
  assert.equal(await usesLeft(eve), 4);
  // Nothing in the answer says that somebody asked before, or who.
  const answer = JSON.stringify(second);
  for (const hers of [ada.id, ada.household_id, first.id]) assert.ok(!answer.includes(hers));
});

test('asked for by its whole name, a kept dish needs no question to the AI, and is one use', async (t) => {
  const { server, ada, eve } = await start(t);
  knowOnlyByName(server);
  await recreatedRecipe(ada, 'that big one');
  server.recipe_ai.asked = [];

  await recreatedRecipe(eve, 'EXAMPLE DINER big one');

  assert.deepEqual(server.recipe_ai.asked, []);
  assert.equal(await usesLeft(eve), 4);
});

test('a dish is also found by the other names the AI gave it, of the same maker', async (t) => {
  const { server, ada, eve } = await start(t);
  knowOnlyByName(server);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async (...asked) => ({
    ...(await invent(...asked)),
    other_names: ['Number 1'],
  });
  const { recreation } = await recreatedRecipe(ada, 'that big one');
  server.recipe_ai.asked = [];

  assert.deepEqual((await recreatedRecipe(eve, 'example diner number 1')).recreation, recreation);
  assert.deepEqual(server.recipe_ai.asked, []);
});

test('when the AI learns that a dish is one the site has, the one that is kept stands', async (t) => {
  const { server, ada, eve } = await start(t);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = (_dish, may_search) => invent(BIG_ONE, may_search);
  const first = await recreatedRecipe(ada, 'Big Old One');
  server.recipe_ai.invent = async (dish, may_search) => ({
    ...(await invent(BIG_ONE, may_search)),
    content: { ...PANCAKES, title: `Another ${dish.dish_name}` },
  });

  const second = await recreatedRecipe(eve, 'Large One');

  assert.equal(second.title, first.title);
  assert.deepEqual(second.recreation, first.recreation);
  assert.equal(rowsOf(server, 'recreations').length, 1);
  // The name it was asked for by leads there from now on.
  server.recipe_ai.asked = [];
  await recreatedRecipe(addMember(server, 'bob@example.test'), 'Large One');
  assert.deepEqual(server.recipe_ai.asked, []);
});

test('what a member typed reaches neither the question for the recipe nor the database', async (t) => {
  const { server, ada } = await start(t);
  knowOnlyByName(server);

  await recreatedRecipe(ada, 'the big one my cousin Zed raves about');

  assert.equal(server.recipe_ai.asked.at(-1)?.about, 'Example Diner Big One');
  const tables = server.database.all("SELECT name FROM sqlite_schema WHERE type = 'table'");
  const everything = JSON.stringify(tables.map(({ name }) => rowsOf(server, String(name))));
  assert.ok(!everything.includes('Zed') && !everything.includes('zed raves'));
});

test('a household that asks for a dish it has gets the recipe it has', async (t) => {
  const { ada } = await start(t);
  const first = await recreatedRecipe(ada, 'Omelette');
  const again = await askForDish(ada, 'omelette');
  assert.equal(again.status, 200);
  assert.equal(recipeSchema.parse(await again.json()).id, first.id);
});

test('a copy is a recipe like any other: cooked, rewritten and forked, and the kept one stays', async (t) => {
  const { server, ada } = await start(t);
  const recipe = await recreatedRecipe(ada, 'Omelette');
  await cook(ada, recipe, { change_note: 'Less salt' });
  const forked = await ada.api('POST', `/recipes/${recipe.id}/versions`, {
    ...{ id: randomUUID(), content: { ...PANCAKES, title: 'Our own' }, change_summary: 'Ours' },
  });
  assert.equal(forked.status, 201);

  const changed = await readRecipe(ada, recipe);
  assert.equal(changed.current_version_number, 3);
  assert.deepEqual(changed.recreation, recipe.recreation);
  const page = await server.api('GET', `/recreations/${recipe.recreation?.recreation_id}`);
  assert.match(await page.text(), /Homemade Omelette/);
});

for (const [why, words] of [
  ['no_food', /^That does not name a dish\./],
  ['unclear', /could not be identified, so nothing was saved\. Add more detail/],
] as const) {
  test(`a text that names no dish (${why}) saves nothing, and is a use`, async (t) => {
    const { server, ada } = await start(t);
    server.recipe_ai.identify = async () => ({ kind: 'no_dish', why, spend: SPEND });
    assert.match(await refusalOf(askForDish(ada, 'Omelette'), 422), words);
    assert.deepEqual([rowsOf(server, 'recipes'), rowsOf(server, 'recreations')], [[], []]);
    assert.equal(await usesLeft(ada), 4);
  });
}

test('a dish that is not known is searched for before it is refused, and nothing is saved', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async () => ({ kind: 'unknown', web_search: null, spend: SPEND });

  const refusal = await refusalOf(askForDish(ada, 'Omelette'), 422);

  assert.match(refusal, /could not be identified, so nothing was saved/);
  assert.deepEqual(askedKinds(server), ['dish', 'recreation', 'searching recreation']);
  assert.deepEqual([rowsOf(server, 'recipes'), rowsOf(server, 'recreations')], [[], []]);
  assert.equal(await usesLeft(ada), 4);
  assert.equal(rowsOf(server, 'ai_uses')[0]?.input_tokens, 3 * 1200);
});

test('a failure after a question was paid for is a use, with what was paid', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async () => {
    throw new Error('the AI is away');
  };
  assert.match(await refusalOf(askForDish(ada, 'Omelette'), 503), /could not read that just now/);
  assert.equal(await usesLeft(ada), 4);
  assert.equal(rowsOf(server, 'ai_uses')[0]?.input_tokens, 1200);

  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  await refusalOf(askForDish(ada, 'Omelette'), 503);
  assert.equal(rowsOf(server, 'ai_uses')[1]?.input_tokens, 2400);
});

test('when the first question was not sent, no use is taken', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.identify = async () => {
    throw new Error('the AI is away');
  };
  await refusalOf(askForDish(ada, 'Omelette'), 503);
  assert.equal(await usesLeft(ada), 5);
});

test('sent twice, even at once, a dish is recreated once', async (t) => {
  const { server, ada } = await start(t);
  slowDown(server.recipe_ai);
  const id = randomUUID();
  const answers = await Promise.all([
    askForDish(ada, 'Omelette', id),
    askForDish(ada, 'Omelette', id),
  ]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 201]);
  assert.deepEqual(askedKinds(server), ['dish', 'recreation']);
  assert.equal(await usesLeft(ada), 4);
});

test('two households that ask at the same moment end with the same recreation', async (t) => {
  const { server, ada, eve } = await start(t);
  slowDown(server.recipe_ai);
  const [one, other] = await Promise.all([
    recreatedRecipe(ada, 'Omelette'),
    recreatedRecipe(eve, 'Omelette'),
  ]);
  assert.deepEqual(one.recreation, other.recreation);
  assert.equal(rowsOf(server, 'recreations').length, 1);
});

test('a member who left meanwhile gets a refusal, and the recreation is kept', async (t) => {
  const { server, ada } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async (...asked) => {
    await bob.api('POST', '/household/leave');
    return invent(...asked);
  };
  assert.match(await refusalOf(askForDish(bob, 'Omelette'), 409), /You left the household/);
  assert.equal(rowsOf(server, 'recipes').length, 0);
  assert.equal(rowsOf(server, 'recreations').length, 1);
});
