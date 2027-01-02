import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { GOOGLE_RETURN_PATH, KROGER_RETURN_PATH } from '@forkthisrecipe/shared';

import { openSqliteDatabases } from './ports/sqlite-database.ts';
import { startWithKroger } from './testing/kroger-trips.ts';
import { startTestServer } from './testing/test-server.ts';

const HTTPS_SITE = 'https://site.example.test';
const WEB_EXPORT = join(import.meta.dirname, 'testing', 'web-export');

const hashOf = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** What the policy says of one kind of source, in any order. */
function readPolicy(headers: Headers): Record<string, string[]> {
  const policy = headers.get('content-security-policy') ?? '';
  return Object.fromEntries(
    policy.split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources];
    }),
  );
}

/** Every header an answer must have exactly once. A second one would be joined with a comma. */
function assertHeaders(headers: Headers, strict_transport: string | null, what: string) {
  const { ['style-src']: style_sources = [], ...policy } = readPolicy(headers);
  assert.deepEqual(
    policy,
    {
      'default-src': ["'self'"],
      'img-src': ["'self'", 'data:', 'https://www.kroger.com'],
      'frame-src': ['https://www.youtube-nocookie.com'],
      'object-src': ["'none'"],
      'base-uri': ["'none'"],
      'frame-ancestors': ["'none'"],
    },
    what,
  );
  assert.ok(style_sources.length > 0, what);
  for (const hash of style_sources) assert.match(hash, /^'sha256-[\w+/]{43}='$/, what);
  assert.equal(headers.get('x-content-type-options'), 'nosniff', what);
  assert.equal(headers.get('x-frame-options'), 'DENY', what);
  assert.equal(headers.get('referrer-policy'), 'no-referrer', what);
  assert.equal(headers.get('strict-transport-security'), strict_transport, what);
}

const json = { 'content-type': 'application/json' };
const ANSWERS: { what: string; path: string; status: number; init?: RequestInit }[] = [
  { what: 'the landing page', path: '/', status: 200 },
  { what: 'the page of a screen', path: '/some/screen', status: 200 },
  { what: 'the page Google leads back to', path: GOOGLE_RETURN_PATH, status: 200 },
  { what: 'the page Kroger leads back to', path: KROGER_RETURN_PATH, status: 200 },
  { what: 'a file', path: '/file.txt', status: 200 },
  { what: 'a folder', path: '/a-folder', status: 200 },
  { what: 'the service worker', path: '/app-shell-worker.js', status: 200 },
  { what: 'the sitemap', path: '/sitemap.xml', status: 200 },
  { what: 'robots.txt', path: '/robots.txt', status: 200 },
  { what: 'a missing file', path: '/missing.js', status: 404 },
  { what: 'a malformed path', path: '/%E0%A4%A', status: 400 },
  { what: 'an API route', path: '/api/health', status: 200 },
  { what: 'a missing API route', path: '/api/nothing-here', status: 404 },
  { what: 'a signed-out request', path: '/api/household', status: 401 },
  {
    what: 'a body that does not parse',
    path: '/api/sign-in',
    status: 400,
    init: { method: 'POST', headers: json, body: '{' },
  },
  {
    what: 'a body that is too long',
    path: '/api/sign-in',
    status: 413,
    init: { method: 'POST', headers: json, body: JSON.stringify('a'.repeat(200_000)) },
  },
  { what: 'a form sent to a page', path: '/', status: 404, init: { method: 'POST' } },
  { what: 'a change to a screen', path: '/some/screen', status: 404, init: { method: 'PUT' } },
  { what: 'a file to delete', path: '/file.txt', status: 404, init: { method: 'DELETE' } },
  {
    what: 'a question about methods',
    path: '/api/health',
    status: 200,
    init: { method: 'OPTIONS' },
  },
];

for (const [public_url, strict_transport] of [
  [HTTPS_SITE, 'max-age=63072000; includeSubDomains'],
  ['http://127.0.0.1:3000', null],
] as const) {
  test(`every answer of ${public_url} has the standard headers`, async (t) => {
    const server = await startTestServer({}, { public_url });
    t.after(server.stop);
    for (const { what, path, status, init } of ANSWERS) {
      const response = await server.request(path, init);
      assert.equal(response.status, status, what);
      assertHeaders(response.headers, strict_transport, what);
    }
  });
}

test('a page or file the browser still holds is confirmed with the headers of today', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  for (const path of ['/', '/some/screen', '/file.txt']) {
    const etag = (await server.request(path)).headers.get('etag') ?? '';
    // Without the second, `fetch` adds a header that asks for the whole answer.
    const headers = { 'if-none-match': etag, 'cache-control': 'max-age=0' };
    const response = await server.request(path, { headers });
    assert.equal(response.status, 304, path);
    assertHeaders(response.headers, 'max-age=63072000; includeSubDomains', path);
  }
});

test('an error of the server has the headers too', async (t) => {
  const closed_databases = openSqliteDatabases(':memory:');
  await closed_databases.async_database.close();
  const server = await startTestServer(closed_databases);
  t.after(server.stop);
  const response = await server.request('/api/health');
  assert.equal(response.status, 500);
  assertHeaders(response.headers, 'max-age=63072000; includeSubDomains', 'an error');
});

test('so does the answer that leads on from Kroger', async (t) => {
  const { server } = await startWithKroger(t);
  const response = await server.request('/api/kroger/callback?code=a-code&state=a-state');
  assert.equal(response.status, 302);
  assertHeaders(response.headers, 'max-age=63072000; includeSubDomains', 'the way back');
});

/** A server whose web export has this page. */
async function startWithPage(t: TestContext, page: string) {
  const web_dir = mkdtempSync(join(tmpdir(), 'forkthisrecipe-export-'));
  t.after(() => rmSync(web_dir, { recursive: true }));
  cpSync(WEB_EXPORT, web_dir, { recursive: true });
  writeFileSync(join(web_dir, 'index.html'), page);
  const server = await startTestServer({}, { web_dir });
  t.after(server.stop);
  return server;
}

test('the styles of both pages are allowed by their hash, worked out from the pages sent', async (t) => {
  const page = readFileSync(join(WEB_EXPORT, 'index.html'), 'utf8');
  const own_style = '\n  body { margin: 0 }\n';
  // A browser takes a line break of Windows for a line feed before it makes the hash.
  const sent_style = own_style.replaceAll('\n', '\r\n');
  const server = await startWithPage(
    t,
    page.replace('</head>', `<style id="a">${sent_style}</style></head>`),
  );
  const response = await server.request('/');
  const landing_page = (await response.text()).replaceAll('\r\n', '\n');
  const styles = [...landing_page.matchAll(/<style[^>]*>([^<]*)<\/style>/g)];
  const texts = styles.map(([, text = '']) => text);
  assert.ok(texts.includes(own_style));
  // That of the web export, and the landing page's own two.
  assert.equal(texts.length, 3);
  // An empty one is what react-native-web adds and fills by script.
  const allowed = new Set(['', ...texts].map(hashOf));
  assert.deepEqual(new Set(readPolicy(response.headers)['style-src']), allowed);
});

test('nothing that is written in a page runs, and nothing makes code as it runs', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const { headers } = await server.request('/');
  const policy = headers.get('content-security-policy') ?? '';
  assert.doesNotMatch(policy, /unsafe|nonce|\*|http:/);
  assert.doesNotMatch(policy, /script-src/);
});
