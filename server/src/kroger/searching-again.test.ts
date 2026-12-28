import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { krogerProductsSchema, type KrogerProduct } from '@forkthisrecipe/shared';

import { FLOUR, FLOUR_AT_STORE, MAIN_STREET, standInKroger } from '../testing/kroger.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { typeRecipe } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

const CEREAL = 'crispy puffed rice cereal';

/** Kroger that finds only what `found` names, by the exact term. It refuses a term it has as undefined. */
async function start(t: TestContext, found: Record<string, KrogerProduct[] | undefined>) {
  const kroger = standInKroger();
  kroger.findProducts = async ({ term, store_id }) => {
    kroger.terms.push(term);
    kroger.store_ids.push(store_id);
    return term in found ? found[term] : [];
  };
  const server = await startTestServer({ kroger });
  t.after(server.stop);
  return { kroger, server, ada: addMember(server, 'ada@example.test') };
}

async function searchFor(member: TestMember, names: string[]) {
  const content = { ...PANCAKES, ingredients: names.map((name) => ({ name })) };
  const { id, current_version } = await typeRecipe(member, { content });
  const path = `/recipes/${id}/versions/${current_version.id}/kroger-products`;
  return (body?: object) => member.api('POST', path, body);
}

/** For each ingredient, its name, how many products it has, and the shorter term they are for. */
async function foundIn(response: Response) {
  assert.equal(response.status, 200);
  const { ingredients } = krogerProductsSchema.parse(await response.json());
  return ingredients.map(({ name, products, shorter_term }) => [
    name,
    products.length,
    shorter_term,
  ]);
}

/** Forty names of four words, so that three terms can be sent for each. */
const FORTY_LONG_NAMES = Array.from({ length: 40 }, (_, index) => `very fresh green herb${index}`);

test('a name that finds nothing is looked for again with fewer words, until something is found', async (t) => {
  const { kroger, server, ada } = await start(t, { 'rice cereal': [FLOUR], milk: [FLOUR] });
  const search = await searchFor(ada, [CEREAL, 'milk', 'moon dust']);
  assert.deepEqual(await foundIn(await search()), [
    [CEREAL, 1, 'rice cereal'],
    ['milk', 1, null],
    ['moon dust', 0, null],
  ]);
  // Every whole name is looked for before any shorter one.
  assert.deepEqual(kroger.terms, [
    ...[CEREAL, 'milk', 'moon dust'],
    ...['puffed rice cereal', 'rice cereal'],
  ]);
  assert.deepEqual(server.logged_errors, []);
});

test('it stops at the first term that finds something, at the store that was chosen', async (t) => {
  const { kroger, ada } = await start(t, { 'puffed rice cereal': [FLOUR_AT_STORE] });
  const search = await searchFor(ada, [CEREAL]);
  assert.deepEqual(await foundIn(await search({ store_id: MAIN_STREET.id })), [
    [CEREAL, 1, 'puffed rice cereal'],
  ]);
  assert.deepEqual(kroger.terms, [CEREAL, 'puffed rice cereal']);
  assert.deepEqual(kroger.store_ids, [MAIN_STREET.id, MAIN_STREET.id]);
});

test('when no term finds anything, two more were sent and none is named', async (t) => {
  const { kroger, ada } = await start(t, {});
  const search = await searchFor(ada, [CEREAL]);
  assert.deepEqual(await foundIn(await search()), [[CEREAL, 0, null]]);
  assert.equal(kroger.terms.length, 3);
});

test('a term Kroger refuses is not followed by a shorter one', async (t) => {
  const { kroger, server, ada } = await start(t, {
    [CEREAL]: undefined,
    'fresh green herb': undefined,
  });
  const search = await searchFor(ada, [CEREAL, 'very fresh green herb']);
  assert.deepEqual(await foundIn(await search()), [
    [CEREAL, 0, null],
    ['very fresh green herb', 0, null],
  ]);
  assert.deepEqual(kroger.terms, [CEREAL, 'very fresh green herb', 'fresh green herb']);
  assert.match(String(server.logged_errors), /did not take 2 of 3 terms/);
});

test('when Kroger fails at a shorter term, what was found stays and nothing more is asked', async (t) => {
  const { kroger, server, ada } = await start(t, { milk: [FLOUR] });
  const { findProducts } = kroger;
  kroger.findProducts = async (search, signal) => {
    const products = await findProducts(search, signal);
    if (search.term.startsWith('fresh green')) throw new Error('Kroger is down');
    return products;
  };
  const search = await searchFor(ada, ['milk', ...FORTY_LONG_NAMES.slice(0, 20)]);
  assert.deepEqual((await foundIn(await search()))[0], ['milk', 1, null]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(kroger.terms.length, 21 + 4);
  assert.match(String(server.logged_errors), /Kroger is down/);
});

test('shorter terms are sent four at a time, under the one limit of 45 seconds', async (t) => {
  const { kroger, ada } = await start(t, {});
  const search = await searchFor(ada, FORTY_LONG_NAMES);
  const signals = new Set<AbortSignal>();
  let [running, most_running] = [0, 0];
  kroger.findProducts = async ({ term }, signal) => {
    kroger.terms.push(term);
    signals.add(signal);
    running += 1;
    most_running = Math.max(most_running, running);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    return [];
  };
  await foundIn(await search());
  assert.equal(kroger.terms.length, 120);
  assert.equal(most_running, 4);
  assert.equal(signals.size, 1);
});

test('shorter terms count for the member, who sends no more in an hour than ten recipes of whole names', async (t) => {
  const { kroger, server, ada } = await start(t, {});
  const search = await searchFor(ada, FORTY_LONG_NAMES);
  // Three searches are 360 terms. The fourth has room for its 40 names and 10 shorter terms.
  for (const sent_count of [120, 240, 360, 410]) {
    assert.equal((await search()).status, 200);
    assert.equal(kroger.terms.length, sent_count);
  }
  const refused = await search();
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '3600');
  assert.equal(kroger.terms.length, 410);

  const bob = addMember(server, 'bob@example.test');
  assert.equal((await (await searchFor(bob, ['milk']))()).status, 200);
  server.clock.advance(60 * 60 * 1000);
  assert.equal((await search()).status, 200);
});

test('ten recipes an hour at a store are never refused for their whole names', async (t) => {
  const { ada } = await start(
    t,
    Object.fromEntries(FORTY_LONG_NAMES.map((name) => [name, [FLOUR_AT_STORE]])),
  );
  const search = await searchFor(ada, FORTY_LONG_NAMES);
  for (let made = 0; made < 10; made += 1) {
    assert.equal((await search({ store_id: MAIN_STREET.id })).status, 200);
  }
});

test("shorter terms count for the site's day, and one with no room left is not sent", async (t) => {
  const { kroger, server } = await start(t, {});
  // Ten members with 410 terms each, and one with 360.
  for (let made = 0; made < 10; made += 1) {
    const search = await searchFor(addMember(server, `m${made}@example.test`), FORTY_LONG_NAMES);
    for (let again = 0; again < 4; again += 1) await search();
  }
  const last = addMember(server, 'last@example.test');
  const search = await searchFor(last, FORTY_LONG_NAMES);
  for (let again = 0; again < 3; again += 1) await search();
  assert.equal(kroger.terms.length, 4460);
  // 40 are left: all of them go to the whole names, and the recipe is not refused.
  assert.equal((await search()).status, 200);
  assert.equal(kroger.terms.length, 4500);
  assert.deepEqual(server.logged_errors, []);
  const bob = addMember(server, 'bob@example.test');
  assert.equal((await (await searchFor(bob, ['milk']))()).status, 429);
});
