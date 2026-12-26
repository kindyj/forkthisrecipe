import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { httpsVideoFiles } from '../ports/https-video-files.ts';
import type { Page } from '../ports/index.ts';
import type { SendPageRequest } from '../ports/public-request.ts';
import { google } from '../testing/google-files.ts';
import { askAboutPage } from './post-reading.ts';
import { videoSlots } from './video-slots.ts';

const PAGE: Page = {
  url: 'https://www.instagram.com/p/AbC-12_xYz9',
  text: '',
  title: null,
  author_name: null,
  author_url: null,
  video: { url: 'https://scontent.cdninstagram.com/reel.mp4', duration_secs: 60 },
};
const LIMIT_MS = 600;

/** Asks about a post without a caption, with a stand-in for the host of its video. */
function ask(sendRequest: SendPageRequest, stand_in: ReturnType<typeof google>) {
  const video_files = httpsVideoFiles({ sendRequest, resolveHost: async () => ['1.1.1.1'] });
  const options = { recipe_ai: stand_in.recipe_ai, video_files, video_slots: videoSlots() };
  return askAboutPage(options, PAGE, LIMIT_MS);
}

test('opening, uploading, waiting and asking share one limit', async () => {
  const stand_in = google({
    look: ({ url }) =>
      Response.json({ name: url.slice(url.indexOf('files/')), uri: url, state: 'PROCESSING' }),
  });
  const slowHost: SendPageRequest = async () => {
    await wait(LIMIT_MS * 0.75);
    return new Response('video', {
      headers: { 'content-type': 'video/mp4', 'content-length': '5' },
    });
  };
  const asking = ask(slowHost, stand_in).then(
    () => 'answered',
    (error: Error) => error.message,
  );
  // With a limit for each, it would take one and three quarters.
  const outcome = await Promise.race([asking, wait(LIMIT_MS * 1.5, 'too late')]);
  assert.match(outcome, /not ready in time/);
  assert.equal(stand_in.steps().at(-1), 'delete');
});

test('a host that never answers takes no longer than that limit', async () => {
  const waiting = wait(LIMIT_MS * 1.5, 'too late');
  const asking = ask(() => new Promise(() => {}), google()).catch((error: Error) => error.message);
  assert.match(String(await Promise.race([asking, waiting])), /could not be fetched/);
});
