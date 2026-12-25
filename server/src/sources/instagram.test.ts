import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import {
  AiSentError,
  PageError,
  VideoTooLargeError,
  type Page,
  type ReadOutcome,
} from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, SPEND } from '../testing/recipe-ports.ts';
import { importLink, refusalOf } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

const POST_URL = 'https://www.instagram.com/p/AbC-12_xYz9';
const SHARE_URL = 'https://www.instagram.com/share/reel/BaC_d-1';
const VIDEO_URL = 'https://scontent-abc1-1.cdninstagram.com/reel.mp4';
const CAPTION = 'Pancakes! 200 g flour, 2 eggs. 1. Mix. 2. Fry.';
const RECIPE: ReadOutcome = { kind: 'recipe', content: PANCAKES, spend: SPEND };
const NO_RECIPE: ReadOutcome = { kind: 'not_a_recipe', spend: SPEND };
const NONE_THERE = 'No recipe was found in the words of that Instagram post';

/** A server whose AI gives these answers in turn, or fails with them. */
async function start(
  t: TestContext,
  answers: (ReadOutcome | Error)[] = [RECIPE],
  page: Partial<Page> = {},
) {
  const server = await startTestServer();
  t.after(server.stop);
  server.page_reader.page = {
    text: CAPTION,
    title: null,
    author_name: 'Cook Example',
    author_url: 'https://www.instagram.com/cook.example',
    video: { url: VIDEO_URL, duration_secs: 61.25 },
    ...page,
  };
  server.page_reader.redirects[SHARE_URL] =
    'https://www.instagram.com/cook.example/reel/AbC-12_xYz9/?igsh=abc';
  const left = [...answers];
  server.recipe_ai.read = async () => {
    const answer = left.shift() ?? assert.fail('asked too often');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const uses = () =>
    server.database
      .all('SELECT kind, input_tokens, output_tokens, model_id FROM ai_uses')
      // A row has no prototype, which a plain object is not equal to.
      .map((row) => ({ ...row }));
  const asked = () => server.recipe_ai.asked.map(({ kind }) => kind);
  return { server, uses, asked, ada: addMember(server, 'ada@example.test') };
}

const send = (member: TestMember, url = POST_URL) =>
  member.api('POST', '/recipes/import', { id: randomUUID(), url });

const spent = (times: number) => [
  {
    kind: 'link',
    input_tokens: 1200 * times,
    output_tokens: 80 * times,
    model_id: 'stand-in-model',
  },
];

test('a recipe in the caption is read from it, and the video is left alone', async (t) => {
  const { server, ada, asked, uses } = await start(t);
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
  const { server, ada, uses } = await start(t, [NO_RECIPE, RECIPE]);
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
  const { server, ada, uses } = await start(t, [RECIPE, RECIPE, RECIPE, RECIPE, NO_RECIPE, RECIPE]);
  for (const code of ['aaaaa', 'bbbbb', 'ccccc', 'ddddd', 'eeeee']) {
    await importLink(ada, `https://www.instagram.com/p/${code}`);
  }
  assert.equal(uses().length, 5);
  assert.equal(server.recipe_ai.asked.length, 6);
  assert.equal((await send(ada, 'https://www.instagram.com/p/fffff')).status, 429);
});

test('a reel without a caption is only watched', async (t) => {
  const { ada, asked, uses } = await start(t, [RECIPE], { text: '' });
  await importLink(ada, POST_URL);
  assert.deepEqual([asked(), uses()], [['video_file'], spent(1)]);
});

test('a video without a recipe says so, and costs the one use', async (t) => {
  const { server, ada, uses } = await start(t, [NO_RECIPE, NO_RECIPE]);
  assert.match(await refusalOf(send(ada), 422), /^No recipe was found there\./);
  assert.deepEqual(uses(), spent(2));
  assert.deepEqual(server.database.all('SELECT id FROM sources'), []);
});

for (const [name, page, message] of [
  ['a photo', { video: null }, `${NONE_THERE}, and it has no video to watch.`],
  [
    'a video over five minutes',
    { video: { url: VIDEO_URL, duration_secs: 300.1 } },
    `${NONE_THERE}, and its video is too long to watch.`,
  ],
  [
    'a video of unknown length',
    { video: { url: VIDEO_URL, duration_secs: null } },
    `${NONE_THERE}, and its video could not be fetched.`,
  ],
] as const) {
  test(`${name} is not fetched, and the member is told`, async (t) => {
    const { server, ada, uses } = await start(t, [NO_RECIPE], page);
    assert.equal(await refusalOf(send(ada), 422), `${message} You can type the recipe in instead.`);
    assert.deepEqual([server.video_files.opened, uses()], [[], spent(1)]);
  });
}

for (const [name, error, message] of [
  ['cannot be fetched', new PageError('it answered 403'), 'could not be fetched'],
  ['is too large', new VideoTooLargeError('it has 9 bytes'), 'is too long to watch'],
] as const) {
  test(`a video that ${name} is said to be so, and only a question that was asked counts`, async (t) => {
    for (const [text, uses_after] of [
      [CAPTION, spent(1)],
      ['', []],
    ] as const) {
      const { server, ada, uses } = await start(t, [NO_RECIPE], { text });
      server.video_files.open = async () => {
        throw error;
      };
      const refusal = await refusalOf(send(ada), 422);
      assert.equal(
        refusal,
        `${NONE_THERE}, and its video ${message}. You can type the recipe in instead.`,
      );
      assert.deepEqual([uses(), server.logged_errors], [uses_after, []]);
    }
  });
}

test('when the video was not watched, what the caption cost still counts', async (t) => {
  const { server, ada, uses } = await start(t, [NO_RECIPE, new Error('The upload broke off.')]);
  assert.match(await refusalOf(send(ada), 503), /^The AI could not read that just now/);
  assert.deepEqual(uses(), spent(1));
  assert.equal(server.logged_errors.length, 1);
  assert.match(String(server.logged_errors[0]), /The upload broke off/);
  assert.equal(server.video_files.closed_count, 1);
});

test('when watching it may have been paid for, both are recorded', async (t) => {
  const { ada, uses } = await start(t, [NO_RECIPE, new AiSentError('No use.', SPEND)]);
  await refusalOf(send(ada), 503);
  assert.deepEqual(uses(), spent(2));
});

test('without a caption, a video that was not watched costs nothing', async (t) => {
  const { ada, uses } = await start(t, [new Error('The upload broke off.')], { text: '' });
  await refusalOf(send(ada), 503);
  assert.deepEqual(uses(), []);
});

test('every link to one post shares its source', async (t) => {
  const { server, ada } = await start(t);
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
  const { server, ada, asked, uses } = await start(t);
  server.page_reader.readPage = async () => {
    throw new PageError('it has no text');
  };
  assert.equal(await refusalOf(send(ada), 422), UNREADABLE);
  assert.deepEqual([asked(), uses()], [[], []]);
});

test('a share link is kept only once it leads to the post’s own address', async (t) => {
  const { server, ada, uses } = await start(t);
  delete server.page_reader.redirects[SHARE_URL];
  assert.equal(await refusalOf(send(ada, SHARE_URL), 422), UNREADABLE);
  assert.deepEqual(uses(), []);
});

test('a hidden post stays hidden by every link to it', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  await importLink(ada, POST_URL);
  const body = { address: 'https://www.instagram.com/reel/AbC-12_xYz9/?igsh=1', reason: 'Mine.' };
  assert.equal((await eve.api('POST', '/removal-requests', body)).status, 204);
  for (const url of [POST_URL, SHARE_URL]) {
    assert.match(await refusalOf(send(eve, url), 410), /taken off the site/);
  }
});

test('a web page without a recipe is not taken for a post', async (t) => {
  const { server, ada } = await start(t, [NO_RECIPE]);
  delete server.page_reader.page.video;
  const refusal = await refusalOf(send(ada, 'https://blog.example.com/a'), 422);
  assert.match(refusal, /^No recipe was found there\./);
});
