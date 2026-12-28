import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_CHUNKS } from './bounded-body.ts';
import { movableClock } from './fixed-clock.ts';
import { geminiRecipeAi } from './gemini-recipe-ai.ts';
import { krogerHttp } from './kroger-http.ts';
import { KrogerRefusedError } from './kroger.ts';
import { managedIdentity } from './managed-identity.ts';
import { AiSentError } from './recipe-ai.ts';
import { resendMail } from './resend-mail.ts';
import type { SendRequest } from './send-request.ts';
import { youtubeVideoFacts } from './youtube-video-facts.ts';

/** An answer of spaces, which JSON allows, in more pieces than are read. */
function manyChunks(status: number): Response {
  let chunks_left = 2 * MAX_CHUNKS;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (chunks_left === 0) return controller.close();
      chunks_left -= 1;
      controller.enqueue(Uint8Array.of(32));
    },
  });
  return new Response(body, { status });
}

const gemini = (sendRequest: SendRequest) =>
  geminiRecipeAi({ api_key: 'k', model_id: 'm', sendRequest });
const findStores = (sendRequest: SendRequest) =>
  krogerHttp({
    ...{ client_id: 'c', client_secret: 's', sendRequest },
    clock: movableClock('2026-01-02T03:04:05.000Z'),
  }).findStores('45202', AbortSignal.timeout(5000));
const sendMail = (sendRequest: SendRequest) =>
  resendMail({ api_key: 'k', from: 'a@example.com', sendRequest }).send({
    ...{ to: 'b@example.com', subject: 'Hi', text: 'Hi' },
  });
const askForIdentity = (sendRequest: SendRequest) =>
  managedIdentity({
    ...{ identity_endpoint: 'http://127.0.0.1/token', identity_header: 'h', sendRequest },
  }).accessToken('https://storage.azure.com/');

for (const [name, ask, status, isExpected] of [
  [
    // The question was asked, so it is counted.
    'the AI',
    (send) => gemini(send).readText('Hi'),
    200,
    (error) =>
      error instanceof AiSentError && /broke off \(TooManyChunksError\)/.test(error.message),
  ],
  [
    'the AI',
    (send) => gemini(send).readText('Hi'),
    500,
    (error) => !(error instanceof AiSentError) && /answered 500 \(no reason/.test(error.message),
  ],
  [
    'YouTube',
    (send) => youtubeVideoFacts({ sendRequest: send }).readFacts('https://youtu.be/a'),
    200,
    (error) => /could not be read/.test(error.message),
  ],
  [
    // It is not known what Kroger did, so this is no refusal.
    'Kroger',
    findStores,
    200,
    (error) =>
      !(error instanceof KrogerRefusedError) && /\(TooManyChunksError\)/.test(error.message),
  ],
  [
    'Kroger',
    findStores,
    400,
    (error) => error instanceof KrogerRefusedError && /answered 400 \(no/.test(error.message),
  ],
  ['Resend', sendMail, 500, (error) => /answered 500 \(no reason given/.test(error.message)],
  [
    'the host about its identity',
    askForIdentity,
    200,
    (error) => /^No access token: .*broke off \(TooManyChunksError\)/.test(error.message),
  ],
] as [string, (send: SendRequest) => Promise<unknown>, number, (error: Error) => boolean][]) {
  test(`an answer ${status} from ${name} in too many pieces is a failure`, async () => {
    const error = await ask(async () => manyChunks(status)).then(
      () => assert.fail('it was read'),
      (reason: Error) => reason,
    );
    assert.ok(isExpected(error), error.message);
  });
}
