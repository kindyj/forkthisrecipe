import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PageError } from '../ports/index.ts';
import {
  CAPTION,
  NO_RECIPE,
  POST_URL,
  RECIPE,
  send,
  SHARE_URL,
  spent,
  startWithPost,
  VIDEO_URL,
} from '../testing/instagram-server.ts';
import { addMember } from '../testing/members.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { importLink, refusalOf } from '../testing/recipes.ts';

test('a recipe in the caption is read from it, and the video is left alone', async (t) => {
  const { server, ada, asked, uses } = await startWithPost(t);
  const { source, current_version } = await importLink(ada, SHARE_URL);
  assert.deepEqual(source, {
    source_id: source?.source_id,
    kind: 'web',
    url: POST_URL,
    title: PANCAKES.title,
    creator_name: 'Cook Example',
    creator_url: 'https://www.instagram.com/cook.example',
    is_hidden: false,
  });
  assert.deepEqual(current_version.content, PANCAKES);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'text', about: CAPTION }]);
  assert.deepEqual(server.video_files.opened, []);
  assert.deepEqual([asked().length, uses()], [1, spent(1)]);
});

test('without one the video is watched, for the same one use', async (t) => {
  const { server, ada, uses } = await startWithPost(t, [NO_RECIPE, RECIPE]);
  const { source } = await importLink(ada, POST_URL);
  assert.equal(source?.creator_name, 'Cook Example');
  assert.deepEqual(server.recipe_ai.asked, [
    { kind: 'text', about: CAPTION },
    { kind: 'video_file', about: VIDEO_URL },
  ]);
  assert.equal(server.video_files.closed_count, 1);
  assert.deepEqual(uses(), spent(2));
});

test('a member with one use left can have both questions asked', async (t) => {
  const { server, ada, uses } = await startWithPost(t, [
    RECIPE,
    RECIPE,
    RECIPE,
    RECIPE,
    NO_RECIPE,
    RECIPE,
  ]);
  for (const code of ['aaaaa', 'bbbbb', 'ccccc', 'ddddd', 'eeeee']) {
    await importLink(ada, `https://www.instagram.com/p/${code}`);
  }
  assert.equal(uses().length, 5);
  assert.equal(server.recipe_ai.asked.length, 6);
  assert.equal((await send(ada, 'https://www.instagram.com/p/fffff')).status, 429);
});

test('a reel without a caption is only watched', async (t) => {
  const { ada, asked, uses } = await startWithPost(t, [RECIPE], { text: '' });
  await importLink(ada, POST_URL);
  assert.deepEqual([asked(), uses()], [['video_file'], spent(1)]);
});

test('a video without a recipe says so, and costs the one use', async (t) => {
  const { server, ada, uses } = await startWithPost(t, [NO_RECIPE, NO_RECIPE]);
  assert.match(await refusalOf(send(ada), 422), /^No recipe was found there\./);
  assert.deepEqual(uses(), spent(2));
  assert.deepEqual(server.database.all('SELECT id FROM sources'), []);
});

test('every link to one post shares its source', async (t) => {
  const { server, ada } = await startWithPost(t);
  const eve = addMember(server, 'eve@example.test');
  const first = await importLink(ada, SHARE_URL);
  for (const url of [POST_URL, 'https://instagram.com/cook.example/reel/AbC-12_xYz9/?igsh=1']) {
    assert.equal((await importLink(eve, url)).source?.source_id, first.source?.source_id);
  }
  assert.equal(server.recipe_ai.asked.length, 1);
});

const UNREADABLE =
  'That Instagram post could not be read. It may be private or need a sign-in. Check the link, or paste the recipe as text instead.';

test('a post that cannot be read is refused in its own words, and costs nothing', async (t) => {
  const { server, ada, asked, uses } = await startWithPost(t);
  server.page_reader.readPage = async () => {
    throw new PageError('it has no text');
  };
  assert.equal(await refusalOf(send(ada), 422), UNREADABLE);
  assert.deepEqual([asked(), uses()], [[], []]);
});

test('a share link is kept only once it leads to the post’s own address', async (t) => {
  const { server, ada, uses } = await startWithPost(t);
  delete server.page_reader.redirects[SHARE_URL];
  assert.equal(await refusalOf(send(ada, SHARE_URL), 422), UNREADABLE);
  assert.deepEqual(uses(), []);
});

test('a hidden post stays hidden by every link to it', async (t) => {
  const { server, ada } = await startWithPost(t);
  const eve = addMember(server, 'eve@example.test');
  await importLink(ada, POST_URL);
  const body = { address: 'https://www.instagram.com/reel/AbC-12_xYz9/?igsh=1', reason: 'Mine.' };
  assert.equal((await eve.api('POST', '/removal-requests', body)).status, 204);
  for (const url of [POST_URL, SHARE_URL]) {
    assert.match(await refusalOf(send(eve, url), 410), /taken off the site/);
  }
});

test('a web page without a recipe is not taken for a post', async (t) => {
  const { server, ada } = await startWithPost(t, [NO_RECIPE]);
  delete server.page_reader.page.video;
  const refusal = await refusalOf(send(ada, 'https://blog.example.com/a'), 422);
  assert.match(refusal, /^No recipe was found there\./);
});
