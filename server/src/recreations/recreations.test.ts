import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, type NamedDish } from '@forkthisrecipe/shared';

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

test('of what was typed nothing is stored or logged but the two names', async (t) => {
  const { server, ada } = await start(t);
  knowOnlyByName(server);
  await recreatedRecipe(ada, 'the big one we had at the seaside');
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  server.recipe_ai.identify = async () => ({
    ...{ kind: 'dish', dish: { maker_name: null, dish_name: 'Pie' } },
    ...{ is_search_needed: false, spend: SPEND },
  });
  await refusalOf(askForDish(ada, 'that pie from the seaside'), 503);
  server.recipe_ai.identify = async () => ({ kind: 'no_dish', why: 'unclear', spend: SPEND });
  await refusalOf(askForDish(ada, 'something from the seaside'), 422);

  const tables = server.database.all("SELECT name FROM sqlite_schema WHERE type = 'table'");
  const everything = JSON.stringify(tables.map(({ name }) => rowsOf(server, String(name))));
  assert.ok(everything.includes(BIG_ONE.dish_name));
  assert.ok(!everything.includes('seaside'));
  assert.equal(server.logged_errors.length, 1);
  assert.ok(!server.logged_errors.map(String).join().includes('seaside'));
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

/** Has the AI write another dish than the one it was given, under the names in `proper`. */
function writeAs({ recipe_ai }: TestServer, proper: (dish: NamedDish) => NamedDish) {
  const { invent } = recipe_ai;
  recipe_ai.invent = (dish, may_search) => invent(proper(dish), may_search);
}

/** What is typed as "maker: dish" names the two, and anything else a dish that is nobody's. */
function readMakers({ recipe_ai }: TestServer) {
  recipe_ai.identify = async (dish_text) => {
    const [first = '', second] = dish_text.split(': ');
    const dish =
      second === undefined
        ? { maker_name: null, dish_name: first }
        : { maker_name: first, dish_name: second };
    return { kind: 'dish', dish, is_search_needed: false, spend: SPEND };
  };
}

test('a dish of a maker is another than nobody’s dish of the same words', async (t) => {
  const { server, ada, eve } = await start(t);
  readMakers(server);
  const nobodys = await recreatedRecipe(ada, 'Example Diner Big One');
  const makers = await recreatedRecipe(eve, 'Example Diner: Big One');
  assert.notEqual(makers.recreation?.recreation_id, nobodys.recreation?.recreation_id);
  assert.equal(makers.recreation?.maker_name, 'Example Diner');
});

test('a dish is given again by the name it was asked for by, when its maker calls it otherwise', async (t) => {
  const { server, ada, eve } = await start(t);
  readMakers(server);
  writeAs(server, () => BIG_ONE);
  const first = await recreatedRecipe(ada, 'Example Diner: Large One');
  assert.equal(first.recreation?.dish_name, 'Big One');
  server.recipe_ai.asked = [];

  const second = await recreatedRecipe(eve, 'example diner: large one');

  assert.deepEqual(second.recreation, first.recreation);
  assert.deepEqual(askedKinds(server), ['dish']);
});

test('that name leads there within one maker only', async (t) => {
  const { server, ada, eve } = await start(t);
  readMakers(server);
  const { invent } = server.recipe_ai;
  writeAs(server, () => BIG_ONE);
  await recreatedRecipe(ada, 'Large One');
  await recreatedRecipe(addMember(server, 'bob@example.test'), 'Another Diner: Large One');
  server.recipe_ai.invent = invent;

  for (const [asked, dish_name, maker_name] of [
    ['Large One', 'Large One', null],
    // The recipe was named after another maker's dish, whose name is not taken for this one's.
    ['Another Diner: Large One', 'Large One', 'Another Diner'],
    ['Another Diner: Big One', 'Big One', 'Another Diner'],
    ['Example Diner: Large One', 'Large One', 'Example Diner'],
  ] as const) {
    const { recreation } = await recreatedRecipe(eve, asked);
    assert.deepEqual([recreation?.dish_name, recreation?.maker_name], [dish_name, maker_name]);
  }
});

for (const [name, asked, written, kept] of [
  [
    'no maker',
    'Big One',
    { maker_name: 'Example Joe’s', dish_name: 'Big One' },
    { maker_name: null, dish_name: 'Big One' },
  ],
  [
    'another form of its maker’s name',
    'Example Joe’s: Large One',
    { maker_name: 'Example Joe’s Sandwiches', dish_name: 'Big One' },
    { maker_name: 'Example Joe’s', dish_name: 'Big One' },
  ],
] as const) {
  test(`a dish first named with ${name} is written once, and keeps that maker`, async (t) => {
    const { server, ada, eve } = await start(t);
    readMakers(server);
    writeAs(server, () => written);
    const { recreation } = await recreatedRecipe(ada, asked);
    server.recipe_ai.asked = [];

    assert.deepEqual((await recreatedRecipe(eve, asked)).recreation, recreation);

    assert.deepEqual(askedKinds(server), ['dish']);
    const { maker_name, dish_name } = recreation ?? {};
    assert.deepEqual({ maker_name, dish_name }, kept);
  });
}

test('nobody’s dish keeps the name it was asked for by', async (t) => {
  const { server, ada, eve } = await start(t);
  readMakers(server);
  const { invent } = server.recipe_ai;
  writeAs(server, () => ({ maker_name: null, dish_name: 'Mud pie' }));
  await recreatedRecipe(ada, 'Omelette');
  server.recipe_ai.invent = invent;
  assert.equal((await recreatedRecipe(eve, 'Omelette')).recreation?.dish_name, 'Omelette');
});

test('a dish’s proper name takes the place of the same name that another was asked for by', async (t) => {
  const { server, ada, eve } = await start(t);
  const bob = addMember(server, 'bob@example.test');
  readMakers(server);
  const { invent } = server.recipe_ai;
  writeAs(server, () => BIG_ONE);
  const big_one = await recreatedRecipe(ada, 'Example Diner: Large One');
  server.recipe_ai.invent = invent;
  writeAs(server, () => ({ maker_name: 'Example Diner', dish_name: 'Large One' }));
  const large_one = await recreatedRecipe(eve, 'Example Diner: The Largest');
  assert.notDeepEqual(large_one.recreation, big_one.recreation);

  assert.deepEqual(
    (await recreatedRecipe(bob, 'Example Diner: Large One')).recreation,
    large_one.recreation,
  );
  // The one that lost the name keeps its own.
  assert.deepEqual(
    (await recreatedRecipe(bob, 'Example Diner: Big One')).recreation,
    big_one.recreation,
  );
});

test('when the AI learns that a dish is one the site has, the one that is kept stands', async (t) => {
  const { server, ada, eve } = await start(t);
  const { invent } = server.recipe_ai;
  readMakers(server);
  server.recipe_ai.invent = (_dish, may_search) => invent(BIG_ONE, may_search);
  const first = await recreatedRecipe(ada, 'Example Diner: Big Old One');
  server.recipe_ai.invent = async (dish, may_search) => ({
    ...(await invent(BIG_ONE, may_search)),
    content: { ...PANCAKES, title: `Another ${dish.dish_name}` },
  });

  const second = await recreatedRecipe(eve, 'Example Diner: Large One');

  assert.equal(second.title, first.title);
  assert.deepEqual(second.recreation, first.recreation);
  assert.equal(rowsOf(server, 'recreations').length, 1);
});

test('only the names of the dish and its maker go on to the question for the recipe, and to the database', async (t) => {
  const { server, ada } = await start(t);
  knowOnlyByName(server);

  await recreatedRecipe(ada, 'the big one my cousin Zed raves about');

  assert.equal(server.recipe_ai.asked.at(-1)?.about, 'Example Diner Big One');
  const tables = server.database.all("SELECT name FROM sqlite_schema WHERE type = 'table'");
  const everything = JSON.stringify(tables.map(({ name }) => rowsOf(server, String(name))));
  assert.ok(!everything.includes('Zed') && !everything.includes('zed raves'));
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
  ['no_food', /^That does not name a dish\. .* This took one of your imports\.$/],
  ['unclear', /could not be identified, .* Add more detail.* This took one of your imports\.$/],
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
  server.recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND },
  });

  const refusal = await refusalOf(askForDish(ada, 'Omelette'), 422);

  assert.match(refusal, /could not be identified, .* This took one of your imports\.$/);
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
  assert.match(
    await refusalOf(askForDish(ada, 'Omelette'), 503),
    /^The AI could not write a recipe for that dish just now\. .* This took one of your imports\.$/,
  );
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
  assert.equal(
    await refusalOf(askForDish(ada, 'Omelette'), 503),
    'The AI could not write a recipe for that dish just now. Try again later, or type the recipe in.',
  );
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
