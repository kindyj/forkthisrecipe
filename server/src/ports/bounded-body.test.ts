import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { readBoundedBody } from './bounded-body.ts';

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
