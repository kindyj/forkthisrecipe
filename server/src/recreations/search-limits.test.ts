import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { AiSentError } from '../ports/index.ts';
import { addMember } from '../testing/members.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import {
  askForDish,
  haveWritten,
  needSearches,
  recreatedRecipe,
  writingsOf,
} from '../testing/recreations.ts';
import { startTestServer, TEST_LIMITS } from '../testing/test-server.ts';
import { RECREATION_LIMITS } from './limits.ts';

const { member_searches_per_day, site_queries_per_day } = RECREATION_LIMITS;

async function start(t: TestContext) {
  const allowance_limits = { ...TEST_LIMITS, free_uses_per_month: 1000, site_uses_per_day: 1000 };
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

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

test('a search that came second and never answered counts as many queries too', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async (_dish, may_search) => {
    if (may_search) throw new AiSentError('its answer broke off', SPEND);
    return { kind: 'unknown', web_search: null, queries_count: 0, spend: SPEND };
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  assert.deepEqual(writingsOf(server), [{ member_id: ada.id, has_search: 1, queries_count: 10 }]);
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

test('while searches wait for their answers, the site is busy and the day is not used up', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  haveWritten(server, { times: 1, has_search: 1, queries_count: site_queries_per_day - 30 });
  const eve = addMember(server, 'eve@example.test');
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async (...asked) => {
    server.recipe_ai.invent = () => assert.fail('it was asked for');
    assert.deepEqual(writingsOf(server).at(-1), {
      ...{ member_id: ada.id, has_search: 1, queries_count: null },
    });
    const busy = await askForDish(eve, 'Stew');
    assert.equal(busy.headers.get('retry-after'), '60');
    assert.match(
      await refusalOf(Promise.resolve(busy), 503),
      /^The site is looking up other dishes just now\. Try again in a minute\. This took one of your imports\.$/,
    );
    server.recipe_ai.invent = invent;
    return { ...(await invent(...asked)), queries_count: 0 };
  };
  await recreatedRecipe(ada, 'Soup');

  // It made none, so there is room for one more, and then the day is used up.
  await recreatedRecipe(eve, 'Stew');
  assert.match(
    await refusalOf(askForDish(eve, 'Pie'), 429),
    /the site has looked up as many today as it can/,
  );
});

test('a dish written without a search, whose answer was no use, was not looked up', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  await refusalOf(askForDish(ada, 'Soup'), 503);
  assert.deepEqual(writingsOf(server), [{ member_id: ada.id, has_search: 0, queries_count: 0 }]);
});

test('a search whose answer nobody waits for any more counts as one that did not say', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  haveWritten(server, { times: 5, has_search: 1, queries_count: null });
  await refusalOf(askForDish(ada, 'Soup'), 503);
  server.clock.advance(100_000);
  await recreatedRecipe(ada, 'Soup');

  // Ten each: with one more query reported, those of today leave no room.
  haveWritten(server, { times: 1, has_search: 1, queries_count: site_queries_per_day - 80 });
  assert.match(await refusalOf(askForDish(ada, 'Stew'), 429), /the site has looked up as many/);
});

test('a search that comes second is one that is waited for too', async (t) => {
  const { server, ada } = await start(t);
  const waiting: unknown[] = [];
  server.recipe_ai.invent = async (_dish, may_search) => {
    waiting.push(...writingsOf(server));
    return {
      ...{ kind: 'unknown', web_search: null, spend: SPEND },
      queries_count: may_search ? 2 : 0,
    };
  };
  await refusalOf(askForDish(ada, 'Soup'), 422);
  assert.deepEqual(waiting, [
    { member_id: ada.id, has_search: 0, queries_count: 0 },
    { member_id: ada.id, has_search: 1, queries_count: null },
  ]);
});

test('five searches that did not say leave the others of the day', async (t) => {
  const { server } = await start(t);
  needSearches(server);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async () => {
    throw new AiSentError('its answer broke off', SPEND);
  };
  const eve = addMember(server, 'eve@example.test');
  for (let asked = 0; asked < member_searches_per_day; asked += 1) {
    await refusalOf(askForDish(eve, `Soup ${asked}`), 503);
  }
  server.recipe_ai.invent = invent;
  await recreatedRecipe(addMember(server, 'bob@example.test'), 'Stew');
});

test('searches sent together cannot pass a member’s limit', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  haveWritten(server, {
    ...{ times: member_searches_per_day - 1, has_search: 1, member_id: ada.id },
  });
  const answers = await Promise.all([askForDish(ada, 'Soup'), askForDish(ada, 'Stew')]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 429]);
});

test('a dish that a search did not find is not searched for again', async (t) => {
  const { server, ada } = await start(t);
  needSearches(server);
  server.recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 1, spend: SPEND },
  });
  await refusalOf(askForDish(ada, 'Soup'), 422);
  assert.deepEqual(
    server.recipe_ai.asked.map(({ kind }) => kind),
    ['dish', 'searching recreation'],
  );
});
