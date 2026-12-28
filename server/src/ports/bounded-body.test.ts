import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test, type TestContext } from 'node:test';
import { setImmediate as nextTurn, setTimeout as wait } from 'node:timers/promises';

import { MAX_CHUNKS, readBoundedBody } from './bounded-body.ts';

/** Keeps the rejections nobody handles, in place of the test runner, which fails the test for one. */
function unhandledDuring(t: TestContext): unknown[] {
  const unhandled: unknown[] = [];
  const listeners = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', (reason) => unhandled.push(reason));
  t.after(() => {
    process.removeAllListeners('unhandledRejection');
    for (const listener of listeners) process.on('unhandledRejection', listener);
  });
  return unhandled;
}

const fired = () => AbortSignal.abort(new Error('Too late.'));

test('an answer without a body is read as empty, also after the limit', async (t) => {
  const unhandled = unhandledDuring(t);
  const response = new Response(null, { status: 204 });
  const { bytes, is_cut } = await readBoundedBody(response, 10, fired());
  assert.deepEqual([bytes.length, is_cut], [0, false]);
  await wait(20);
  assert.deepEqual(unhandled, []);
});

test('a body is not read after the limit, and the reason is thrown', async (t) => {
  const unhandled = unhandledDuring(t);
  for (const body of ['Hi', new ReadableStream<Uint8Array>()]) {
    const reading = readBoundedBody(new Response(body), 10, fired());
    await assert.rejects(reading, { message: 'Too late.' });
  }
  await wait(20);
  assert.deepEqual(unhandled, []);
});

const MAX_BYTES = 1024 * 1024;
/** What a network carries at a time. */
const PACKET_BYTES = 1_200;
const soon = () => AbortSignal.timeout(5000);

/**
 * An answer that makes each piece only when it is asked for one, until `chunkAt` has no more. It
 * tells how many were asked for, and whether the rest was let go of.
 */
function answerInPieces(chunkAt: (index: number) => Uint8Array | undefined) {
  const seen = { chunks_count: 0, is_cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunkAt(seen.chunks_count);
        if (!chunk) return controller.close();
        seen.chunks_count += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        seen.is_cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { response: new Response(body), seen };
}

/** A body in which every stretch differs from the next. */
const bodyOf = (size_bytes: number) =>
  Buffer.from(Array.from({ length: size_bytes }, (_, index) => index % 251));
const inPackets = (body: Buffer) => (index: number) => {
  const packet = body.subarray(index * PACKET_BYTES, (index + 1) * PACKET_BYTES);
  return packet.length > 0 ? packet : undefined;
};

test('the largest body is read whole in pieces of the size a network carries', async () => {
  const body = bodyOf(MAX_BYTES);
  const { response } = answerInPieces(inPackets(body));
  const { bytes, is_cut } = await readBoundedBody(response, MAX_BYTES, soon());
  assert.equal(is_cut, false);
  assert.ok(body.equals(bytes));
});

test('a longer body is cut at the limit, and the rest is let go of', async () => {
  const body = bodyOf(2 * MAX_BYTES);
  const { response, seen } = answerInPieces(inPackets(body));
  const { bytes, is_cut } = await readBoundedBody(response, MAX_BYTES, soon());
  assert.equal(is_cut, true);
  assert.ok(body.subarray(0, MAX_BYTES).equals(bytes));
  assert.deepEqual(seen, {
    chunks_count: Math.ceil((MAX_BYTES + 1) / PACKET_BYTES),
    is_cancelled: true,
  });
});

test('a body one byte over the limit is reported as cut', async () => {
  const body = bodyOf(MAX_BYTES + 1);
  const { response } = answerInPieces(inPackets(body));
  const { bytes, is_cut } = await readBoundedBody(response, MAX_BYTES, soon());
  assert.equal(is_cut, true);
  assert.ok(body.subarray(0, MAX_BYTES).equals(bytes));
});

test('the largest body is read whole in lines of 33 bytes', async () => {
  const LINE_BYTES = 33;
  const body = bodyOf(MAX_BYTES);
  const { response } = answerInPieces((index) => {
    const line = body.subarray(index * LINE_BYTES, (index + 1) * LINE_BYTES);
    return line.length > 0 ? line : undefined;
  });
  const { bytes, is_cut } = await readBoundedBody(response, MAX_BYTES, soon());
  assert.equal(is_cut, false);
  assert.ok(body.equals(bytes));
});

test('a body in as many pieces as are read is read whole', async () => {
  const { response } = answerInPieces((index) =>
    index < MAX_CHUNKS ? Uint8Array.of(index % 251) : undefined,
  );
  const { bytes, is_cut } = await readBoundedBody(response, MAX_BYTES, soon());
  assert.equal(is_cut, false);
  assert.ok(bodyOf(MAX_CHUNKS).equals(bytes));
});

for (const [name, chunk] of [
  ['one byte each', Uint8Array.of(97)],
  ['nothing in them', new Uint8Array()],
] as const) {
  test(`reading stops after so many pieces with ${name}, and the rest is let go of`, async () => {
    const { response, seen } = answerInPieces((index) =>
      index < 3 * MAX_CHUNKS ? chunk : undefined,
    );
    await assert.rejects(readBoundedBody(response, MAX_BYTES, soon()), {
      name: 'TooManyChunksError',
    });
    assert.deepEqual(seen, { chunks_count: MAX_CHUNKS + 1, is_cancelled: true });
  });
}

test('a piece is copied as it comes, so its sender may use the same memory again', async () => {
  const memory = new Uint8Array(PACKET_BYTES);
  const { response } = answerInPieces((index) => (index < 100 ? memory.fill(index) : undefined));
  const { bytes } = await readBoundedBody(response, MAX_BYTES, soon());
  const expected = Array.from({ length: 100 }, (_, index) => Buffer.alloc(PACKET_BYTES, index));
  assert.ok(Buffer.concat(expected).equals(bytes));
});

test('the signal is no longer listened to once the body is read', async () => {
  const { signal } = new AbortController();
  await readBoundedBody(new Response('Hi'), 10, signal);
  assert.deepEqual(getEventListeners(signal, 'abort'), []);
});

test('a cut body is given without waiting for the rest to be let go of', async () => {
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(Uint8Array.of(1, 2, 3)),
    // It never ends.
    cancel: () => new Promise<void>(() => {}),
  });
  const reading = readBoundedBody(new Response(body), 2, soon());
  const first = await Promise.race([reading, nextTurn('still waiting')]);
  assert.deepEqual(first, { bytes: Buffer.of(1, 2), is_cut: true });
});
