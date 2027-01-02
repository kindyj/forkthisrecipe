import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { krogerProductsSchema, type KrogerProduct } from '@forkthisrecipe/shared';

import { FLOUR, FLOUR_AT_STORE, MAIN_STREET, standInKroger } from '../testing/kroger.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { typeRecipe } from '../testing/recipes.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';
import { clearExpiredRows } from './expired-rows.ts';
import { MAX_SAVED_TERMS, saveTerms } from './saved-terms.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;
const CEREAL = 'crispy puffed rice cereal';
const CEREAL_TERMS = [CEREAL, 'puffed rice cereal', 'rice cereal'];

/** Kroger that answers from `found`, which a test changes, and finds nothing for any other term. */
async function start(t: TestContext) {
  const found: Record<string, KrogerProduct[] | undefined> = { 'rice cereal': [FLOUR] };
  const kroger = standInKroger();
  kroger.findProducts = async ({ term }) => {
    kroger.terms.push(term);
    return term in found ? found[term] : [];
  };
  const server = await startTestServer({ kroger });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  /** Searches for one ingredient, and says what was sent and what the page is told. */
  async function search(name: string, { member = ada, body }: SearchOptions = {}) {
    const { id, current_version } = await typeRecipe(member, {
      content: { ...PANCAKES, ingredients: [{ name }] },
    });
    kroger.terms.length = 0;
    const path = `/recipes/${id}/versions/${current_version.id}/kroger-products`;
    const response = await member.api('POST', path, body);
    assert.equal(response.status, 200);
    const [ingredient] = krogerProductsSchema.parse(await response.json()).ingredients;
    return {
      terms: [...kroger.terms],
      shorter_term: ingredient?.shorter_term,
      products_count: ingredient?.products.length,
    };
  }
  return { found, kroger, server, search };
}

interface SearchOptions {
  member?: TestMember;
  body?: object;
}

const savedIn = ({ database }: TestServer) =>
  database.all('SELECT * FROM kroger_saved_terms ORDER BY whole_term').map((row) => ({ ...row }));

test('a term that found products is searched first the next time, by anybody, for 30 days', async (t) => {
  const { server, search } = await start(t);
  // Here, because each one added moves the clock.
  const bob = addMember(server, 'bob@example.test');
  const first = { terms: CEREAL_TERMS, shorter_term: 'rice cereal', products_count: 1 };
  assert.deepEqual(await search(CEREAL), first);

  const again = { ...first, terms: ['rice cereal'] };
  assert.deepEqual(await search(CEREAL, { member: bob }), again);
  // Using it does not make it last longer.
  server.clock.advance(MONTH_MS - 1000);
  assert.deepEqual(await search(CEREAL, { member: bob }), again);
  server.clock.advance(1000);
  assert.deepEqual(await search(CEREAL, { member: bob }), first);
});

test('what is saved is the two terms and when they expire, and nothing of who searched or where', async (t) => {
  const { server, search } = await start(t);
  const now_ms = server.clock.now().getTime();
  await search(CEREAL, { body: { store_id: MAIN_STREET.id } });
  assert.deepEqual(savedIn(server), [
    { whole_term: CEREAL, found_term: 'rice cereal', expires_at_ms: now_ms + MONTH_MS },
  ]);
});

test('a term saved at one store is searched first at another, and without one', async (t) => {
  const { found, search } = await start(t);
  found['rice cereal'] = [FLOUR_AT_STORE];
  await search(CEREAL, { body: { store_id: MAIN_STREET.id } });
  assert.deepEqual((await search(CEREAL, { body: { store_id: '01400944' } })).terms, [
    'rice cereal',
  ]);
  assert.deepEqual((await search(CEREAL)).terms, ['rice cereal']);
});

test('nothing is saved for a whole name that finds products, or when no term does', async (t) => {
  const { found, server, search } = await start(t);
  found.milk = [FLOUR];
  await search('milk');
  await search('very fine moon dust');
  assert.deepEqual(savedIn(server), []);
});

test('a saved term that finds nothing is forgotten, and the others are searched in turn', async (t) => {
  const { found, server, search } = await start(t);
  await search(CEREAL);
  found['rice cereal'] = [];
  assert.deepEqual(await search(CEREAL), {
    terms: ['rice cereal', CEREAL, 'puffed rice cereal'],
    shorter_term: null,
    products_count: 0,
  });
  assert.deepEqual(savedIn(server), []);
});

test('another term that finds products takes the place of the saved one', async (t) => {
  const { found, server, search } = await start(t);
  await search(CEREAL);
  Object.assign(found, { 'rice cereal': [], 'puffed rice cereal': [FLOUR] });
  assert.equal((await search(CEREAL)).shorter_term, 'puffed rice cereal');
  assert.deepEqual(
    savedIn(server).map(({ found_term }) => found_term),
    ['puffed rice cereal'],
  );
  assert.deepEqual((await search(CEREAL)).terms, ['puffed rice cereal']);

  Object.assign(found, { 'puffed rice cereal': [], [CEREAL]: [FLOUR] });
  const { shorter_term, products_count } = await search(CEREAL);
  assert.deepEqual([shorter_term, products_count], [null, 1]);
  assert.deepEqual(savedIn(server), []);
});

test('a refusal, a failure and a term not sent save nothing and forget nothing', async (t) => {
  const { found, kroger, server, search } = await start(t);
  await search(CEREAL);
  const saved = savedIn(server);

  found['rice cereal'] = undefined;
  assert.deepEqual((await search(CEREAL)).terms, ['rice cereal']);
  assert.deepEqual(savedIn(server), saved);

  found['fine moon dust'] = undefined;
  await search('very fine moon dust');
  const { findProducts } = kroger;
  kroger.findProducts = async (asked, signal) => {
    if (asked.term === 'green herb') throw new Error('Kroger is down');
    return findProducts(asked, signal);
  };
  await search('fresh green herb');
  assert.deepEqual(savedIn(server), saved);
});

test('what was found before Kroger failed is saved', async (t) => {
  const { found, kroger, server } = await start(t);
  found['puffed rice cereal'] = [FLOUR];
  const { findProducts } = kroger;
  kroger.findProducts = async (asked, signal) => {
    if (asked.term === 'moon dust') throw new Error('Kroger is down');
    return findProducts(asked, signal);
  };
  const ada = addMember(server, 'eve@example.test');
  const { id, current_version } = await typeRecipe(ada, {
    content: { ...PANCAKES, ingredients: [{ name: CEREAL }, { name: 'very fine moon dust' }] },
  });
  await ada.api('POST', `/recipes/${id}/versions/${current_version.id}/kroger-products`);
  assert.deepEqual(
    savedIn(server).map(({ found_term }) => found_term),
    ['puffed rice cereal'],
  );
});

test('a saved term that is not one of the terms of a name is not searched', async (t) => {
  const { server, search } = await start(t);
  server.database.run(
    'INSERT INTO kroger_saved_terms VALUES (?, ?, ?)',
    ...[CEREAL, 'moon dust', server.clock.now().getTime() + DAY_MS],
  );
  assert.deepEqual((await search(CEREAL)).terms, CEREAL_TERMS);
});

test('a name with a NUL in it is saved whole', async (t) => {
  const { found, search } = await start(t);
  found['rice\0flakes cereal'] = [FLOUR];
  const name = 'crispy rice\0flakes cereal';
  assert.equal((await search(name)).shorter_term, 'rice\0flakes cereal');
  assert.deepEqual((await search(name)).terms, ['rice\0flakes cereal']);
});

test('a name with half a character in it has its saved term searched first as well', async (t) => {
  const { search } = await start(t);
  const name = 'crisp\ud800 puffed rice cereal';
  assert.equal((await search(name)).shorter_term, 'rice cereal');
  assert.deepEqual((await search(name)).terms, ['rice cereal']);
});

test('the saved terms of a recipe are read in one statement, each for its own name', async (t) => {
  const { found, kroger, server } = await start(t);
  Object.assign(found, { 'moon dust': [FLOUR], milk: [FLOUR] });
  const ada = addMember(server, 'eve@example.test');
  const names = ['very fine moon dust', 'ox', CEREAL, 'milk', CEREAL];
  const { id, current_version } = await typeRecipe(ada, {
    content: { ...PANCAKES, ingredients: names.map((name) => ({ name })) },
  });
  const search = () =>
    ada.api('POST', `/recipes/${id}/versions/${current_version.id}/kroger-products`);
  await search();
  kroger.terms.length = 0;
  const reads = t.mock.method(server.async_database, 'all');

  const { ingredients } = krogerProductsSchema.parse(await (await search()).json());

  assert.deepEqual(kroger.terms, ['moon dust', 'rice cereal', 'milk', 'rice cereal']);
  assert.deepEqual(
    ingredients.map(({ shorter_term }) => shorter_term),
    ['moon dust', null, 'rice cereal', null, 'rice cereal'],
  );
  assert.equal(reads.mock.callCount(), 1);
});

test('a name too short for a term needs no saved ones', async (t) => {
  const { server, search } = await start(t);
  assert.deepEqual((await search('ox')).terms, []);
  assert.deepEqual(server.logged_errors, []);
});

test('when what was learned cannot be saved, the recipe is answered all the same', async (t) => {
  const { server, search } = await start(t);
  const failure = new Error('the disk is full');
  server.database.interrupt(/^INSERT INTO kroger_saved_terms/, () => {
    throw failure;
  });
  const { terms, products_count } = await search(CEREAL);
  assert.deepEqual([terms, products_count], [CEREAL_TERMS, 1]);
  assert.ok(server.logged_errors.includes(failure));
});

test('what was saved before stays when what takes its place cannot be saved', async (t) => {
  const { found, server, search } = await start(t);
  await search(CEREAL);
  const saved = savedIn(server);
  Object.assign(found, { 'rice cereal': [], 'puffed rice cereal': [FLOUR] });
  server.database.interrupt(/^INSERT INTO kroger_saved_terms/, () => {
    throw new Error('the disk is full');
  });
  assert.equal((await search(CEREAL)).shorter_term, 'puffed rice cereal');
  assert.match(String(server.logged_errors), /the disk is full/);
  assert.deepEqual(savedIn(server), saved);
});

test('saving deletes the expired terms, and the oldest past the most that are kept', async (t) => {
  const { server } = await start(t);
  const { async_database, clock } = server;
  const learn = (names: string[]) =>
    saveTerms(
      { async_database, clock },
      names.map((whole_term) => ({ whole_term, found_term: 'x y' })),
    );
  await learn(['expired']);
  clock.advance(MONTH_MS);
  await learn(['oldest']);
  assert.deepEqual(
    savedIn(server).map(({ whole_term }) => whole_term),
    ['oldest'],
  );

  clock.advance(1000);
  await learn(Array.from({ length: MAX_SAVED_TERMS }, (_, index) => `name ${index}`));
  const kept = savedIn(server);
  assert.equal(kept.length, MAX_SAVED_TERMS);
  assert.ok(!kept.some(({ whole_term }) => whole_term === 'oldest'));
});

test('clearing deletes the expired terms only', async (t) => {
  const { server, search } = await start(t);
  const { async_database, clock } = server;
  await search(CEREAL);
  clock.advance(MONTH_MS - 1000);
  await clearExpiredRows({ async_database, clock, log_error: () => assert.fail() });
  assert.equal(savedIn(server).length, 1);
  clock.advance(1000);
  await clearExpiredRows({ async_database, clock, log_error: () => assert.fail() });
  assert.deepEqual(savedIn(server), []);
});

/** Saves a term as another search would, while this one is asking Kroger for the saved one. */
function saveMeanwhile({ kroger, server }: Awaited<ReturnType<typeof start>>, found_term: string) {
  const { findProducts } = kroger;
  kroger.findProducts = async (asked, signal) => {
    kroger.findProducts = findProducts;
    server.clock.advance(1000);
    await saveTerms(server, [{ whole_term: CEREAL, found_term }]);
    return findProducts(asked, signal);
  };
}

for (const [title, meanwhile] of [
  ['another term', 'puffed rice cereal'],
  ['the same term again', 'rice cereal'],
] as const) {
  test(`a search that found nothing keeps ${title}, saved since it read the old one`, async (t) => {
    const started = await start(t);
    const { found, server, search } = started;
    await search(CEREAL);
    found['rice cereal'] = [];
    saveMeanwhile(started, meanwhile);
    assert.equal((await search(CEREAL)).shorter_term, null);
    assert.deepEqual(
      savedIn(server).map(({ found_term }) => found_term),
      [meanwhile],
    );
  });
}

test('a saved term of three words is not sent a second time', async (t) => {
  const { found, search } = await start(t);
  Object.assign(found, { 'rice cereal': [], 'puffed rice cereal': [FLOUR] });
  await search(CEREAL);
  delete found['puffed rice cereal'];
  assert.deepEqual((await search(CEREAL)).terms, ['puffed rice cereal', CEREAL, 'rice cereal']);
});

test('a whole name with capitals has its saved term searched first', async (t) => {
  const { found, server, search } = await start(t);
  found['Rice Cereal'] = [FLOUR];
  const name = 'Crispy Puffed Rice Cereal';
  await search(name);
  assert.deepEqual((await search(name)).terms, ['Rice Cereal']);
  assert.deepEqual(
    savedIn(server).map(({ whole_term, found_term }) => [whole_term, found_term]),
    [[name, 'Rice Cereal']],
  );
});
