import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { azureBackupStore } from './azure-backup-store.ts';
import { movableClock } from './fixed-clock.ts';
import type { SendRequest } from './send-request.ts';

const CONTAINER_URL = 'https://account.blob.core.windows.net/backups';
const TOKEN = 'not.a.token';
const NAME = 'forkthisrecipe-2026-01-02T03-04-05-000Z.db';

const refuse = (status: number, code?: string) =>
  new Response(null, { status, headers: code ? { 'x-ms-error-code': code } : {} });
const noSuchBlob: SendRequest = async () => refuse(404, 'BlobNotFound');

/** A store whose check and upload get these answers from the network. */
function storeAnswering({
  check = noSuchBlob,
  upload,
}: {
  check?: SendRequest;
  upload: SendRequest;
}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const resources: string[] = [];
  const clock = movableClock('2026-01-02T03:04:05.000Z');
  const store = azureBackupStore({
    container_url: CONTAINER_URL,
    clock,
    identity: {
      async accessToken(resource) {
        resources.push(resource);
        return TOKEN;
      },
    },
    sendRequest: (url, init) => {
      requests.push({ url, init });
      return init.method === 'HEAD' ? check(url, init) : upload(url, init);
    },
  });
  return { store, clock, requests, resources };
}

const snapshotOf = (text: string) => ({
  size_bytes: text.length,
  read: () => new Blob([text]).stream(),
});

const accept: SendRequest = async () => new Response(null, { status: 201 });

test('checks that the server may use the container, then sends the snapshot as Azure expects', async () => {
  const { store, clock, requests, resources } = storeAnswering({ upload: accept });
  const snapshot = snapshotOf('a database');

  const backup = await store.open(NAME);
  assert.deepEqual(
    requests.map(({ init }) => init.method),
    ['HEAD'],
  );
  clock.advance(60_000);
  await backup.save(snapshot);

  assert.deepEqual(resources, ['https://storage.azure.com/']);
  const [check = assert.fail(), upload = assert.fail()] = requests;
  for (const { url, init } of [check, upload]) {
    assert.equal(url, `${CONTAINER_URL}/${NAME}`);
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
  }
  assert.deepEqual(check.init.headers, {
    authorization: `Bearer ${TOKEN}`,
    'x-ms-date': 'Fri, 02 Jan 2026 03:04:05 GMT',
    'x-ms-version': '2026-04-06',
  });
  assert.equal(upload.init.method, 'PUT');
  assert.equal(await new Response(upload.init.body).text(), 'a database');
  assert.equal(upload.init.duplex, 'half');
  assert.deepEqual(upload.init.headers, {
    authorization: `Bearer ${TOKEN}`,
    'content-length': '10',
    'content-type': 'application/vnd.sqlite3',
    'if-none-match': '*',
    'x-ms-blob-type': 'BlockBlob',
    'x-ms-date': 'Fri, 02 Jan 2026 03:05:05 GMT',
    'x-ms-version': '2026-04-06',
  });
});

const FAILURES: { name: string; answer: SendRequest; reason: string }[] = [
  {
    name: 'a refusal',
    answer: async () => refuse(403, 'AuthorizationPermissionMismatch'),
    reason: 'answered 403 (AuthorizationPermissionMismatch)',
  },
  {
    name: 'a container that is not there',
    answer: async () => refuse(404, 'ContainerNotFound'),
    reason: 'answered 404 (ContainerNotFound)',
  },
  {
    name: 'a refusal from something in between',
    answer: async () => refuse(502, `<${TOKEN}>`),
    reason: 'answered 502 (no reason given)',
  },
  {
    name: 'a success that means something else',
    answer: async () => new Response(null, { status: 200 }),
    reason: 'answered 200 (no reason given)',
  },
  {
    name: 'a network error',
    answer: async () => {
      const cause = Object.assign(new Error(TOKEN), { code: 'ECONNRESET' });
      throw new TypeError(`fetch failed ${TOKEN}`, { cause });
    },
    reason: 'could not be reached (ECONNRESET)',
  },
];

/** Neither the token nor a `status`, which the app would take for the visitor's own mistake. */
const saysOnly = (message: string) => (error: unknown) => {
  assert.ok(error instanceof Error);
  assert.equal(error.message, message);
  assert.ok(!('status' in error));
  assert.ok(!inspect(error, { depth: null, showHidden: true }).includes(TOKEN));
  return true;
};

for (const { name, answer, reason } of FAILURES) {
  const message = `The backup was not saved: Azure Storage ${reason}.`;

  test(`${name} at the check is thrown before anything is sent`, async () => {
    const { store, requests } = storeAnswering({ check: answer, upload: accept });
    await assert.rejects(store.open(NAME), saysOnly(message));
    assert.equal(requests.length, 1);
  });

  test(`${name} at the upload is thrown`, async () => {
    const backup = await storeAnswering({ upload: answer }).store.open(NAME);
    await assert.rejects(backup.save(snapshotOf('x')), saysOnly(message));
  });
}
