import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { AiSentError, type RecipeAi } from '../ports/index.ts';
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

/** Puts dishes of today in the database, as other members would have made them. */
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

const writingsOf = ({ database }: TestServer) =>
  database
    .all('SELECT member_id, has_search, queries_count FROM recreation_writings')
    .map((row) => ({ ...row }));

const refused = async (member: TestMember, dish_text = 'Something new') =>
  refusalOf(askForDish(member, dish_text), 429);

test('the limits are those the costs were worked out for', () => {
  assert.deepEqual(RECREATION_LIMITS, {
    member_writings_per_day: 10,
    member_searches_per_day: 5,
    site_writings_per_day: 100,
    site_searches_per_day: 50,
    site_queries_per_day: 150,
  });
  assert.ok(site_queries_per_day * 31 < 5000);
  assert.ok(site_searches_per_day <= site_writings_per_day);
});

test('a member has so many new recreations a day, and a kept one is not among them', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(addMember(server, 'eve@example.test'), 'Omelette');
  haveWritten(server, { times: member_writings_per_day - 1, member_id: ada.id });
  await recreatedRecipe(ada, 'Soup');

  assert.match(
    await refused(ada),
    /^You have asked for 10 new dishes today, counting any that could not be recreated\. .*2026-01-03/,
  );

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

  assert.match(
    await refused(ada),
    /^That dish has to be looked up on the web, and you have had 5 looked up today\. .*2026-01-03/,
  );

  server.recipe_ai.identify = identify;
  await recreatedRecipe(ada, 'Soup');
});

for (const [name, written, words] of [
  ['new dishes', { times: site_writings_per_day }, /^The site has taken as many new dishes/],
  ['searches', { times: site_searches_per_day, has_search: 1 }, /the site has looked up as many/],
  [
    'queries',
    { times: 1, has_search: 1, queries_count: site_queries_per_day - 29 },
    /the site has looked up as many/,
  ],
] as const) {
  test(`the site has so many ${name} a day for everybody, an admin among them`, async (t) => {
    const { server } = await start(t);
    needSearches(server);
    const admin = addMember(server, TEST_ADMIN_EMAIL);
    haveWritten(server, written);
    const refusal = await refused(admin);
    assert.match(refusal, words);
    assert.match(refusal, /today as it can\. Try again from 2026-01-03 at 00:00 UTC\.$/);
    server.clock.advance(DAY_MS);
    await recreatedRecipe(admin, 'Soup');
  });
}

test('a writing is kept with how many queries it reported, and outlives the account', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  await recreatedRecipe(ada, 'Soup');
  assert.deepEqual(writingsOf(server), [{ member_id: ada.id, has_search: 1, queries_count: 1 }]);

  await ada.api('DELETE', '/account');

  assert.deepEqual(writingsOf(server), [{ member_id: null, has_search: 1, queries_count: 1 }]);
});

test('a search whose queries never became known counts as several', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  const [writing] = server.database.all('SELECT queries_count FROM recreation_writings');
  assert.equal(writing?.queries_count, 10);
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
    [20, 10],
  );
});

test('a search is taken to make many queries until its answer says how many', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  haveWritten(server, { times: 1, has_search: 1, queries_count: site_queries_per_day - 30 });
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async (...asked) => {
    // Another that is asked for meanwhile finds nothing left.
    const other = addMember(server, 'eve@example.test');
    server.recipe_ai.invent = () => assert.fail('it was asked for');
    assert.match(await refused(other), /the site has looked up as many/);
    server.recipe_ai.invent = invent;
    return invent(...asked);
  };
  await recreatedRecipe(ada, 'Soup');
  // It made one, so that 29 are left.
  assert.match(await refused(addMember(server, 'bob@example.test')), /the site has looked up/);
});

test('a dish the AI turns out not to know counts once, as one that was looked up', async (t) => {
  const { server, ada } = await start(t);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async (_dish, may_search) => ({
    ...{ kind: 'unknown', web_search: null, spend: SPEND },
    queries_count: may_search ? 2 : 0,
  });
  for (let asked = 0; asked < member_searches_per_day; asked += 1) {
    await refusalOf(askForDish(ada, 'Something new'), 422);
  }
  assert.deepEqual(
    writingsOf(server),
    Array(member_searches_per_day).fill({ member_id: ada.id, has_search: 1, queries_count: 2 }),
  );
  assert.match(await refused(ada), /you have had 5 looked up today/);

  // That one counts too, and four more can come.
  server.recipe_ai.invent = invent;
  const left = member_writings_per_day - member_searches_per_day - 1;
  for (let asked = 0; asked < left; asked += 1) await recreatedRecipe(ada, `Soup ${asked}`);
  assert.match(await refused(ada), /^You have asked for 10 new dishes today/);
});

test('a dish that turns out to need a search is refused without one left, with what it cost', async (t) => {
  const { server, ada } = await start(t);
  haveWritten(server, { times: member_searches_per_day, has_search: 1, member_id: ada.id });
  server.recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND },
  });
  assert.match(await refused(ada), /you have had 5 looked up today/);
  const [use] = server.database.all('SELECT input_tokens FROM ai_uses');
  assert.equal(use?.input_tokens, 2 * (SPEND.input_tokens ?? 0));
  assert.equal(writingsOf(server).at(-1)?.has_search, 0);
});

test('a search that came second and never answered counts as many queries too', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async (_dish, may_search) => {
    if (may_search) throw new AiSentError('its answer broke off', SPEND);
    return { kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND };
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  assert.deepEqual(writingsOf(server), [{ member_id: ada.id, has_search: 1, queries_count: 10 }]);
});

test('a dish that needs no search is counted without one', async (t) => {
  const { server, ada } = await start(t);
  await recreatedRecipe(ada, 'Soup');
  assert.deepEqual(writingsOf(server), [{ member_id: ada.id, has_search: 0, queries_count: 0 }]);
});

test('a search that was not sent is taken back, and the dish still counts', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async (_dish, may_search) => {
    if (may_search) throw new Error('the AI is away');
    return { kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND };
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  assert.deepEqual(writingsOf(server), [{ member_id: ada.id, has_search: 0, queries_count: 0 }]);
});

test('a dish of an account that was deleted while it was named is counted as nobody’s', async (t) => {
  const { server, ada } = await start(t);
  const { identify } = server.recipe_ai;
  server.recipe_ai.identify = async (dish_text) => {
    await ada.api('DELETE', '/account');
    return identify(dish_text);
  };
  const response = await askForDish(ada, 'Soup');
  assert.ok(response.status >= 400 && response.status < 500, String(response.status));
  assert.deepEqual(writingsOf(server), [{ member_id: null, has_search: 0, queries_count: 0 }]);
});

test('one address can name so many dishes an hour', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.identify = async () => ({ kind: 'no_dish', why: 'unclear', spend: SPEND });
  const { max_attempts } = ATTEMPT_LIMITS.recipe_import;
  for (let sent = 0; sent < max_attempts; sent += 1) {
    await refusalOf(askForDish(ada, 'Soup'), 422);
  }
  await refusalOf(askForDish(ada, 'Soup'), 429);
  assert.equal(server.recipe_ai.asked.length, max_attempts);
});

test('all the questions about a dish end together, 100 seconds after the first', async (t) => {
  const { server, ada } = await start(t);
  const { recipe_ai } = server;
  const { timeout } = AbortSignal;
  const started: { ms: number; signal: AbortSignal }[] = [];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    const signal = timeout.call(AbortSignal, ms);
    started.push({ ms, signal });
    return signal;
  });
  const given: AbortSignal[] = [];
  const { nameDish, recreate } = recipe_ai;
  Object.assign(recipe_ai, {
    nameDish: (dish_text: string, signal: AbortSignal) => {
      given.push(signal);
      return nameDish(dish_text);
    },
    recreate: (...[dish, asked]: Parameters<RecipeAi['recreate']>) => {
      given.push(asked.signal);
      return recreate(dish, asked);
    },
  });
  recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND },
  });

  await refusalOf(askForDish(ada, 'Soup'), 422);

  const [one, ...others] = started.filter(({ ms }) => ms === 100_000);
  assert.deepEqual(others, []);
  assert.equal(given.length, 3);
  for (const signal of given) assert.equal(signal, one?.signal);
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
