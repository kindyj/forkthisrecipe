import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, recreatedRecipeSchema } from '@forkthisrecipe/shared';

import type { RecipeAi } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { PANCAKES, SPEND, WEB_SEARCH } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { askForDish, recreatedRecipe } from '../testing/recreations.ts';
import { startTestServer } from '../testing/test-server.ts';

const BIG_ONE = { dish_name: 'Big One', maker_name: 'Example Burger' };

/** A server whose AI sees a dish in every picture. */
async function start(t: TestContext, { is_search_needed = false } = {}) {
  const server = await startTestServer();
  t.after(server.stop);
  server.recipe_ai.look = async () => ({
    ...{ kind: 'dish', dish: BIG_ONE },
    ...{ is_search_needed, spend: SPEND },
  });
  return { server, ada: addMember(server, 'ada@example.test') };
}

const send = (member: TestMember, fields: object = {}) =>
  member.api('POST', '/recipes/from-pictures', {
    ...{ id: randomUUID(), pictures: [jpeg()], may_recreate_dish: true },
    ...fields,
  });

async function usesLeft(member: TestMember) {
  const allowance = await (await member.api('GET', '/ai-allowance')).json();
  return aiAllowanceSchema.parse(allowance).uses_left;
}

test('a dish in pictures is recreated for the same one use, from its name alone', async (t) => {
  const { server, ada } = await start(t);

  const response = await send(ada, { where_from: 'Our kitchen table' });

  assert.equal(response.status, 201);
  const recipe = recreatedRecipeSchema.parse(await response.json());
  assert.equal(recipe.title, 'Homemade Big One');
  assert.equal(recipe.recreation?.maker_name, 'Example Burger');
  assert.deepEqual([recipe.source, recipe.where_from, recipe.web_search], [null, null, null]);
  assert.deepEqual(
    server.recipe_ai.asked.map(({ kind }) => kind),
    ['pictures', 'recreation'],
  );
  assert.equal(server.recipe_ai.asked[1]?.about, 'Example Burger Big One');
  assert.equal(await usesLeft(ada), 4);
  const uses = server.database.all('SELECT kind, input_tokens FROM ai_uses');
  assert.deepEqual(
    uses.map((use) => ({ ...use })),
    [{ kind: 'pictures', input_tokens: 2 * (SPEND.input_tokens ?? 0) }],
  );
  assert.ok(!JSON.stringify(server.database.all('SELECT * FROM recreations')).includes('kitchen'));
});

test('a dish in pictures that the site has is given with no recipe written', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  server.recipe_ai.identify = async () => ({
    ...{ kind: 'dish', dish: BIG_ONE },
    ...{ is_search_needed: false, spend: SPEND },
  });
  const named = await recreatedRecipe(eve, 'the big one from example burger');
  server.recipe_ai.asked.length = 0;

  const recipe = recreatedRecipeSchema.parse(await (await send(ada)).json());

  assert.deepEqual(recipe.recreation, named.recreation);
  assert.deepEqual(
    server.recipe_ai.asked.map(({ kind }) => kind),
    ['pictures'],
  );
});

test('a search for a dish in pictures is shown to who sent them, and once', async (t) => {
  const { server, ada } = await start(t, { is_search_needed: true });
  const sent = { id: randomUUID() };
  const first = recreatedRecipeSchema.parse(await (await send(ada, sent)).json());
  assert.deepEqual(first.web_search, WEB_SEARCH);
  const again = await send(ada, sent);
  assert.equal(again.status, 200);
  assert.equal(recreatedRecipeSchema.parse(await again.json()).web_search, null);
  assert.equal(server.recipe_ai.asked.length, 2);
});

test('a dish in pictures that the AI does not know adds nothing, and counts', async (t) => {
  const { server, ada } = await start(t, { is_search_needed: true });
  server.recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND },
  });
  assert.match(
    await refusalOf(send(ada), 422),
    /could not be identified, so nothing was saved\. Add more detail/,
  );
  assert.deepEqual(server.database.all('SELECT * FROM recipes'), []);
  assert.deepEqual(server.database.all('SELECT * FROM recreations'), []);
  assert.equal(await usesLeft(ada), 4);
});

test('a written recipe in pictures is still the household’s own, with no recreation', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.look = async () => ({ kind: 'recipe', content: PANCAKES, spend: SPEND });
  const reply = await (await send(ada, { where_from: 'A cookbook' })).json();
  const recipe = recreatedRecipeSchema.parse(reply);
  assert.deepEqual([recipe.recreation, recipe.where_from], [null, 'A cookbook']);
  assert.deepEqual(server.database.all('SELECT * FROM recreations'), []);
});

test('dishes in pictures share the places of the named ones, and a refused one counts', async (t) => {
  const { server, ada } = await start(t);
  const { invent } = server.recipe_ai;
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  let asked_count = 0;
  const both_asked = new Promise<void>((resolve) => {
    server.recipe_ai.invent = async (...asked) => {
      asked_count += 1;
      if (asked_count === 2) resolve();
      await held;
      return invent(...asked);
    };
  });
  const waiting = [askForDish(ada, 'Soup'), askForDish(ada, 'Stew')];
  await both_asked;

  assert.match(await refusalOf(send(ada), 503), /Too many dishes/);

  finish();
  await Promise.all(waiting);
  assert.equal(await usesLeft(ada), 2);
});

test('a dish in pictures that the household has costs no use', async (t) => {
  const { server, ada } = await start(t);
  const first = recreatedRecipeSchema.parse(await (await send(ada)).json());
  const again = await send(ada);
  assert.equal(again.status, 200);
  assert.equal(recreatedRecipeSchema.parse(await again.json()).id, first.id);
  assert.equal(await usesLeft(ada), 4);
  assert.deepEqual(
    server.database.all('SELECT is_free FROM ai_uses').map(({ is_free }) => is_free),
    [0, 1],
  );
});

test('pictures sent again after they were refused are a use again', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.look = async () => ({ kind: 'no_recipe', seen: 'food', spend: SPEND });
  const id = randomUUID();
  await refusalOf(send(ada, { id }), 422);
  await refusalOf(send(ada, { id }), 422);
  assert.equal(await usesLeft(ada), 3);
});

test('a dish in pictures becomes a recipe only when the request says so', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  const words =
    'Those pictures show food, but no written recipe. You can paste the recipe as text or type it in instead.';
  const kept = () =>
    ['recipes', 'recreations', 'recreation_writings'].map(
      (table) => server.database.all(`SELECT id FROM ${table}`).length,
    );
  const without = [{ may_recreate_dish: undefined }, { may_recreate_dish: false }];
  for (const fields of without) assert.equal(await refusalOf(send(ada, fields), 422), words);
  assert.deepEqual(
    server.recipe_ai.asked.map(({ kind }) => kind),
    ['pictures', 'pictures'],
  );
  const { look } = server.recipe_ai;
  server.recipe_ai.look = async () => ({ kind: 'no_recipe', seen: 'food', spend: SPEND });
  for (const fields of without) assert.equal(await refusalOf(send(eve, fields), 422), words);
  assert.deepEqual(kept(), [0, 0, 0]);

  // Not even one that the site has already.
  server.recipe_ai.look = look;
  assert.equal((await send(eve)).status, 201);
  assert.equal(await refusalOf(send(ada, { may_recreate_dish: undefined }), 422), words);
  assert.deepEqual(kept(), [1, 1, 1]);
  assert.equal((await send(ada)).status, 201);
});

test('a written recipe is read whether or not the request says anything of dishes', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.look = async () => ({ kind: 'recipe', content: PANCAKES, spend: SPEND });
  assert.equal((await send(ada, { may_recreate_dish: undefined })).status, 201);
});

test('the fullest request there can be is taken', async (t) => {
  const { ada } = await start(t);
  const fields = { pictures: Array(4).fill(jpeg()), where_from: ','.repeat(200) };
  assert.equal((await send(ada, fields)).status, 201);
});

test('a dish in pictures has what is left of the 115 seconds that the pictures began', async (t) => {
  const { server, ada } = await start(t);
  const { timeout } = AbortSignal;
  const started: { ms: number; signal: AbortSignal }[] = [];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    const signal = timeout.call(AbortSignal, ms);
    started.push({ ms, signal });
    return signal;
  });
  const { recreate } = server.recipe_ai;
  const given: AbortSignal[] = [];
  Object.assign(server.recipe_ai, {
    recreate: (...[dish, asked]: Parameters<RecipeAi['recreate']>) => {
      given.push(asked.signal);
      return recreate(dish, asked);
    },
  });
  assert.equal((await send(ada)).status, 201);
  const [route, ...others] = started.filter(({ ms }) => ms === 115_000);
  assert.ok(route);
  assert.deepEqual(others, []);
  assert.equal(given.length, 1);
  assert.equal(given[0], route.signal);
});
