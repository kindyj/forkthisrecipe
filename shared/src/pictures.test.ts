import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

import { base64ByteCount, MAX_PICTURE_BYTES, readPicturesRequestSchema } from './index.ts';

const ID = '00000000-0000-4000-8000-000000000001';
const parse = (fields: object) =>
  readPicturesRequestSchema.safeParse({ id: ID, pictures: ['AAAA'], ...fields });

test('where a recipe is from can be left out, and blank is none', () => {
  assert.equal(parse({}).data?.where_from, null);
  assert.equal(parse({ where_from: '  ' }).data?.where_from, null);
  assert.equal(parse({ where_from: ' A book ' }).data?.where_from, 'A book');
  assert.equal(parse({ where_from: 'a'.repeat(201) }).success, false);
});

test('one to four pictures make a recipe', () => {
  const allowed = [0, 1, 4, 5].map(
    (count) => parse({ pictures: Array(count).fill('AAAA') }).success,
  );
  assert.deepEqual(allowed, [false, true, true, false]);
});

test('a picture is Base64, also when it is as large as one may be', () => {
  const largest = randomBytes(MAX_PICTURE_BYTES).toString('base64');
  assert.equal(parse({ pictures: [largest] }).success, true);
  assert.equal(parse({ pictures: [`${largest.slice(0, -4)}AA!=`] }).success, false);
  for (const picture of ['', 'AAA', 'data:image/jpeg;base64,AAAA']) {
    assert.equal(parse({ pictures: [picture] }).success, false, picture);
  }
});

test('a request says nothing of dishes unless it does', () => {
  const said = (may_recreate_dish?: unknown) =>
    parse({ pictures: ['AAAA'], ...(may_recreate_dish !== undefined && { may_recreate_dish }) });
  assert.equal(said().data?.may_recreate_dish, false);
  assert.equal(said(true).data?.may_recreate_dish, true);
  assert.equal(said('true').success, false);
});

test('the size of a picture is known without decoding it', () => {
  for (const size_bytes of [1, 2, 3, 4, 100]) {
    assert.equal(base64ByteCount(randomBytes(size_bytes).toString('base64')), size_bytes);
  }
});
