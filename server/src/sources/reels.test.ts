import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { PageError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, SPEND } from '../testing/recipe-ports.ts';
import { importLink, refusalOf } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

const REEL_URL = 'https://www.facebook.com/reel/100200300400500';
const SHARE_URLS = ['1AbCdEfGhI', '1ZyXwVuTsR'].map(
  (code) => `https://www.facebook.com/share/r/${code}`,
);
const CAPTION = 'Pancakes! 200 g flour, 2 eggs. 1. Mix. 2. Fry.';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  server.page_reader.page = {
    text: CAPTION,
    title: null,
    author_name: 'Cook Example',
    author_url: 'https://www.facebook.com/cook.example',
  };
  for (const [index, url] of SHARE_URLS.entries()) {
    server.page_reader.redirects[url] = `${REEL_URL}/?fs=e&rdid=${index}`;
  }
  const [ada, eve] = [addMember(server, 'ada@example.test'), addMember(server, 'eve@example.test')];
  const countUses = () => server.database.all('SELECT id FROM ai_uses').length;
  return { server, ada, eve, countUses };
}

const send = (member: TestMember, url: string) =>
  member.api('POST', '/recipes/import', { id: randomUUID(), url });

test('a reel is read from its caption, and credits its creator and its own address', async (t) => {
  const { server, ada } = await start(t);
  const { source, current_version } = await importLink(ada, `${SHARE_URLS[0]}/?mibextid=xyz`);
  assert.deepEqual(source, {
    source_id: source?.source_id,
    kind: 'web',
    url: REEL_URL,
    title: PANCAKES.title,
    creator_name: 'Cook Example',
    creator_url: 'https://www.facebook.com/cook.example',
    is_hidden: false,
  });
  assert.deepEqual(current_version.content, PANCAKES);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'text', about: CAPTION }]);
});

test('every link to one reel shares its source and its one use', async (t) => {
  const { server, ada, eve, countUses } = await start(t);
  const first = await importLink(ada, SHARE_URLS[0]);
  for (const url of [SHARE_URLS[1], REEL_URL, 'https://m.facebook.com/watch/?v=100200300400500']) {
    const { source } = await importLink(eve, url);
    assert.equal(source?.source_id, first.source?.source_id);
  }
  assert.deepEqual([server.recipe_ai.asked.length, countUses()], [1, 1]);
});

test('a reel that cannot be read is refused in its own words, and costs nothing', async (t) => {
  const { server, ada, countUses } = await start(t);
  server.page_reader.readPage = async () => {
    throw new PageError('it has no text');
  };
  assert.equal(
    await refusalOf(send(ada, REEL_URL), 422),
    'That Facebook reel could not be read. It may be private, need a sign-in or have no caption. Check the link, or paste the recipe as text instead.',
  );
  assert.deepEqual([server.recipe_ai.asked.length, countUses()], [0, 0]);
});

for (const url of [SHARE_URLS[0] ?? assert.fail(), 'https://fb.watch/abc']) {
  test(`${url} is kept only once it leads to the reel's own address`, async (t) => {
    const { server, ada, countUses } = await start(t);
    delete server.page_reader.redirects[url];
    assert.match(await refusalOf(send(ada, url), 422), /^That Facebook reel could not be read/);
    assert.deepEqual([server.recipe_ai.asked.length, countUses()], [0, 0]);

    server.page_reader.redirects[url] = REEL_URL;
    assert.equal((await importLink(ada, url)).source?.url, REEL_URL);
  });
}

test('a caption without a recipe says so, and keeps no source', async (t) => {
  const { server, ada, countUses } = await start(t);
  server.recipe_ai.read = async () => ({ kind: 'not_a_recipe', spend: SPEND });
  assert.match(await refusalOf(send(ada, REEL_URL), 422), /^No recipe was found there/);
  assert.deepEqual(server.database.all('SELECT id FROM sources'), []);
  assert.equal(countUses(), 1);
});

for (const [name, url] of [
  ['a link', 'https://www.facebook.com/cook.example'],
  ['a link that leads', 'https://fb.watch/abc'],
] as const) {
  test(`${name} to something else on Facebook is refused, and costs nothing`, async (t) => {
    const { server, ada, countUses } = await start(t);
    server.page_reader.redirects[url] = 'https://www.facebook.com/cook.example/posts/1';
    assert.match(await refusalOf(send(ada, url), 400), /does not lead to one reel or video/);
    assert.deepEqual([server.recipe_ai.asked.length, countUses()], [0, 0]);
  });
}

test('a hidden reel stays hidden by every link to it', async (t) => {
  const { ada, eve } = await start(t);
  await importLink(ada, SHARE_URLS[0]);
  const body = { address: `${REEL_URL}/?fs=e`, reason: 'Mine.' };
  assert.equal((await eve.api('POST', '/removal-requests', body)).status, 204);
  for (const url of [REEL_URL, SHARE_URLS[1] ?? assert.fail()]) {
    assert.match(await refusalOf(send(eve, url), 410), /taken off the site/);
  }
});
