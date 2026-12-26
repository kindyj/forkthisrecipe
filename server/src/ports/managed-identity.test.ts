import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { managedIdentity } from './managed-identity.ts';
import type { SendRequest } from './send-request.ts';

const IDENTITY_HEADER = 'not-an-identity-header';
const TOKEN = 'not.a.token';
const RESOURCE = 'https://storage.example.test/';

function identityAnswering(answer: SendRequest) {
  return managedIdentity({
    identity_endpoint: 'http://127.0.0.1:4141/msi/token',
    identity_header: IDENTITY_HEADER,
    sendRequest: answer,
  });
}

test("asks the host's own endpoint for a token as App Service documents it", async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const identity = identityAnswering(async (url, init) => {
    requests.push({ url, init });
    return Response.json({ access_token: TOKEN, expires_on: '1586984735', token_type: 'Bearer' });
  });

  assert.equal(await identity.accessToken(RESOURCE), TOKEN);

  const [{ url, init } = assert.fail()] = requests;
  assert.equal(
    url,
    'http://127.0.0.1:4141/msi/token?resource=https%3A%2F%2Fstorage.example.test%2F&api-version=2019-08-01',
  );
  assert.deepEqual(init.headers, { 'x-identity-header': IDENTITY_HEADER });
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
});

const FAILURES: { name: string; answer: SendRequest; message: string }[] = [
  {
    name: 'a refusal',
    answer: async () => new Response(IDENTITY_HEADER, { status: 400 }),
    message: 'No access token: the managed identity endpoint answered 400.',
  },
  {
    name: 'an answer without a token',
    answer: async () => Response.json({ note: TOKEN }),
    message: 'No access token: the managed identity endpoint sent none.',
  },
  {
    name: 'an answer that breaks off',
    answer: async () => {
      const broken = Object.assign(new Error(TOKEN), { status: 500 });
      return new Response(new ReadableStream({ pull: (body) => body.error(broken) }));
    },
    message: 'No access token: the answer of the managed identity endpoint broke off (Error).',
  },
  {
    name: 'a network error',
    answer: async () => {
      throw new TypeError(`fetch failed ${IDENTITY_HEADER}`);
    },
    message: 'No access token: the managed identity endpoint could not be reached (TypeError).',
  },
];

for (const { name, answer, message } of FAILURES) {
  test(`${name} is thrown without a secret or a status`, async () => {
    await assert.rejects(identityAnswering(answer).accessToken(RESOURCE), (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, message);
      assert.ok(!('status' in error));
      const shown = inspect(error, { depth: null, showHidden: true });
      assert.ok(!shown.includes(IDENTITY_HEADER) && !shown.includes(TOKEN));
      return true;
    });
  });
}

test('says so when the host gives the server no identity', async () => {
  const identity = managedIdentity({ identity_endpoint: undefined, identity_header: undefined });
  await assert.rejects(identity.accessToken(RESOURCE), /the server has no managed identity/);
});
