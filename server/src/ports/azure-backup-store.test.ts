import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { azureBackupStore } from './azure-backup-store.ts';
import type { SendRequest } from './send-request.ts';

const CONTAINER_URL = 'https://account.blob.core.windows.net/backups';
const TOKEN = 'not.a.token';
const NAME = 'forkthisrecipe-2026-01-02T03-04-05-000Z.db';

function storeAnswering(answer: SendRequest) {
  const resources: string[] = [];
  const store = azureBackupStore({
    container_url: CONTAINER_URL,
    identity: {
      async accessToken(resource) {
        resources.push(resource);
        return TOKEN;
      },
    },
    sendRequest: answer,
  });
  return { store, resources };
}

test("puts a snapshot in the container as Azure's Put Blob expects it", async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const { store, resources } = storeAnswering(async (url, init) => {
    requests.push({ url, init });
    return new Response(null, { status: 201 });
  });
  const snapshot = new Blob(['a database']);

  await store.save(NAME, snapshot);

  assert.deepEqual(resources, ['https://storage.azure.com/']);
  const [{ url, init } = assert.fail()] = requests;
  assert.equal(url, `${CONTAINER_URL}/${NAME}`);
  assert.equal(init.method, 'PUT');
  assert.equal(init.body, snapshot);
  assert.deepEqual(init.headers, {
    authorization: `Bearer ${TOKEN}`,
    'content-type': 'application/vnd.sqlite3',
    'if-none-match': '*',
    'x-ms-blob-type': 'BlockBlob',
    'x-ms-version': '2026-04-06',
  });
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
});

const FAILURES: { name: string; answer: SendRequest; message: string }[] = [
  {
    name: 'a refusal',
    answer: async () =>
      new Response(`<Error>${TOKEN}</Error>`, {
        status: 403,
        headers: { 'x-ms-error-code': 'AuthorizationPermissionMismatch' },
      }),
    message:
      'The backup was not saved: Azure Storage answered 403 (AuthorizationPermissionMismatch).',
  },
  {
    name: 'a refusal from something in between',
    answer: async () =>
      new Response(null, { status: 502, headers: { 'x-ms-error-code': `<${TOKEN}>` } }),
    message: 'The backup was not saved: Azure Storage answered 502 (no reason given).',
  },
  {
    name: 'a success that is not Created',
    answer: async () => new Response(TOKEN, { status: 200 }),
    message: 'The backup was not saved: Azure Storage answered 200 (no reason given).',
  },
  {
    name: 'a network error',
    answer: async () => {
      const cause = Object.assign(new Error(TOKEN), { code: 'ECONNRESET' });
      throw new TypeError(`fetch failed ${TOKEN}`, { cause });
    },
    message: 'The backup was not saved: Azure Storage could not be reached (ECONNRESET).',
  },
];

for (const { name, answer, message } of FAILURES) {
  test(`${name} is thrown without the token or a status`, async () => {
    await assert.rejects(storeAnswering(answer).store.save(NAME, new Blob(['x'])), (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, message);
      assert.ok(!('status' in error));
      assert.ok(!inspect(error, { depth: null, showHidden: true }).includes(TOKEN));
      return true;
    });
  });
}
