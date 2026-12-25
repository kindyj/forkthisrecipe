import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readDay, showDay, showTime, writeDay } from './index.ts';

const NEW_YORK = { utcOffsetMinsAt: () => -300 };
const LATE_MS = Date.parse('2026-01-02T03:05:00Z');

test('a day and a time are shown by the clock they happened on', () => {
  assert.equal(showDay(LATE_MS, 0), 'January 2, 2026');
  assert.equal(showDay(LATE_MS, -300), 'January 1, 2026');
  assert.equal(writeDay(LATE_MS, -300), '2026-01-01');
  assert.equal(showTime(LATE_MS, 0), '3:05 AM');
  assert.equal(showTime(LATE_MS, -300), '10:05 PM');
  assert.equal(showTime(Date.UTC(2026, 0, 1), 0), '12:00 AM');
});

test('a typed day is noon there, and reads back as the same day', () => {
  const noon_ms = readDay(' 2026-1-02 ', NEW_YORK);
  assert.equal(noon_ms, Date.parse('2026-01-02T17:00:00Z'));
  assert.equal(writeDay(noon_ms ?? 0, -300), '2026-01-02');
});

for (const typed of ['', 'yesterday', '2026-02-30', '2026-13-01', '02/01/2026', '1969-05-05']) {
  test(`"${typed}" is not a day`, () => {
    assert.equal(readDay(typed, NEW_YORK), undefined);
  });
}
