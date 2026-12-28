import assert from 'node:assert/strict';
import { test } from 'node:test';

import { growingBuffer } from '../growing-buffer.ts';

// The limits here are all large enough that Node gives each buffer memory of its own, whose length
// is then the buffer's size.

/** Fills a buffer to `size_bytes` a piece at a time, and tells the size of each buffer it used. */
function filledInPieces(max_bytes: number, size_bytes: number) {
  const PIECE_BYTES = 1_000;
  const body = growingBuffer(max_bytes);
  const expected = Buffer.from(Array.from({ length: size_bytes }, (_, index) => index % 251));
  const buffers = new Set<ArrayBufferLike>([body.filled().buffer]);
  for (let start = 0; start < size_bytes; start += PIECE_BYTES) {
    body.append(expected.subarray(start, start + PIECE_BYTES));
    buffers.add(body.filled().buffer);
  }
  assert.ok(expected.equals(body.filled()));
  return [...buffers].map((buffer) => buffer.byteLength);
}

test('the first buffer is no larger than the limit', () => {
  assert.deepEqual(filledInPieces(40_000, 40_000), [40_000]);
});

test('a full buffer is doubled, and until then pieces go into the same one', () => {
  const sizes = filledInPieces(1024 * 1024, 300_000);
  assert.deepEqual(sizes, [65_536, 131_072, 262_144, 524_288]);
});

test('a buffer never grows past the limit', () => {
  assert.deepEqual(filledInPieces(100_000, 100_000), [65_536, 100_000]);
});
