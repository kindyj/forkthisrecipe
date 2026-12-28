import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema } from '@forkthisrecipe/shared';

import type { AllowanceLimits } from '../allowance/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { slowDown, SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import {
  askForDish,
  haveWritten,
  needSearches,
  recreatedRecipe,
  writingsOf,
} from '../testing/recreations.ts';
import { startTestServer, TEST_LIMITS, type TestServer } from '../testing/test-server.ts';
import { RECREATION_LIMITS } from './limits.ts';

const { member_writings_per_day, member_searches_per_day } = RECREATION_LIMITS;
const { site_writings_per_day, site_searches_per_day, site_queries_per_day } = RECREATION_LIMITS;
const TOOK_ONE = /This took one of your imports\.$/;

async function start(t: TestContext, limits: Partial<AllowanceLimits> = {}) {
  const allowance_limits = { ...TEST_LIMITS, ...limits };
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

async function allowanceOf(member: TestMember) {
  return aiAllowanceSchema.parse(await (await member.api('GET', '/ai-allowance')).json());
}

const usesIn = ({ database }: TestServer) =>
  database
    .all('SELECT is_free, is_given_back, input_tokens FROM ai_uses')
    .map((use) => ({ ...use }));

/** Has each member ask for a dish whose recipe is not written until the function given is called. */
async function holdPlaces({ recipe_ai }: TestServer, members: TestMember[]) {
  const { invent } = recipe_ai;
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  let waiting: Promise<Response>[] = [];
  await new Promise<void>((resolve) => {
    let asked_count = 0;
    recipe_ai.invent = async (...asked) => {
      asked_count += 1;
      if (asked_count === members.length) resolve();
      await held;
      return invent(...asked);
    };
    waiting = members.map((member, index) => askForDish(member, `Held ${index}`));
  });
  return async () => {
    finish();
    for (const { status } of await Promise.all(waiting)) assert.equal(status, 201);
  };
}

for (const [name, written, status] of [
  ['new dishes', { times: site_writings_per_day }, 429],
  ['searches', { times: site_searches_per_day, has_search: 1 }, 429],
  ['queries', { times: 1, has_search: 1, queries_count: site_queries_per_day - 29 }, 429],
  // A search that is waited for holds what is left.
  ['searches at once', { times: 5, has_search: 1, queries_count: null }, 503],
] as const) {
  test(`a refusal by the site's limit on ${name} gives the use back, and says of none`, async (t) => {
    const { server, ada } = await start(t);
    needSearches(server);
    haveWritten(server, written);
    const before = await allowanceOf(ada);

    assert.doesNotMatch(await refusalOf(askForDish(ada, 'Soup'), status), /import/);

    assert.deepEqual(await allowanceOf(ada), before);
    // What the question cost is kept.
    assert.deepEqual(usesIn(server), [
      { is_free: 0, is_given_back: 1, input_tokens: SPEND.input_tokens },
    ]);
  });
}

test('a search that turns out to be needed, and that the site has none left for, gives it back', async (t) => {
  const { server, ada } = await start(t);
  haveWritten(server, { times: site_searches_per_day, has_search: 1 });
  server.recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND },
  });
  assert.doesNotMatch(await refusalOf(askForDish(ada, 'Soup'), 429), /import/);
  assert.equal((await allowanceOf(ada)).uses_left, 5);
  // A question about its recipe was sent, so it is one of the day's new dishes.
  assert.deepEqual(writingsOf(server).at(-1), {
    ...{ member_id: ada.id, has_search: 0, queries_count: 0 },
  });
});

test('a refusal because every place is taken gives the use back', async (t) => {
  const { server, ada } = await start(t);
  const [bob, eve] = [addMember(server, 'bob@example.test'), addMember(server, 'eve@example.test')];
  const finish = await holdPlaces(server, [bob, bob, eve, eve]);

  const words = await refusalOf(askForDish(ada, 'Pie'), 503);

  assert.equal(words, 'Too many dishes are being recreated just now. Try again in a minute.');
  assert.equal((await allowanceOf(ada)).uses_left, 5);
  // Of the four, two are bob's own, which stand in the way whoever has the others.
  assert.match(await refusalOf(askForDish(bob, 'Pie'), 503), TOOK_ONE);
  assert.equal((await allowanceOf(bob)).uses_left, 2);
  await finish();
});

test('a refusal because of the two that a member has waiting is a use', async (t) => {
  const { server, ada } = await start(t);
  const finish = await holdPlaces(server, [ada, ada]);
  assert.match(await refusalOf(askForDish(ada, 'Pie'), 503), TOOK_ONE);
  assert.equal((await allowanceOf(ada)).uses_left, 2);
  await finish();
});

for (const [name, own, site] of [
  ['new dishes', { times: member_writings_per_day }, { times: site_writings_per_day }],
  [
    'searches',
    { times: member_searches_per_day, has_search: 1 },
    { times: site_searches_per_day, has_search: 1 },
  ],
] as const) {
  test(`a member's own limit on ${name} is a use, also when the site's is reached`, async (t) => {
    const { server, ada } = await start(t);
    needSearches(server);
    haveWritten(server, { ...own, member_id: ada.id });
    assert.match(await refusalOf(askForDish(ada, 'Soup'), 429), TOOK_ONE);
    haveWritten(server, site);
    assert.match(await refusalOf(askForDish(ada, 'Soup'), 429), TOOK_ONE);
    assert.equal((await allowanceOf(ada)).uses_left, 3);
  });
}

const OWN_WRITINGS = { times: member_writings_per_day };
const OWN_SEARCHES = { times: member_searches_per_day, has_search: 1 };

for (const [name, own, needs_search, words] of [
  ['new dishes', OWN_WRITINGS, false, /^You have asked for 10 new dishes today/],
  ['searches', OWN_SEARCHES, true, /you have had 5 looked up today/],
] as const) {
  test(`a member's own limit on ${name} is a use, also when every place is taken`, async (t) => {
    const { server, ada } = await start(t);
    const [bob, eve] = [
      addMember(server, 'bob@example.test'),
      addMember(server, 'eve@example.test'),
    ];
    const finish = await holdPlaces(server, [bob, bob, eve, eve]);
    haveWritten(server, { ...own, member_id: ada.id });
    if (needs_search) needSearches(server);

    const told = await refusalOf(askForDish(ada, 'Soup'), 429);

    assert.match(told, words);
    assert.match(told, TOOK_ONE);
    assert.equal((await allowanceOf(ada)).uses_left, 4);
    await finish();
  });
}

test("a member's own limit on searches is a use, also when the site has no new dishes left", async (t) => {
  const { server, ada } = await start(t);
  haveWritten(server, { ...OWN_SEARCHES, member_id: ada.id });
  haveWritten(server, { times: site_writings_per_day });
  // Whether this one would have to be looked up is not known before its recipe is asked for.
  assert.doesNotMatch(await refusalOf(askForDish(ada, 'Pie'), 429), /import/);
  assert.equal((await allowanceOf(ada)).uses_left, 5);

  needSearches(server);
  const told = await refusalOf(askForDish(ada, 'Soup'), 429);

  assert.match(told, /you have had 5 looked up today/);
  assert.match(told, TOOK_ONE);
  assert.equal((await allowanceOf(ada)).uses_left, 4);
});

test('a use that was given back is none of the site’s, and none of the free ones', async (t) => {
  const { server, ada } = await start(t, { site_uses_per_day: 2 });
  await recreatedRecipe(ada, 'Omelette');
  haveWritten(server, { times: site_writings_per_day });
  for (let asked = 0; asked < 6; asked += 1) await refusalOf(askForDish(ada, 'Soup'), 429);
  assert.equal((await allowanceOf(ada)).uses_left, 4);
  assert.equal((await askForDish(ada, 'Omelette')).status, 200);
  assert.equal((await allowanceOf(ada)).uses_left, 4);
});

test('one request sent twice at once has its one use given back once', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(ada, 'Omelette');
  haveWritten(server, { times: site_writings_per_day });
  slowDown(server.recipe_ai);
  const id = randomUUID();
  const answers = await Promise.all([askForDish(ada, 'Soup', id), askForDish(ada, 'Soup', id)]);
  assert.deepEqual(
    answers.map(({ status }) => status),
    [429, 429],
  );
  assert.equal((await allowanceOf(ada)).uses_left, 4);
  assert.deepEqual(
    usesIn(server).map(({ is_given_back }) => is_given_back),
    [0, 1],
  );
});

test('a dish in pictures that the site has no room for gives the use back too', async (t) => {
  const { server, ada } = await start(t);
  haveWritten(server, { times: site_writings_per_day });
  server.recipe_ai.look = async () => ({
    ...{ kind: 'dish', dish: { maker_name: null, dish_name: 'Pie' } },
    ...{ is_search_needed: false, spend: SPEND },
  });
  const sent = { id: randomUUID(), pictures: [jpeg()], may_recreate_dish: true };
  const words = await refusalOf(ada.api('POST', '/recipes/from-pictures', sent), 429);
  assert.doesNotMatch(words, /import/);
  assert.equal((await allowanceOf(ada)).uses_left, 5);
});
