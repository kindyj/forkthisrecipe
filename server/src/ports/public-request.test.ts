import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';

import { writeUntilClosed } from '../testing/separate-pieces.ts';
import { readBoundedBody } from './bounded-body.ts';
import { httpsPageReader } from './https-page-reader.ts';
import { httpsVideoFiles } from './https-video-files.ts';
import { PageError } from './page-reader.ts';
import { publicRequest, type ResolveHost } from './public-request.ts';

/** A server on this machine that counts who connects to it. */
async function startServer(t: TestContext, answer: RequestListener) {
  const server = createServer(answer);
  let connections = 0;
  server.on('connection', () => (connections += 1));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return { port, connections: () => connections };
}

/** Sends over plain HTTP, since a test has no certificate for a server of its own. */
const plain = httpRequest as typeof import('node:https').request;
const sending = () => ({ headers: { accept: 'text/html' }, signal: AbortSignal.timeout(5000) });

test('a name that leads to this machine at connect time is never connected to', async (t) => {
  const { port, connections } = await startServer(t, (_request, response) =>
    response.end('secret'),
  );
  const send = publicRequest(async () => ['127.0.0.1'], plain);

  await assert.rejects(send(`http://rebind.example.com:${port}/`, sending()), PageError);

  assert.equal(connections(), 0);
});

test('one private address among public ones is enough to refuse', async () => {
  const send = publicRequest(async () => ['1.1.1.1', '10.0.0.5'], plain);
  await assert.rejects(send('http://mixed.example.com/', sending()), {
    message: 'it is not on the public internet',
  });
});

/** Answers a public address when the reader checks, and a private one when it connects. */
function rebindingHost() {
  const answers: string[] = [];
  const resolveHost: ResolveHost = async () => {
    const address = answers.length % 2 === 0 ? '1.1.1.1' : '127.0.0.1';
    answers.push(address);
    return [address];
  };
  return { answers, resolveHost };
}

test('the page reader checks a name again as it connects', async () => {
  const { answers, resolveHost } = rebindingHost();
  const reader = httpsPageReader({ resolveHost });
  await assert.rejects(reader.readPage('https://rebind.example.com/'), {
    message: 'it is not on the public internet',
  });
  assert.deepEqual(answers, ['1.1.1.1', '127.0.0.1']);
});

test('and so it does for the name a redirect leads to', async () => {
  const { answers, resolveHost } = rebindingHost();
  const sendPublicly = publicRequest(resolveHost);
  const reader = httpsPageReader({
    resolveHost: async (host) => (host === 'blog.example.com' ? ['1.1.1.1'] : resolveHost(host)),
    sendRequest: async (url, init) =>
      url === 'https://blog.example.com/'
        ? new Response(null, { status: 302, headers: { location: 'https://rebind.example.com/' } })
        : sendPublicly(url, init),
  });
  await assert.rejects(reader.readPage('https://blog.example.com/'), {
    message: 'it is not on the public internet',
  });
  assert.deepEqual(answers, ['1.1.1.1', '127.0.0.1']);
});

/**
 * Reaches the test's server by its address, which is not looked up, to see how answers are read.
 */
async function answerOf(t: TestContext, answer: RequestListener) {
  const { port } = await startServer(t, answer);
  return publicRequest(() => assert.fail('looked up'), plain)(
    `http://127.0.0.1:${port}/a?b=c`,
    sending(),
  );
}

test('sends the headers it is given and gives the answer back', async (t) => {
  const response = await answerOf(t, ({ method, url, headers }, answer) => {
    answer.setHeader('content-type', 'text/plain');
    const { accept, cookie, 'accept-encoding': encoding } = headers;
    answer.end(JSON.stringify({ method, url, accept, cookie, encoding }));
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/plain');
  assert.deepEqual(await response.json(), {
    method: 'GET',
    url: '/a?b=c',
    accept: 'text/html',
    encoding: 'gzip, deflate, br',
  });
});

test('says how long an answer is, unless it was compressed', async (t) => {
  const lengthOf = async (headers: Record<string, string>, body: string | Buffer) => {
    const response = await answerOf(t, (_request, answer) =>
      answer.writeHead(200, { ...headers, 'content-length': body.length }).end(body),
    );
    await response.body?.cancel();
    return response.headers.get('content-length');
  };
  assert.equal(await lengthOf({}, 'words'), '5');
  assert.equal(await lengthOf({ 'content-encoding': 'gzip' }, gzipSync('words')), null);
});

test('gives a redirect back without following it', async (t) => {
  const response = await answerOf(t, (_request, answer) =>
    answer.writeHead(302, { location: '/elsewhere' }).end(),
  );
  assert.deepEqual([response.status, response.headers.get('location')], [302, '/elsewhere']);
});

test('reads an answer that has no body', async (t) => {
  const response = await answerOf(t, (_request, answer) => answer.writeHead(204).end());
  assert.deepEqual([response.status, response.body], [204, null]);
});

const ENCODINGS = { gzip: gzipSync, deflate: deflateSync, br: brotliCompressSync };

for (const [encoding, compress] of Object.entries(ENCODINGS)) {
  const headers = { 'content-type': 'text/plain', 'content-encoding': encoding };

  test(`reads a page in ${encoding}`, async (t) => {
    const response = await answerOf(t, (_request, answer) =>
      answer.writeHead(200, headers).end(compress('200 g flour')),
    );
    assert.equal(await response.text(), '200 g flour');
  });

  test(`a small ${encoding} body is undone no further than the limit`, async (t) => {
    const whole = compress(Buffer.alloc(40 * 1024 * 1024, 'a'));
    assert.ok(whole.length < 100_000, `${whole.length} bytes`);
    // It breaks off half-way, so undoing all of it would fail.
    const body = whole.subarray(0, whole.length / 2);
    const { port } = await startServer(t, (_request, answer) =>
      answer.writeHead(200, headers).end(body),
    );
    const send = publicRequest(async () => [], plain);

    const response = await send(`http://127.0.0.1:${port}/`, sending());
    const { bytes, is_cut } = await readBoundedBody(response, 1024 * 1024, sending().signal);
    assert.deepEqual([bytes.length, is_cut], [1024 * 1024, true]);

    const reader = httpsPageReader({
      resolveHost: async () => ['1.1.1.1'],
      sendRequest: (_url, init) => send(`http://127.0.0.1:${port}/`, init),
    });
    assert.equal((await reader.readPage('https://blog.example.com/')).text.length, 30_000);
  });

  test(`a broken ${encoding} body is a failure`, async (t) => {
    const response = await answerOf(t, (_request, answer) =>
      answer.writeHead(200, headers).end('not compressed'),
    );
    await assert.rejects(response.text());
  });
}

/**
 * The pieces are sent one in each turn of the event loop, which on a busy machine takes longer than
 * the reader waits for a page. So this reader waits longer than the test may take, and its time
 * limit cannot end the read before the limit on pieces does. Without the limit on pieces, the size
 * limit ends the read, and the test fails because the error it expects does not come.
 */
const piece_limits = { test: { timeout: 120_000 }, reader: { timeout_ms: 600_000 } };
test(
  'a page in too many pieces cannot be read, and its connection is ended',
  piece_limits.test,
  async (t) => {
    let closed: Promise<void> | undefined;
    const { port } = await startServer(t, (_request, answer) => {
      closed = new Promise((resolve) => answer.once('close', resolve));
      answer.writeHead(200, { 'content-type': 'text/plain' });
      // Never ended here, so only the reader can end it.
      writeUntilClosed(answer, 'a');
    });
    const send = publicRequest(async () => [], plain);
    const reader = httpsPageReader({
      ...piece_limits.reader,
      resolveHost: async () => ['1.1.1.1'],
      sendRequest: (_url, init) => send(`http://127.0.0.1:${port}/`, init),
    });
    await assert.rejects(
      reader.readPage('https://blog.example.com/'),
      new PageError('it could not be reached (TooManyChunksError)'),
    );
    await closed;
  },
);

for (const [name, answer] of Object.entries<RequestListener>({
  'is in another encoding': (_request, answer) =>
    answer.writeHead(200, { 'content-encoding': 'zstd' }).end('x'),
  'is in two encodings': (_request, answer) =>
    answer.writeHead(200, { 'content-encoding': 'gzip, br' }).end('x'),
  'has a status no answer may have': (_request, answer) => answer.writeHead(999).end('x'),
  'never comes': ({ socket }) => socket.destroy(),
})) {
  test(`an answer that ${name} is a failure`, (t) => assert.rejects(answerOf(t, answer)));
}

test('stops waiting when it is told to', async (t) => {
  const { port } = await startServer(t, () => {});
  const send = publicRequest(async () => [], plain);
  const signal = AbortSignal.timeout(50);
  const waiting = send(`http://127.0.0.1:${port}/`, { headers: {}, signal });
  await assert.rejects(waiting, { name: 'TimeoutError' });
});

/** Opens a video that a server on this machine sends. */
async function openVideo(t: TestContext, answer: RequestListener, timeout_ms: number) {
  const { port } = await startServer(t, answer);
  const resolveHost: ResolveHost = async () => ['1.1.1.1'];
  const send = publicRequest(resolveHost, plain);
  return httpsVideoFiles({
    resolveHost,
    sendRequest: (_url, init) => send(`http://127.0.0.1:${port}/`, init),
  }).open('https://scontent.cdninstagram.com/reel.mp4', AbortSignal.timeout(timeout_ms));
}

const VIDEO_HEADERS = { 'content-type': 'video/mp4', 'content-length': '10' };

test('a video that stops coming is given up while it is read', async (t) => {
  const { content } = await openVideo(
    t,
    (_request, answer) => void answer.writeHead(200, VIDEO_HEADERS).write('half'),
    300,
  );
  await assert.rejects(new Response(content).text());
});

for (const is_read of [true, false]) {
  test(`a video let go of while it is ${is_read ? '' : 'not '}read ends its connection at once`, async (t) => {
    let closed: Promise<void> | undefined;
    const { close, content } = await openVideo(
      t,
      (_request, answer) => {
        closed = new Promise((resolve) => answer.once('close', resolve));
        answer.writeHead(200, VIDEO_HEADERS).write('half');
      },
      5000,
    );
    const reading = is_read && assert.rejects(new Response(content).text());
    close();
    await closed;
    await reading;
  });
}

test('a video whose host never answers is given up', (t) =>
  assert.rejects(
    openVideo(t, () => {}, 50),
    PageError,
  ));
