import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AiSentError, PageError, VideoTooLargeError } from '../ports/index.ts';
import {
  CAPTION,
  NO_RECIPE,
  RECIPE,
  send,
  spent,
  startWithPost,
  VIDEO_URL,
} from '../testing/instagram-server.ts';
import { addMember } from '../testing/members.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { MAX_VIDEOS_AT_ONCE } from './video-slots.ts';

const NONE_THERE = 'No recipe was found in the words of that Instagram post';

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
    const { server, ada, uses } = await startWithPost(t, [NO_RECIPE], page);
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
      const { server, ada, uses } = await startWithPost(t, [NO_RECIPE], { text });
      server.video_files.open = async () => {
        throw error;
      };
      const start = text ? NONE_THERE : 'That Instagram post has no caption';
      assert.equal(
        await refusalOf(send(ada), 422),
        `${start}, and its video ${message}. You can type the recipe in instead.`,
      );
      assert.deepEqual([uses(), server.logged_errors], [uses_after, []]);
    }
  });
}

test('when the video was not watched, what the caption cost still counts', async (t) => {
  const { server, ada, uses } = await startWithPost(t, [
    NO_RECIPE,
    new Error('The upload broke off.'),
  ]);
  assert.match(await refusalOf(send(ada), 503), /^The AI could not read that just now/);
  assert.deepEqual(uses(), spent(1));
  assert.equal(server.logged_errors.length, 1);
  assert.match(String(server.logged_errors[0]), /The upload broke off/);
  assert.equal(server.video_files.closed_count, 1);
});

test('when watching it may have been paid for, both are recorded', async (t) => {
  const { ada, uses } = await startWithPost(t, [NO_RECIPE, new AiSentError('No use.', SPEND)]);
  await refusalOf(send(ada), 503);
  assert.deepEqual(uses(), spent(2));
});

test('once a video was opened the use counts, though no question was asked', async (t) => {
  const { ada, uses } = await startWithPost(t, [new Error('The upload broke off.')], { text: '' });
  assert.match(await refusalOf(send(ada), 503), /^The AI could not read that just now/);
  assert.deepEqual(uses(), [
    { kind: 'link', input_tokens: null, output_tokens: null, model_id: null },
  ]);
});

const postUrl = (index: number) => `https://www.instagram.com/p/busy${index}`;

test('a post beyond the videos read at once is refused before anything is asked', async (t) => {
  const { server, ada, uses } = await startWithPost(t, []);
  const bea = addMember(server, 'bea@example.test');
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  let asked_all = () => {};
  const all_asked = new Promise<void>((resolve) => (asked_all = resolve));
  let asked_count = 0;
  server.recipe_ai.read = async () => {
    asked_count += 1;
    if (asked_count === MAX_VIDEOS_AT_ONCE) asked_all();
    await finished;
    return RECIPE;
  };
  const first = Array.from({ length: MAX_VIDEOS_AT_ONCE }, (_, index) => send(ada, postUrl(index)));
  await all_asked;

  const refused = await send(bea, postUrl(99));
  assert.deepEqual(
    [refused.status, refused.headers.get('retry-after'), await refused.json()],
    [503, '60', { error: 'Too many videos are being read just now. Try again in a minute.' }],
  );
  assert.deepEqual([asked_count, uses().length], [MAX_VIDEOS_AT_ONCE, MAX_VIDEOS_AT_ONCE]);

  finish();
  for (const { status } of await Promise.all(first)) assert.equal(status, 201);
  assert.equal((await send(bea, postUrl(99))).status, 201);
});

test('a reading that fails makes room for the next', async (t) => {
  const failures = Array.from({ length: MAX_VIDEOS_AT_ONCE + 1 }, () => new Error('No.'));
  const { server, ada } = await startWithPost(t, [...failures, RECIPE], { text: '' });
  server.recipe_ai.readVideoFile = server.recipe_ai.read;
  const members = failures.map((_, index) => addMember(server, `m${index}@example.test`));
  for (const [index, member] of members.entries()) {
    assert.match(await refusalOf(send(member, postUrl(index)), 503), /^The AI could not read/);
  }
  assert.equal((await send(ada)).status, 201);
});
