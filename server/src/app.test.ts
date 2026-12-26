import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { GOOGLE_RETURN_PATH, KROGER_RETURN_PATH } from '@forkthisrecipe/shared';

import { openSqliteDatabase } from './ports/sqlite-database.ts';
import { startTestServer } from './testing/test-server.ts';

const PAGE = readFileSync(new URL('./testing/web-export/index.html', import.meta.url), 'utf8');

test('serves the web export, with its page for every screen but the landing page', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);

  assert.equal(await (await server.request('/file.txt')).text(), 'a file\n');
  const public_page = '/r/00000000-0000-4000-8000-000000000001';
  for (const path of ['/some/screen', public_page]) {
    const response = await server.request(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
    assert.equal(await response.text(), PAGE);
  }
});

for (const [site, path] of [
  ['Google', GOOGLE_RETURN_PATH],
  ['Kroger', KROGER_RETURN_PATH],
] as const) {
  test(`no request made by the page ${site} sends the browser back to names its address`, async (t) => {
    const server = await startTestServer();
    t.after(server.stop);

    for (const query of ['', '?code=a-code&state=a-state', '?error=access_denied']) {
      const response = await server.request(`${path}${query}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(await response.text(), PAGE);
    }
  });
}

test('answers an unknown API path with JSON, not the page', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);

  const response = await server.request('/api/nothing-here');

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Not found.' });
});

test("answers a malformed path as the caller's mistake, and logs nothing", async (t) => {
  const server = await startTestServer();
  t.after(server.stop);

  const response = await server.request('/%E0%A4%A');

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Something went wrong. Try again.' });
  assert.deepEqual(server.logged_errors, []);
});

const API_ANSWERS: { name: string; path: string; init?: RequestInit; status: number }[] = [
  { name: 'the health check', path: '/api/health', status: 200 },
  { name: 'an unknown path', path: '/api/nothing-here', status: 404 },
  { name: 'a malformed path', path: '/api/household/members/%E0%A4%A', status: 400 },
  { name: 'a signed-out request', path: '/api/household', status: 401 },
  {
    name: 'a body that does not parse',
    path: '/api/sign-in',
    init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' },
    status: 400,
  },
];

for (const { name, path, init, status } of API_ANSWERS) {
  test(`says no-store on the answer to ${name}`, async (t) => {
    const server = await startTestServer();
    t.after(server.stop);

    const response = await server.request(path, init);

    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
}

test('says no-store when a route throws', async (t) => {
  const closed_database = openSqliteDatabase(':memory:');
  closed_database.close();
  const server = await startTestServer({ database: closed_database });
  t.after(server.stop);

  const response = await server.request('/api/health');

  assert.equal(response.status, 500);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('says of each part of the website how long it may be kept', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);

  for (const [path, rule] of [
    ['/', 'no-cache'],
    ['/some/screen', 'no-cache'],
    ['/robots.txt', 'no-cache'],
    ['/sitemap.xml', 'no-cache'],
    ['/manifest.webmanifest', 'no-cache'],
    ['/app-shell-worker.js', 'no-store'],
    ['/file.txt', 'public, max-age=0'],
  ] as const) {
    const response = await server.request(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('cache-control'), rule, path);
  }
});

for (const [public_url, strict_transport] of [
  ['https://site.example.test', 'max-age=31536000'],
  ['http://127.0.0.1:3000', null],
] as const) {
  test(`every answer has the security headers of ${public_url}`, async (t) => {
    const server = await startTestServer({}, { public_url });
    t.after(server.stop);

    for (const [path, status, referrer_policy = 'strict-origin-when-cross-origin'] of [
      ['/', 200],
      ['/file.txt', 200],
      ['/robots.txt', 200],
      ['/sitemap.xml', 200],
      ['/missing.js', 404],
      ['/%E0%A4%A', 400],
      [GOOGLE_RETURN_PATH, 200, 'no-referrer'],
      [KROGER_RETURN_PATH, 200, 'no-referrer'],
      ['/api/health', 200],
      ['/api/household', 401],
      ['/api/nothing-here', 404],
    ] as const) {
      const { status: answered, headers } = await server.request(path);
      assert.equal(answered, status, path);
      assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
      assert.equal(headers.get('x-frame-options'), 'DENY', path);
      assert.equal(headers.get('referrer-policy'), referrer_policy, path);
      assert.equal(headers.get('strict-transport-security'), strict_transport, path);
    }
  });
}
