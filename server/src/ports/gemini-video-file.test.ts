import assert from 'node:assert/strict';
import { test } from 'node:test';

import { API_KEY, google, GOOGLE, LIMIT, video, type Sent } from '../testing/google-files.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';

test('a video file is uploaded, waited for, watched and deleted', async () => {
  let looks = 0;
  const { recipe_ai, sent, steps, logged } = google({
    look: ({ url }) => {
      looks += 1;
      const name = url.slice(url.indexOf('files/'));
      return Response.json({ name, uri: url, state: looks < 3 ? 'PROCESSING' : 'ACTIVE' });
    },
  });

  assert.deepEqual(await recipe_ai.readVideoFile(video(), LIMIT()), {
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
  await recipe_ai.readVideoFile(video(), LIMIT());
  assert.deepEqual(steps(), ['start', 'upload', 'ask', 'delete', 'delete']);
});
