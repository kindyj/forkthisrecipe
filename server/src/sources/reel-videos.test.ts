import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PageError, VideoTooLargeError } from '../ports/index.ts';
import { REEL_URL, REEL_VIDEO_URL } from '../testing/facebook-html.ts';
import { CAPTION, NO_RECIPE, RECIPE, send, spent, startWithPost } from '../testing/post-server.ts';
import { importLink, refusalOf } from '../testing/recipes.ts';

const VIDEO = { url: REEL_VIDEO_URL, duration_secs: 61.25 };
const NONE_THERE = 'No recipe was found in the words of that Facebook reel';
const NO_CAPTION = 'That Facebook reel has no caption';

test('a caption without a recipe has the reel watched, for the same one use', async (t) => {
  const { server, ada, uses } = await startWithPost(t, [NO_RECIPE, RECIPE], { video: VIDEO });
  const { source } = await importLink(ada, REEL_URL);
  assert.equal(source?.url, REEL_URL);
  assert.deepEqual(server.recipe_ai.asked, [
    { kind: 'text', about: CAPTION },
    { kind: 'video_file', about: REEL_VIDEO_URL },
  ]);
  assert.equal(server.video_files.closed_count, 1);
  assert.deepEqual(uses(), spent(2));
});

test('a reel without a caption is only watched', async (t) => {
  const { ada, asked, uses } = await startWithPost(t, [RECIPE], { text: '', video: VIDEO });
  await importLink(ada, REEL_URL);
  assert.deepEqual([asked(), uses()], [['video_file'], spent(1)]);
});

test('a video without a recipe says so, and costs the one use', async (t) => {
  const { server, ada, uses } = await startWithPost(t, [NO_RECIPE, NO_RECIPE], { video: VIDEO });
  assert.match(await refusalOf(send(ada, REEL_URL), 422), /^No recipe was found there\./);
  assert.deepEqual(uses(), spent(2));
  assert.deepEqual(server.database.all('SELECT id FROM sources'), []);
});

for (const [name, video, reason] of [
  ['the page does not give', null, 'its video could not be fetched'],
  ['of unknown length', { ...VIDEO, duration_secs: null }, 'its video could not be fetched'],
  ['over five minutes', { ...VIDEO, duration_secs: 300.1 }, 'its video is too long to watch'],
] as const) {
  test(`a video ${name} is not fetched, and the member is told`, async (t) => {
    const { server, ada, uses } = await startWithPost(t, [NO_RECIPE], { video });
    assert.equal(
      await refusalOf(send(ada, REEL_URL), 422),
      `${NONE_THERE}, and ${reason}. You can type the recipe in instead.`,
    );
    assert.deepEqual([server.video_files.opened, uses()], [[], spent(1)]);
  });
}

for (const [error, reason] of [
  [new PageError('it answered 403'), 'its video could not be fetched'],
  [new VideoTooLargeError('it has 9 bytes'), 'its video is too long to watch'],
] as const) {
  test(`a member is told that ${reason}, and only a question that was asked counts`, async (t) => {
    for (const [text, start, uses_after] of [
      [CAPTION, NONE_THERE, spent(1)],
      ['', NO_CAPTION, []],
    ] as const) {
      const { server, ada, uses } = await startWithPost(t, [NO_RECIPE], { text, video: VIDEO });
      server.video_files.open = async () => {
        throw error;
      };
      assert.equal(
        await refusalOf(send(ada, REEL_URL), 422),
        `${start}, and ${reason}. You can type the recipe in instead.`,
      );
      assert.deepEqual(uses(), uses_after);
    }
  });
}
