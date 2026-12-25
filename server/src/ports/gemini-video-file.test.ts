import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { PANCAKES } from '../testing/recipe-ports.ts';
import { geminiRecipeAi } from './gemini-recipe-ai.ts';
import { AiSentError } from './recipe-ai.ts';
import type { VideoFile } from './video-files.ts';

const API_KEY = 'not-a-gemini-key-at-all';
const GOOGLE = 'https://generativelanguage.googleapis.com';
const UPLOAD_URL = `${GOOGLE}/upload/v1beta/files?upload_id=not-an-upload&upload_protocol=resumable`;
const NO_SPEND = { model_id: 'gemini-test-model', input_tokens: null, output_tokens: null };

type Step = 'start' | 'upload' | 'look' | 'ask' | 'delete';
interface Sent {
  step: Step;
  url: string;
  headers: Headers;
  body: string;
}

function stepOf(url: string, method = 'GET'): Step {
  if (url === `${GOOGLE}/upload/v1beta/files`) return 'start';
  if (url === UPLOAD_URL) return 'upload';
  if (url.endsWith(':generateContent')) return 'ask';
  return method === 'DELETE' ? 'delete' : 'look';
}

/** Google's file store and model, with the answers of some steps replaced. */
function google(answers: Partial<Record<Step, (sent: Sent) => Response | Promise<Response>>> = {}) {
  const sent: Sent[] = [];
  const logged: unknown[] = [];
  let name = '';
  const fileAs = (state: string) => ({ name, uri: `${GOOGLE}/v1beta/${name}`, state });
  const usual: Record<Step, (sent: Sent) => Response> = {
    start: ({ body }) => {
      name = JSON.parse(body).file.name;
      return new Response(null, { headers: { 'x-goog-upload-url': UPLOAD_URL } });
    },
    upload: () => Response.json({ file: fileAs('PROCESSING') }),
    look: () => Response.json(fileAs('ACTIVE')),
    ask: () =>
      Response.json({
        candidates: [
          { content: { parts: [{ text: JSON.stringify({ is_recipe: true, ...PANCAKES }) }] } },
        ],
        usageMetadata: { promptTokenCount: 9000, candidatesTokenCount: 70 },
      }),
    delete: () => Response.json({}),
  };
  const recipe_ai = geminiRecipeAi({
    api_key: API_KEY,
    model_id: 'gemini-test-model',
    log_error: (error) => logged.push(error),
    video_wait_ms: 1,
    video_timeout_ms: 500,
    sendRequest: async (url, init) => {
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      const headers = new Headers(init.headers);
      const step = stepOf(url, init.method);
      const body = init.body ? await new Response(init.body).text() : '';
      const request = { step, url, headers, body };
      sent.push(request);
      const usually = usual[step](request);
      return answers[step]?.(request) ?? usually;
    },
  });
  return { recipe_ai, sent, logged, steps: () => sent.map(({ step }) => step) };
}

const video = (): VideoFile => ({
  mime_type: 'video/mp4',
  size_bytes: 5,
  content: new Blob(['video']).stream(),
});

test('a video file is uploaded, waited for, watched and deleted', async () => {
  let looks = 0;
  const { recipe_ai, sent, steps, logged } = google({
    look: ({ url }) => {
      looks += 1;
      const name = url.slice(url.indexOf('files/'));
      return Response.json({ name, uri: url, state: looks < 3 ? 'PROCESSING' : 'ACTIVE' });
    },
  });

  assert.deepEqual(await recipe_ai.readVideoFile(video()), {
    kind: 'recipe',
    content: PANCAKES,
    spend: { model_id: 'gemini-test-model', input_tokens: 9000, output_tokens: 70 },
  });

  assert.deepEqual(steps(), ['start', 'upload', 'look', 'look', 'look', 'ask', 'delete']);
  const [start, upload, look, , , ask, deletion] = sent;
  const { name } = JSON.parse(start?.body ?? '').file;
  assert.match(name, /^files\/[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/);
  const asked = (request: Sent | undefined, ...names: string[]) =>
    names.map((header) => request?.headers.get(header));
  assert.deepEqual(
    asked(
      start,
      'x-goog-upload-protocol',
      'x-goog-upload-command',
      'x-goog-upload-header-content-length',
      'x-goog-upload-header-content-type',
    ),
    ['resumable', 'start', '5', 'video/mp4'],
  );
  assert.deepEqual(
    asked(upload, 'x-goog-upload-command', 'x-goog-upload-offset', 'content-length'),
    ['upload, finalize', '0', '5'],
  );
  assert.equal(upload?.body, 'video');
  assert.equal(look?.url, `${GOOGLE}/v1beta/${name}`);
  assert.equal(deletion?.url, `${GOOGLE}/v1beta/${name}`);
  for (const { step, url, headers } of sent) {
    assert.ok(!url.includes(API_KEY));
    // The upload's address is its own permission.
    assert.equal(headers.get('x-goog-api-key'), step === 'upload' ? null : API_KEY);
  }
  const { contents, generationConfig } = JSON.parse(ask?.body ?? '');
  assert.deepEqual(contents[0].parts[0], {
    file_data: { mime_type: 'video/mp4', file_uri: `${GOOGLE}/v1beta/${name}` },
  });
  assert.match(contents[0].parts[1].text, /Watch this video/);
  assert.equal(generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW');
  assert.deepEqual(logged, []);
});

test('a video ready at once is not waited for', async () => {
  const { recipe_ai, steps } = google({
    upload: () =>
      Response.json({
        file: { name: 'files/abc', uri: `${GOOGLE}/v1beta/files/abc`, state: 'ACTIVE' },
      }),
  });
  await recipe_ai.readVideoFile(video());
  assert.deepEqual(steps(), ['start', 'upload', 'ask', 'delete']);
});

const refuse = () =>
  Response.json({ error: { status: 'RESOURCE_EXHAUSTED', message: API_KEY } }, { status: 429 });
const lose = () => {
  throw new TypeError('fetch failed', {
    cause: Object.assign(new Error(API_KEY), { code: 'ECONNRESET' }),
  });
};
const fileState = (state: string) => () =>
  Response.json({ name: 'files/abc', uri: `${GOOGLE}/v1beta/files/abc`, state });

for (const [name, answers, steps] of [
  ['the upload is refused at the start', { start: refuse }, ['start']],
  ['no address to upload to comes', { start: () => new Response() }, ['start']],
  [
    'the address to upload to is not Google’s',
    {
      start: () =>
        new Response(null, { headers: { 'x-goog-upload-url': 'https://bad.example.com/' } }),
    },
    ['start'],
  ],
  ['the upload is refused', { upload: refuse }, ['start', 'upload', 'delete']],
  ['the upload breaks off', { upload: lose }, ['start', 'upload', 'delete']],
  [
    'the upload’s answer is no use',
    { upload: () => new Response('?') },
    ['start', 'upload', 'delete'],
  ],
  [
    'the file’s address is not Google’s',
    {
      upload: () =>
        Response.json({
          file: { name: 'files/abc', uri: 'https://bad.example.com/', state: 'ACTIVE' },
        }),
    },
    ['start', 'upload', 'delete'],
  ],
  [
    'the video cannot be processed',
    { look: fileState('FAILED') },
    ['start', 'upload', 'look', 'delete'],
  ],
  ['looking at the file fails', { look: refuse }, ['start', 'upload', 'look', 'delete']],
  ['the question is refused', { ask: refuse }, ['start', 'upload', 'look', 'ask', 'delete']],
] as [string, Parameters<typeof google>[0], Step[]][]) {
  test(`when ${name} nothing was paid for, and no copy stays`, async () => {
    const stand_in = google(answers);
    const error: unknown = await stand_in.recipe_ai.readVideoFile(video()).catch((e: unknown) => e);
    assert.ok(error instanceof Error && !(error instanceof AiSentError));
    assert.ok(!('status' in error));
    assert.match(error.message, /^Gemini could not be used: /);
    const written = inspect([error, stand_in.logged]);
    assert.ok(!written.includes(API_KEY) && !written.includes('upload_id'), written);
    assert.deepEqual(stand_in.steps(), steps);
  });
}

test('a video that is never ready is given up, and deleted', async () => {
  const { recipe_ai, steps } = google({ look: fileState('PROCESSING') });
  await assert.rejects(recipe_ai.readVideoFile(video()), /could not be used: .*TimeoutError/);
  assert.equal(steps().at(-1), 'delete');
  assert.ok(!steps().includes('ask'));
});

test('a question that may have been paid for says so, and the video is deleted', async () => {
  const { recipe_ai, steps } = google({ ask: lose });
  await assert.rejects(recipe_ai.readVideoFile(video()), (error) => {
    assert.ok(error instanceof AiSentError);
    assert.deepEqual(error.spend, NO_SPEND);
    return true;
  });
  assert.equal(steps().at(-1), 'delete');
});

for (const [name, failure] of [
  ['refused', refuse],
  ['lost', lose],
] as const) {
  test(`a deletion that is ${name} is logged, and the recipe is kept`, async () => {
    const { recipe_ai, logged } = google({ delete: failure });
    assert.equal((await recipe_ai.readVideoFile(video())).kind, 'recipe');
    assert.equal(logged.length, 1);
    const written = inspect(logged[0]);
    assert.match(written, /was not deleted from Gemini/);
    assert.ok(!written.includes(API_KEY));
  });
}

test('a file that is gone already is no failure to delete', async () => {
  const { recipe_ai, logged } = google({ delete: () => new Response('{}', { status: 404 }) });
  await recipe_ai.readVideoFile(video());
  assert.deepEqual(logged, []);
});
