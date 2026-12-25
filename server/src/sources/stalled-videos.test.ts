import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { geminiRecipeAi } from '../ports/gemini-recipe-ai.ts';
import type { Page } from '../ports/index.ts';
import {
  fileAs,
  geminiAnswer,
  stepOf,
  UPLOAD_URL,
  video,
  type Step,
} from '../testing/google-files.ts';
import { outcomeOf, startStallingServer } from '../testing/stalling-server.ts';
import { askAboutPage } from './post-reading.ts';
import { MAX_VIDEOS_AT_ONCE, videoSlots } from './video-slots.ts';

const PAGE: Page = {
  url: 'https://www.instagram.com/p/AbC-12_xYz9',
  text: '',
  title: null,
  author_name: null,
  author_url: null,
  video: { url: 'https://scontent.cdninstagram.com/reel.mp4', duration_secs: 60 },
};

/** Has a post's video watched while Google's answer to one step never ends. */
async function watch(t: TestContext, stalling: Step, status: number) {
  const steps: Step[] = [];
  const answers: Record<Step, () => Response> = {
    start: () => new Response(null, { headers: { 'x-goog-upload-url': UPLOAD_URL } }),
    upload: () => Response.json({ file: fileAs('files/abc', 'PROCESSING') }),
    look: () => Response.json(fileAs('files/abc', 'ACTIVE')),
    ask: geminiAnswer,
    delete: () => Response.json({}),
  };
  const { sendRequest } = await startStallingServer(t, {
    status,
    answer(path, method) {
      const step = stepOf(`https://generativelanguage.googleapis.com${path}`, method);
      steps.push(step);
      return step === stalling ? undefined : answers[step]();
    },
  });
  const logged: unknown[] = [];
  const recipe_ai = geminiRecipeAi({
    api_key: 'k',
    model_id: 'm',
    log_error: (error) => logged.push(error),
    video_wait_ms: 1,
    sendRequest,
  });
  const video_slots = videoSlots();
  const video_files = { open: async () => video() };
  const outcome = await outcomeOf(askAboutPage({ recipe_ai, video_files, video_slots }, PAGE));
  const free = Array.from({ length: MAX_VIDEOS_AT_ONCE }, () => video_slots.take());
  return { outcome, steps, logged, is_place_free: free.every(Boolean) };
}

for (const [name, stalling, status, reason] of [
  ['a refusal of an upload’s start', 'start', 500, /answered 500/],
  ['the answer to an upload', 'upload', 200, /\(TimeoutError\)/],
  ['a refusal of an upload', 'upload', 500, /answered 500/],
  ['the state of the file', 'look', 200, /\(TimeoutError\)/],
  ['a refusal to give the state of the file', 'look', 500, /answered 500/],
  ['the answer to the question', 'ask', 200, /\(TimeoutError\)/],
  ['a refusal of the question', 'ask', 500, /answered 500/],
] as [string, Step, number, RegExp][]) {
  test(`${name} that never ends is given up at the limit`, async (t) => {
    const { outcome, steps, is_place_free } = await watch(t, stalling, status);
    assert.match(outcome, reason);
    assert.ok(is_place_free);
    assert.equal(steps.includes('delete'), stalling !== 'start');
  });
}

test('a refusal to delete the copy that never ends is given up and logged', async (t) => {
  const { outcome, logged, is_place_free } = await watch(t, 'delete', 500);
  assert.equal(outcome, 'done');
  assert.ok(is_place_free);
  assert.match(String(logged[0]), /answered 500/);
});
