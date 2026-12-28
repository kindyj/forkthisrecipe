import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cutLimits, outcomeOf, startStallingServer } from '../testing/stalling-server.ts';
import { geminiRecipeAi } from './gemini-recipe-ai.ts';
import { httpsPageReader } from './https-page-reader.ts';
import { httpsVideoFiles } from './https-video-files.ts';
import { managedIdentity } from './managed-identity.ts';
import { resendMail } from './resend-mail.ts';
import type { SendRequest } from './send-request.ts';
import { youtubeVideoFacts } from './youtube-video-facts.ts';

const gemini = (sendRequest: SendRequest) =>
  geminiRecipeAi({ api_key: 'k', model_id: 'm', sendRequest });
const resolveHost = async () => ['1.1.1.1'];

for (const [name, ask, status, outcome] of [
  ['the AI about a text', (send) => gemini(send).readText('Hi'), 200, /\(TimeoutError\)/],
  ['the AI about pictures', (send) => gemini(send).readPictures(['/9j/']), 200, /\(TimeoutError\)/],
  ['the AI about a text', (send) => gemini(send).readText('Hi'), 500, /answered 500/],
  ['the AI about a video', (send) => gemini(send).readVideo('https://youtu.be/a'), 200, /Timeout/],
  [
    'YouTube about a video',
    (send) => youtubeVideoFacts({ sendRequest: send }).readFacts('https://youtu.be/a'),
    200,
    /could not be read/,
  ],
  [
    'the host about its identity',
    (send) =>
      managedIdentity({
        identity_endpoint: 'http://127.0.0.1/token',
        identity_header: 'h',
        sendRequest: send,
      }).accessToken('https://storage.azure.com/'),
    200,
    /^No access token: .*\(TimeoutError\)/,
  ],
] as [string, (send: SendRequest) => Promise<unknown>, number, RegExp][]) {
  test(`an answer ${status} from ${name} that never ends is given up at the limit`, async (t) => {
    const { sendRequest } = await startStallingServer(t, { status });
    assert.match(await outcomeOf(ask(sendRequest)), outcome);
  });
}

test('the AI has 60 seconds for pictures', async (t) => {
  const startLimit = t.mock.method(AbortSignal, 'timeout');
  const asking = gemini(async () => new Response(null, { status: 500 })).readPictures(['/9j/']);
  await assert.rejects(asking);
  assert.deepEqual(
    startLimit.mock.calls.map((call) => call.arguments),
    [[60_000]],
  );
});

test('a refusal of a mail that never ends is given up at the limit', async (t) => {
  cutLimits(t);
  // Its body knows nothing of the request's signal, so only the reader of it can end the wait.
  const refusal = new Response(new ReadableStream(), { status: 500 });
  const mail = resendMail({
    api_key: 'k',
    from: 'a@example.com',
    sendRequest: async () => refusal,
  });
  const sending = mail.send({ to: 'b@example.com', subject: 'Hi', text: 'Hi' });
  assert.match(await outcomeOf(sending), /answered 500/);
});

test('a page that never ends is given up at the limit', async (t) => {
  const { sendPageRequest } = await startStallingServer(t);
  const reader = httpsPageReader({ resolveHost, sendRequest: sendPageRequest });
  const outcome = await outcomeOf(reader.readPage('https://blog.example.com/'));
  assert.equal(outcome, 'it could not be reached (TimeoutError)');
});

test('a video that never ends is given up at the limit', async (t) => {
  const headers = { 'content-type': 'video/mp4', 'content-length': '10' };
  const { sendPageRequest } = await startStallingServer(t, { headers });
  const files = httpsVideoFiles({ resolveHost, sendRequest: sendPageRequest });
  const url = 'https://scontent.cdninstagram.com/reel.mp4';
  const { content } = await files.open(url, AbortSignal.timeout(5000));
  assert.doesNotMatch(await outcomeOf(new Response(content).text()), /^(done|still waiting)$/);
});
