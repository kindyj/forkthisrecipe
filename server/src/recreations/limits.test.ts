import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { askForDish, recreatedRecipe } from '../testing/recreations.ts';
import {
  startTestServer,
  TEST_ADMIN_EMAIL,
  TEST_LIMITS,
  type TestServer,
} from '../testing/test-server.ts';
import { RECREATION_LIMITS } from './limits.ts';
import { recreationPlaces } from './recreation-places.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const { member_writings_per_day, member_searches_per_day } = RECREATION_LIMITS;
const { site_writings_per_day, site_searches_per_day, site_queries_per_day } = RECREATION_LIMITS;

/** Members have uses enough, so that only the limits on recreations stand in the way. */
async function start(t: TestContext) {
  const allowance_limits = { ...TEST_LIMITS, free_uses_per_month: 1000, site_uses_per_day: 1000 };
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

function needSearches({ recipe_ai }: TestServer) {
  const { identify } = recipe_ai;
  recipe_ai.identify = async (dish_text) => ({
    ...(await identify(dish_text)),
    is_search_needed: true,
  });
}

/** Puts writings of today in the database, as other members would have made them. */
function haveWritten(
  { database, clock }: TestServer,
  written: { times: number; has_search?: number; queries_count?: number; member_id?: string },
) {
  const { times, has_search = 0, queries_count = 0, member_id = null } = written;
  for (let made = 0; made < times; made += 1) {
    database.run(
      `INSERT INTO recreation_writings (id, member_id, has_search, queries_count, asked_at_ms)
       VALUES (?, ?, ?, ?, ?)`,
      ...[`${times}-${has_search}-${made}`, member_id, has_search, queries_count],
      clock.now().getTime(),
    );
  }
}

const refused = async (member: TestMember, dish_text = 'Something new') =>
  refusalOf(askForDish(member, dish_text), 429);

test('the limits keep the reported searches of a month below the free ones', () => {
  assert.ok(site_queries_per_day * 31 < 5000);
  assert.ok(site_searches_per_day <= site_writings_per_day);
});

test('a member has so many new recreations a day, and a kept one is not among them', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(addMember(server, 'eve@example.test'), 'Omelette');
  haveWritten(server, { times: member_writings_per_day - 1, member_id: ada.id });
  await recreatedRecipe(ada, 'Soup');

  assert.match(await refused(ada), /^You have had 10 new dishes recreated today\. .*2026-01-03/);

  await recreatedRecipe(ada, 'Omelette');
  await recreatedRecipe(addMember(server, 'bob@example.test'), 'Stew');
  server.clock.advance(DAY_MS);
  await recreatedRecipe(ada, 'Something new');
});

test('a refusal by a limit says when to come back, asks for no recipe, and is a use', async (t) => {
  const { server, ada } = await start(t);
  haveWritten(server, { times: member_writings_per_day, member_id: ada.id });
  const response = await askForDish(ada, 'Soup');
  assert.equal(response.status, 429);
  const until_tomorrow_secs = (Date.UTC(2026, 0, 3) - server.clock.now().getTime()) / 1000;
  assert.equal(response.headers.get('retry-after'), String(Math.ceil(until_tomorrow_secs)));
  assert.deepEqual(
    server.recipe_ai.asked.map(({ kind }) => kind),
    ['dish'],
  );
  assert.equal(server.database.all('SELECT id FROM ai_uses').length, 1);
});

test('a member has so many searches a day, and dishes that need none still come', async (t) => {
  const { server, ada } = await start(t);
  const { identify } = server.recipe_ai;
  needSearches(server);
  haveWritten(server, { times: member_searches_per_day, has_search: 1, member_id: ada.id });

  assert.match(await refused(ada), /has to be looked up on the web, .*2026-01-03/);

  server.recipe_ai.identify = identify;
  await recreatedRecipe(ada, 'Soup');
});

for (const [name, written] of [
  ['new recreations', { times: site_writings_per_day }],
  ['searches', { times: site_searches_per_day, has_search: 1 }],
  ['queries', { times: 1, has_search: 1, queries_count: site_queries_per_day }],
] as const) {
  test(`the site has so many ${name} a day for everybody, an admin among them`, async (t) => {
    const { server } = await start(t);
    needSearches(server);
    const admin = addMember(server, TEST_ADMIN_EMAIL);
    haveWritten(server, written);
    assert.match(await refused(admin), /2026-01-03 at 00:00 UTC/);
    server.clock.advance(DAY_MS);
    await recreatedRecipe(admin, 'Soup');
  });
}

test('a writing is kept with how many queries it reported, and outlives the account', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  await recreatedRecipe(ada, 'Soup');
  const writings = () =>
    server.database
      .all('SELECT member_id, has_search, queries_count FROM recreation_writings')
      .map((row) => ({ ...row }));
  assert.deepEqual(writings(), [{ member_id: ada.id, has_search: 1, queries_count: 1 }]);

  await ada.api('DELETE', '/account');

  assert.deepEqual(writings(), [{ member_id: null, has_search: 1, queries_count: 1 }]);
});

test('a search whose queries never became known counts as several', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  const [writing] = server.database.all('SELECT queries_count FROM recreation_writings');
  assert.equal(writing?.queries_count, 3);
});

test('a search that failed counts the queries it reported, and one that did not say counts several', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer could not be read', SPEND, 20);
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  server.recipe_ai.invent = async (...asked) => ({
    ...(await invent(...asked)),
    queries_count: null,
  });
  await recreatedRecipe(ada, 'Stew');
  const counts = server.database.all('SELECT queries_count FROM recreation_writings');
  assert.deepEqual(
    counts.map(({ queries_count }) => queries_count),
    [20, 3],
  );
});

test('a question that was not sent does not count', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async () => {
    throw new Error('the AI is away');
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  assert.deepEqual(server.database.all('SELECT id FROM recreation_writings'), []);
});

test('dishes sent together cannot pass a limit', async (t) => {
  const { server, ada } = await start(t);
  haveWritten(server, { times: member_writings_per_day - 1, member_id: ada.id });
  const answers = await Promise.all([askForDish(ada, 'Soup'), askForDish(ada, 'Stew')]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 429]);
});

test('the site recreates a few dishes at once, and one member not all of them', () => {
  const takePlace = recreationPlaces();
  const busy = { status: 503, retry_after_secs: 60, message: /Too many dishes/ };
  const free = takePlace('ada');
  takePlace('ada');
  assert.throws(() => takePlace('ada'), busy);
  takePlace('bob');
  takePlace('eve');
  assert.throws(() => takePlace('zoe'), busy);
  free();
  takePlace('zoe');
});

test('a dish the site has needs no place, and a new one without a place is refused after its name was looked at', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(addMember(server, 'eve@example.test'), 'Omelette');
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  const { invent } = server.recipe_ai;
  const both_asked = new Promise<void>((resolve) => {
    let asked_count = 0;
    server.recipe_ai.invent = async (...asked) => {
      asked_count += 1;
      if (asked_count === 2) resolve();
      await held;
      return invent(...asked);
    };
  });
  const waiting = [askForDish(ada, 'Soup'), askForDish(ada, 'Stew')];
  await both_asked;

  await recreatedRecipe(ada, 'Omelette');
  const uses = () => server.database.all('SELECT id FROM ai_uses').length;
  const uses_before = uses();
  const busy = await askForDish(ada, 'Pie');
  assert.equal(busy.status, 503);
  assert.equal(busy.headers.get('retry-after'), '60');
  assert.match(await busy.text(), /Too many dishes/);
  assert.equal(uses(), uses_before + 1);
  assert.equal(server.recipe_ai.asked.at(-1)?.kind, 'dish');

  finish();
  for (const answer of await Promise.all(waiting)) assert.equal(answer.status, 201);
  await recreatedRecipe(ada, 'Pie');
});
