import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import {
  API_KEY,
  google,
  GOOGLE,
  LIMIT,
  video,
  type Sent,
  type Step,
} from '../testing/google-files.ts';
import { AiSentError } from './recipe-ai.ts';

const NO_SPEND = { model_id: 'gemini-test-model', input_tokens: null, output_tokens: null };

const refuse = () =>
  Response.json({ error: { status: 'RESOURCE_EXHAUSTED', message: API_KEY } }, { status: 429 });
const lose = () => {
  throw new TypeError('fetch failed', {
    cause: Object.assign(new Error(API_KEY), { code: 'ECONNRESET' }),
  });
};
const fileState = (state: string, key?: 'file') => () => {
  const file = { name: 'files/abc', uri: `${GOOGLE}/v1beta/files/abc`, state };
  return Response.json(key ? { file } : file);
};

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
    ['start', 'upload', 'delete', 'delete'],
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
    const lent = video();
    const asking = stand_in.recipe_ai.readVideoFile(lent, LIMIT());
    const error: unknown = await asking.catch((e: unknown) => e);
    assert.ok(lent.is_closed);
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
  await assert.rejects(
    recipe_ai.readVideoFile(video(), LIMIT()),
    /could not be used: .*TimeoutError/,
  );
  assert.equal(steps().at(-1), 'delete');
  assert.ok(!steps().includes('ask'));
});

test('a question that may have been paid for says so, and the video is deleted', async () => {
  const { recipe_ai, steps } = google({ ask: lose });
  await assert.rejects(recipe_ai.readVideoFile(video(), LIMIT()), (error) => {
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
    assert.equal((await recipe_ai.readVideoFile(video(), LIMIT())).kind, 'recipe');
    assert.equal(logged.length, 1);
    const written = inspect(logged[0]);
    assert.match(written, /was not deleted from Gemini/);
    assert.ok(!written.includes(API_KEY));
  });
}

const deletionsOf = (sent: Sent[]) =>
  sent.filter(({ step }) => step === 'delete').map(({ url }) => url.replace(/.*files\//, ''));

test('a copy Google keeps under another name is deleted too', async () => {
  const { recipe_ai, sent, logged } = google({
    upload: () => fileState('ACTIVE', 'file')(),
    delete: ({ url }) => new Response('{}', { status: url.endsWith('/abc') ? 200 : 403 }),
  });
  assert.equal((await recipe_ai.readVideoFile(video(), LIMIT())).kind, 'recipe');
  const asked_name = JSON.parse(sent[0]?.body ?? '').file.name.replace('files/', '');
  assert.deepEqual(deletionsOf(sent).sort(), [asked_name, 'abc'].sort());
  assert.deepEqual(logged, []);
});

for (const status of [403, 404]) {
  const missing = () => new Response('{}', { status });

  test(`a deletion answered ${status} is expected when no upload was completed`, async () => {
    const { recipe_ai, logged } = google({ upload: lose, delete: missing });
    await assert.rejects(recipe_ai.readVideoFile(video(), LIMIT()));
    assert.deepEqual(logged, []);
  });

  test(`a deletion answered ${status} is logged when one was`, async () => {
    for (const upload of [undefined, () => new Response('?')]) {
      const { recipe_ai, logged } = google({ delete: missing, ...(upload && { upload }) });
      await recipe_ai.readVideoFile(video(), LIMIT()).catch(() => {});
      assert.equal(logged.length, 1);
    }
  });
}

test('an upload whose answer breaks off fails, and a missing copy is logged', async () => {
  const brokenOff = () =>
    new Response(
      new ReadableStream({
        start: (controller) => controller.error(new TypeError('terminated')),
      }),
    );
  const missing = () => new Response('{}', { status: 404 });
  const { recipe_ai, logged, steps } = google({ upload: brokenOff, delete: missing });
  await assert.rejects(recipe_ai.readVideoFile(video(), LIMIT()), {
    message: 'Gemini could not be used: its answer about the video broke off (TypeError).',
  });
  assert.deepEqual(steps(), ['start', 'upload', 'delete']);
  assert.equal(logged.length, 1);
  assert.match(inspect(logged[0]), /was not deleted from Gemini.*answered 404/);
});

test('the video is let go of before its copy is deleted', async () => {
  const lent = video();
  const { recipe_ai } = google({
    upload: lose,
    delete: () => {
      assert.ok(lent.is_closed);
      return Response.json({});
    },
  });
  await assert.rejects(recipe_ai.readVideoFile(lent, LIMIT()));
});
