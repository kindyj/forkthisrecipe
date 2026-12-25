import assert from 'node:assert/strict';
import { test } from 'node:test';

import { failureName } from './send-request.ts';

const SECRET = 'Bearer not.a.token';
const failed = (cause?: unknown) => new TypeError(`fetch failed ${SECRET}`, { cause });

for (const { name, error, expected } of [
  {
    name: 'a network error by its code',
    error: failed(Object.assign(new Error(SECRET), { code: 'ENOTFOUND' })),
    expected: 'ENOTFOUND',
  },
  {
    // A DOMException has a number for its code, which is 0 for most kinds.
    name: 'a body that could not be read by its name',
    error: failed(new DOMException(SECRET, 'NotReadableError')),
    expected: 'NotReadableError',
  },
  {
    name: 'a cause whose code is a sentence by its name',
    error: failed(Object.assign(new RangeError(SECRET), { code: SECRET })),
    expected: 'RangeError',
  },
  {
    name: 'no answer in time by its own name',
    error: new DOMException(SECRET, 'TimeoutError'),
    expected: 'TimeoutError',
  },
  {
    name: 'a cause that says nothing by the error around it',
    error: failed(new Error(SECRET)),
    expected: 'TypeError',
  },
  { name: 'what is not an error as unknown', error: SECRET, expected: 'unknown' },
]) {
  test(`names ${name}`, () => {
    assert.equal(failureName(error), expected);
  });
}
