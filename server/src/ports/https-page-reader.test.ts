import assert from 'node:assert/strict';
import { test } from 'node:test';

import { httpsPageReader } from './https-page-reader.ts';
import { PageError } from './page-reader.ts';
import type { ResolveHost, SendPageRequest } from './public-request.ts';

const HOSTS: Record<string, string[]> = {
  'blog.example.com': ['1.1.1.1', '2606:4700:4700::1111'],
  'other.example.com': ['8.8.8.8'],
  'inside.example.com': ['10.0.0.5'],
  'mixed.example.com': ['1.1.1.1', '127.0.0.1'],
  'nowhere.example.com': [],
};
/** An address in place of a name leads to itself, as with the system's own look-up. */
const resolveHost: ResolveHost = async (host) => HOSTS[host] ?? [host];

const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

/** Reads an address with `answers` in place of the network, one for each request in turn. */
function reading(url: string, ...answers: Response[]) {
  const requests: { url: string; init: Parameters<SendPageRequest>[1] }[] = [];
  const sendRequest: SendPageRequest = async (sent_url, init) => {
    requests.push({ url: sent_url, init });
    return answers.shift() ?? assert.fail(`nothing answers ${sent_url}`);
  };
  const page = httpsPageReader({ sendRequest, resolveHost }).readPage(url);
  return { page, requests };
}

test('reads a public page, sending nothing about anybody', async () => {
  const { page, requests } = reading(
    'https://blog.example.com/pancakes',
    html('<title>Pancakes</title><p>200 g flour</p>'),
  );

  assert.deepEqual(await page, {
    url: 'https://blog.example.com/pancakes',
    text: '200 g flour',
    title: 'Pancakes',
    author_name: null,
    author_url: null,
  });
  const [{ init } = assert.fail()] = requests;
  assert.deepEqual(init.headers, {
    accept: 'text/html, text/plain;q=0.9',
    'user-agent': 'forkthisrecipe',
  });
  assert.ok(init.signal instanceof AbortSignal);
});

const REFUSED = [
  'http://blog.example.com/',
  'ftp://blog.example.com/',
  'file:///etc/passwd',
  'https://ada:secret@blog.example.com/',
  'https://ada@blog.example.com/',
  'https://blog.example.com:8443/',
  'https://inside.example.com/',
  'https://mixed.example.com/',
  'https://nowhere.example.com/',
  'https://127.0.0.1/',
  'https://0x7f.1/',
  'https://2130706433/',
  'https://169.254.169.254/metadata/instance',
  'https://168.63.129.16/',
  'https://[::1]/',
  'https://[::ffff:10.0.0.1]/',
  'https://[fd00::1]/',
  'not an address',
];

for (const url of REFUSED) {
  test(`asks nothing of ${url}`, async () => {
    const { page, requests } = reading(url);
    await assert.rejects(page, PageError);
    assert.deepEqual(requests, []);
  });

  test(`does not follow a redirect to ${url}`, async () => {
    // A redirect may leave out the start of the address, so what is no address is a path here.
    const target = url === 'not an address' ? 'https://' : url;
    const { page, requests } = reading('https://blog.example.com/', redirect(target));
    await assert.rejects(page, PageError);
    assert.equal(requests.length, 1);
  });
}

test('follows three redirects, each from where the last one led', async () => {
  const { page, requests } = reading(
    'https://blog.example.com/a',
    redirect('/b'),
    redirect('https://other.example.com/c'),
    redirect('d'),
    html('<p>Here.</p>'),
  );
  const { text, url } = await page;
  assert.deepEqual([text, url], ['Here.', 'https://other.example.com/d']);
  assert.deepEqual(
    requests.map(({ url }) => url),
    [
      'https://blog.example.com/a',
      'https://blog.example.com/b',
      'https://other.example.com/c',
      'https://other.example.com/d',
    ],
  );
});

test('does not follow a fourth redirect', async () => {
  const steps = [redirect('/b'), redirect('/c'), redirect('/d'), redirect('/e')];
  const { page, requests } = reading('https://blog.example.com/a', ...steps);
  await assert.rejects(page, { message: 'it redirects too many times' });
  assert.equal(requests.length, 4);
});

for (const [name, response] of [
  ['a picture', new Response('GIF', { headers: { 'content-type': 'image/gif' } })],
  ['no content type', new Response(new Uint8Array([60]))],
  [
    'a missing page',
    new Response('<p>Gone</p>', { status: 404, headers: { 'content-type': 'text/html' } }),
  ],
  ['a page without text', html('<script>run()</script>')],
] as [string, Response][]) {
  test(`refuses ${name}`, () =>
    assert.rejects(reading('https://blog.example.com/', response).page, PageError));
}

test('reads plain text, in the alphabet the answer names', async () => {
  const body = new Uint8Array([0x63, 0x72, 0xe8, 0x6d, 0x65]);
  const headers = { 'content-type': 'text/plain; charset=iso-8859-1' };
  const { page } = reading('https://blog.example.com/', new Response(body, { headers }));
  assert.equal((await page).text, 'crème');
});

test('stops reading at 1 MB', async () => {
  let chunks_sent = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunks_sent += 1;
      controller.enqueue(new Uint8Array(100_000).fill(97));
    },
  });
  const response = new Response(endless, { headers: { 'content-type': 'text/plain' } });
  const { page } = reading('https://blog.example.com/', response);
  assert.equal((await page).text.length, 30_000);
  assert.ok(chunks_sent < 15, `${chunks_sent} chunks`);
});

for (const [name, options] of [
  ['the name takes too long to look up', { resolveHost: () => new Promise<string[]>(() => {}) }],
  ['the page takes too long', { resolveHost, sendRequest: () => new Promise<Response>(() => {}) }],
] as const) {
  test(`gives up when ${name}`, async (t) => {
    // The reader's own timer does not keep the test running.
    const waiting = setInterval(() => {}, 1000);
    t.after(() => clearInterval(waiting));
    const reader = httpsPageReader({ ...options, timeout_ms: 20 });
    await assert.rejects(reader.readPage('https://blog.example.com/'), {
      message: 'it could not be reached (TimeoutError)',
    });
  });
}

test('a host that does not answer is a page that cannot be read', async () => {
  const reader = httpsPageReader({
    resolveHost,
    sendRequest: async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error(), { code: 'EPIPE' }) });
    },
  });
  await assert.rejects(reader.readPage('https://blog.example.com/'), PageError);
});
