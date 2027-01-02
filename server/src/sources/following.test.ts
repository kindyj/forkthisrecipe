import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { recipeSchema } from '@forkthisrecipe/shared';

import { addMember, type TestMember } from '../testing/members.ts';
import { importLink, PAGE_URL, refusalOf, VIDEO_URL } from '../testing/recipes.ts';
import { startTestServer, TEST_LIMITS, type TestServer } from '../testing/test-server.ts';

const SHORT_URL = 'https://short.example.com/x';

async function start(t: TestContext, allowance_limits = TEST_LIMITS) {
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  const [ada, eve] = [addMember(server, 'ada@example.test'), addMember(server, 'eve@example.test')];
  return { server, ada, eve };
}

const send = (member: TestMember, url: string) =>
  member.api('POST', '/recipes/import', { id: randomUUID(), url });

const hide = async (member: TestMember, address: string) => {
  const body = { address, reason: 'Mine.' };
  assert.equal((await member.api('POST', '/removal-requests', body)).status, 204);
};

/** Does something once while a page is being read. */
function whilePageIsRead({ page_reader }: TestServer, act: () => Promise<unknown>): void {
  const { readPage } = page_reader;
  page_reader.readPage = async (url) => {
    page_reader.readPage = readPage;
    await act();
    return readPage(url);
  };
}

for (const [name, leads_to] of [
  ['a page', PAGE_URL],
  ['a link that leads to a video', VIDEO_URL],
] as const) {
  test(`an account deleted while ${name} is read is answered 409, and costs nothing`, async (t) => {
    const { server, ada } = await start(t);
    server.page_reader.redirects[SHORT_URL] = leads_to;
    whilePageIsRead(server, () => ada.api('DELETE', '/account'));

    assert.match(await refusalOf(send(ada, SHORT_URL), 409), /You left the household/);

    assert.deepEqual(server.logged_errors, []);
    assert.deepEqual(server.recipe_ai.asked, []);
    assert.deepEqual(server.database.all('SELECT id FROM ai_uses'), []);
  });
}

/** For a test of two requests that wait for each other: if one never comes, the test fails. */
const WAITING = { timeout: 10_000 };

/**
 * Sends one link for two members and gives the statuses. Both get the page at the same moment, and
 * the first member always goes on first: the second request is sent once the first is at the page.
 */
async function sendTogether(
  { page_reader }: TestServer,
  [first, second]: [TestMember, TestMember],
  meanwhile: () => Promise<unknown> = async () => undefined,
): Promise<number[]> {
  const { readPage } = page_reader;
  const [first_is_here, both_are_here] = [
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
  ];
  let readers = 0;
  page_reader.readPage = async (url) => {
    readers += 1;
    if (readers === 1) first_is_here.resolve();
    else {
      await meanwhile();
      both_are_here.resolve();
    }
    await both_are_here.promise;
    return readPage(url);
  };
  const first_answer = send(first, PAGE_URL);
  await first_is_here.promise;
  const answers = await Promise.all([first_answer, send(second, PAGE_URL)]);
  return answers.map(({ status }) => status);
}

test(
  'a member is not refused for one whose account is deleted while both wait',
  WAITING,
  async (t) => {
    const { server, ada, eve } = await start(t);
    const deleteAda = () => ada.api('DELETE', '/account');
    assert.deepEqual(await sendTogether(server, [ada, eve], deleteAda), [409, 201]);
  },
);

test('a member with uses left is not refused for one who has none', WAITING, async (t) => {
  const { server, ada, eve } = await start(t, { ...TEST_LIMITS, free_uses_per_month: 0 });
  server.database.run('INSERT INTO beta_testers VALUES (?, 1)', eve.email);
  assert.deepEqual(await sendTogether(server, [ada, eve]), [429, 201]);
});

for (const [name, leads_to, saved_url, sent_url] of [
  ['the short link it was saved by', PAGE_URL, SHORT_URL, SHORT_URL],
  ['a short link to its video', VIDEO_URL, VIDEO_URL, SHORT_URL],
  ['its address with a query', PAGE_URL, PAGE_URL, `${PAGE_URL}?a=1`],
  ['a short link to its address with a query', `${PAGE_URL}?a=1`, PAGE_URL, SHORT_URL],
] as const) {
  test(`a hidden source the household has is given again by ${name}`, async (t) => {
    const { server, ada, eve } = await start(t);
    server.page_reader.redirects[SHORT_URL] = leads_to;
    const recipe = await importLink(ada, saved_url);
    await hide(eve, recipe.source?.url ?? assert.fail());

    const again = await send(ada, sent_url);

    assert.equal(again.status, 200);
    assert.equal(recipeSchema.parse(await again.json()).id, recipe.id);
    assert.match(await refusalOf(send(eve, sent_url), 410), /taken off the site/);
    assert.equal(server.recipe_ai.asked.length, 1);
  });
}

for (const [name, saved, sent, status] of [
  ['another value of a parameter', '?id=1', '?id=2', 410],
  ['a parameter more', '?id=1', '?id=1&a=1', 200],
  ['a parameter less', '?id=1&a=1', '?id=1', 200],
  ['the parameters in another order', '?id=1&a=1', '?a=1&id=1', 200],
  ['one parameter in common and one not', '?id=1&a=1', '?id=2&a=1', 410],
] as const) {
  test(`a hidden page the household has, sent with ${name}, answers ${status}`, async (t) => {
    const { ada, eve } = await start(t);
    await importLink(ada, `${PAGE_URL}${saved}`);
    await hide(eve, `${PAGE_URL}${saved}`);
    assert.equal((await send(ada, `${PAGE_URL}${sent}`)).status, status);
  });
}

test('an older copy of the page is given when the newest is of another query', async (t) => {
  const { server, ada, eve } = await start(t);
  const urls = [`${PAGE_URL}?id=1`, `${PAGE_URL}?id=2`];
  const recipes = [];
  for (const url of urls) {
    server.clock.advance(1000);
    recipes.push(await importLink(ada, url));
  }
  for (const url of urls) await hide(eve, url);
  const again = await importLink(ada, `${PAGE_URL}?id=1&a=1`);
  assert.equal(again.id, recipes[0]?.id);
});

for (const [name, saved, sent, given] of [
  ['the copy sharing the most parameters', ['?id=1', ''], '?id=1&a=1', '?id=1'],
  ['the closest of three', ['?id=1', '?id=1&a=1', ''], '?id=1&a=1&b=1', '?id=1&a=1'],
  ['the newest of two that share as many', ['?a=1', '?id=1'], '?id=1&a=1', '?id=1'],
  ['the newest when the page is sent without a query', ['?id=1', '?id=2'], '', '?id=2'],
  ['the newest, not the longer, when sent without a query', ['?id=1&a=1', '?id=1'], '', '?id=1'],
] as const) {
  test(`of a household's copies of a hidden page, ${name} is given`, async (t) => {
    const { server, ada, eve } = await start(t);
    const recipe_ids = new Map<string, string>();
    for (const query of saved) {
      server.clock.advance(1000);
      recipe_ids.set(query, (await importLink(ada, `${PAGE_URL}${query}`)).id);
    }
    for (const query of saved) await hide(eve, `${PAGE_URL}${query}`);
    const again = await importLink(ada, `${PAGE_URL}${sent}`);
    assert.equal(again.id, recipe_ids.get(given));
  });
}

test('a hidden page at the top of a site is told apart from others by its query', async (t) => {
  const { ada, eve } = await start(t);
  await importLink(ada, 'https://blog.example.com/?p=1');
  await importLink(eve, 'https://blog.example.com/?p=2');
  await hide(eve, 'https://blog.example.com/?p=1');
  await hide(eve, 'https://blog.example.com/?p=2');
  assert.match(await refusalOf(send(ada, 'https://blog.example.com/?p=2'), 410), /taken off/);
});

test('who leaves the household while a link is followed is not given its recipe', async (t) => {
  const { server, ada, eve } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await importLink(ada, PAGE_URL);
  await hide(eve, PAGE_URL);
  server.page_reader.redirects[SHORT_URL] = PAGE_URL;
  whilePageIsRead(server, () => bob.api('POST', '/household/leave'));
  assert.match(await refusalOf(send(bob, SHORT_URL), 409), /You left the household/);
});
