import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { krogerProductsSchema, type RecipeContentInput } from '@forkthisrecipe/shared';

import { FLOUR, standInKroger } from '../testing/kroger.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { refusalOf, typeRecipe } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

const HOUR_MS = 60 * 60 * 1000;

async function start(t: TestContext) {
  const kroger = standInKroger();
  const server = await startTestServer({ kroger });
  t.after(server.stop);
  return { kroger, server, ada: addMember(server, 'ada@example.test') };
}

/** A recipe with so many ingredients, and the request that looks for them. */
async function recipeOf(member: TestMember, count: number) {
  const ingredients = Array.from({ length: count }, (_, index) => ({ name: `herb ${index + 1}` }));
  return searchFor(member, { ...PANCAKES, ingredients });
}

async function searchFor(member: TestMember, content: RecipeContentInput) {
  const { id, current_version } = await typeRecipe(member, { content });
  const path = `/recipes/${id}/versions/${current_version.id}/kroger-products`;
  return () => member.api('POST', path);
}

const productsIn = async (response: Response) => {
  assert.equal(response.status, 200);
  return krogerProductsSchema.parse(await response.json());
};

test('says whether Kroger is set up, and has no other route while it is not', async (t) => {
  const { ada } = await start(t);
  assert.deepEqual(await (await ada.api('GET', '/kroger/setup')).json(), { is_set_up: true });

  const without = await startTestServer();
  t.after(without.stop);
  const bob = addMember(without, 'bob@example.test');
  assert.deepEqual(await (await bob.api('GET', '/kroger/setup')).json(), { is_set_up: false });
  assert.equal((await bob.api('POST', '/kroger/trips', {})).status, 404);
  assert.equal((await without.api('GET', '/kroger/callback?state=a')).status, 404);
});

test('looks for each ingredient by its name alone, and answers in the order of the recipe', async (t) => {
  const { kroger, server, ada } = await start(t);
  kroger.findProducts = async (term) => {
    kroger.terms.push(term);
    // The first answer comes last.
    if (term === 'flour') await new Promise((resolve) => setTimeout(resolve, 20));
    return term === 'moon dust' ? [] : [{ ...FLOUR, description: `${term} by Kroger` }];
  };
  const search = await searchFor(ada, {
    ...PANCAKES,
    ingredients: [
      { quantity_text: '200 g', name: 'flour', note: 'sifted' },
      { name: 'moon dust' },
      { name: 'milk' },
    ],
  });
  const before = server.database.all('SELECT * FROM kroger_trips');

  const { ingredients, not_searched } = await productsIn(await search());

  assert.deepEqual(kroger.terms, ['flour', 'moon dust', 'milk']);
  assert.deepEqual(
    ingredients.map(({ quantity_text, name, products }) => [
      ...[quantity_text, name],
      products.map(({ description }) => description),
    ]),
    [
      ['200 g', 'flour', ['flour by Kroger']],
      ['', 'moon dust', []],
      ['', 'milk', ['milk by Kroger']],
    ],
  );
  assert.deepEqual(not_searched, []);
  assert.deepEqual(server.database.all('SELECT * FROM kroger_trips'), before);
});

test("a product keeps Kroger's own words, spaces and all", async (t) => {
  const { ada } = await start(t);
  const { ingredients } = await productsIn(await (await recipeOf(ada, 1))());
  assert.deepEqual(ingredients[0]?.products, [FLOUR]);
});

test('looks for the first 40 ingredients, four at a time, and names the rest', async (t) => {
  const { kroger, ada } = await start(t);
  let [running, most_running] = [0, 0];
  kroger.findProducts = async (term) => {
    kroger.terms.push(term);
    running += 1;
    most_running = Math.max(most_running, running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    return [];
  };
  const { ingredients, not_searched } = await productsIn(await (await recipeOf(ada, 42))());
  assert.equal(ingredients.length, 40);
  assert.equal(kroger.terms.length, 40);
  assert.deepEqual(not_searched, ['herb 41', 'herb 42']);
  assert.equal(most_running, 4);
});

test('a name Kroger does not take is an ingredient with no match, and is counted in the log', async (t) => {
  const { kroger, server, ada } = await start(t);
  kroger.findProducts = async (term) => (term === 'herb 1' ? undefined : [FLOUR]);
  const { ingredients } = await productsIn(await (await recipeOf(ada, 2))());
  assert.deepEqual(
    ingredients.map(({ products }) => products.length),
    [0, 1],
  );
  assert.equal(server.logged_errors.length, 1);
  assert.match(String(server.logged_errors[0]), /did not take 1 of 2/);
  assert.doesNotMatch(String(server.logged_errors[0]), /herb/);
});

test('when Kroger fails nothing more is asked, and the answer says to try later', async (t) => {
  const { kroger, server, ada } = await start(t);
  kroger.findProducts = async (term) => {
    kroger.terms.push(term);
    if (term === 'herb 1') throw new Error('Kroger is down');
    await new Promise((resolve) => setImmediate(resolve));
    return [FLOUR];
  };
  const search = await recipeOf(ada, 30);
  assert.equal(
    await refusalOf(search(), 503),
    'Kroger could not be searched just now. Try again later.',
  );
  // Long enough for the searches that went well to be followed by others.
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(kroger.terms.length, 4);
  assert.match(String(server.logged_errors[0]), /Kroger is down/);
});

test('all the searches for a recipe share one limit of 45 seconds', async (t) => {
  const { kroger, server, ada } = await start(t);
  const search = await recipeOf(ada, 6);
  const limits_ms: number[] = [];
  const ending = new AbortController();
  const startLimit = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (limit_ms: number) => {
    if (limit_ms !== 45_000) return startLimit(limit_ms);
    limits_ms.push(limit_ms);
    return ending.signal;
  });
  kroger.findProducts = async (term, signal) => {
    kroger.terms.push(term);
    if (kroger.terms.length <= 2) return [FLOUR];
    if (kroger.terms.length === 6) setImmediate(() => ending.abort(new Error('time is up')));
    return new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason)),
    );
  };
  assert.equal(
    await refusalOf(search(), 503),
    'Kroger could not be searched just now. Try again later.',
  );
  assert.deepEqual(limits_ms, [45_000]);
  assert.equal(kroger.terms.length, 6);
  assert.match(String(server.logged_errors[0]), /time is up/);
});

test('a member has ten searches an hour, whatever address they come from', async (t) => {
  const { server, ada } = await start(t);
  const search = await recipeOf(ada, 1);
  for (let made = 0; made < 10; made += 1) assert.equal((await search()).status, 200);

  const refused = await search();
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '3600');
  const bob = addMember(server, 'bob@example.test');
  assert.equal((await (await recipeOf(bob, 1))()).status, 200);

  server.clock.advance(HOUR_MS);
  assert.equal((await search()).status, 200);
});

test('the whole site stops well short of what Kroger allows in a day, until the next', async (t) => {
  const { kroger, server } = await start(t);
  // 112 searches of 40 are 4,480. The one after would pass 4,500.
  let search = () => Promise.resolve(new Response());
  for (let made = 0; made < 112; made += 1) {
    if (made % 10 === 0) {
      search = await recipeOf(addMember(server, `member-${made}@example.test`), 40);
    }
    assert.equal((await search()).status, 200);
  }
  const refused = await search();
  assert.equal(refused.status, 429);
  assert.deepEqual(await refused.json(), {
    error: 'This site has searched Kroger as often as it can today. Try again tomorrow.',
  });
  assert.ok(Number(refused.headers.get('retry-after')) > 0);
  assert.equal(kroger.terms.length, 4480);

  server.clock.advance(24 * HOUR_MS);
  assert.equal((await search()).status, 200);
});
