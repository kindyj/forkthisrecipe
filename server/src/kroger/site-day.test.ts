import assert from 'node:assert/strict';
import { test } from 'node:test';

import { movableClock } from '../ports/fixed-clock.ts';
import { siteDay } from './site-day.ts';

const FULL = { status: 429, message: 'Full.' };

test('a day ends at midnight UTC, and not 24 hours after its first count', () => {
  const clock = movableClock('2026-01-02T23:00:00.000Z');
  const day = siteDay(clock, { limit: 2, words: 'Full.' });
  day.add(2);
  clock.advance(59 * 60 * 1000 + 59_000);
  assert.throws(() => day.add(1), { ...FULL, retry_after_secs: 1 });
  assert.ok(!day.hasRoom());
  clock.advance(1000);
  assert.ok(day.hasRoom());
  day.add(2);
  clock.advance(23 * 60 * 60 * 1000);
  assert.throws(() => day.add(1), { ...FULL, retry_after_secs: 3600 });
});

test('looking whether there is room counts nothing, and what does not fit is not counted', () => {
  const day = siteDay(movableClock('2026-01-02T23:00:00.000Z'), { limit: 2, words: 'Full.' });
  day.check(2);
  day.check(2);
  assert.ok(day.hasRoom());
  assert.throws(() => day.add(3), FULL);
  day.add(2);
  assert.throws(() => day.check(1), FULL);
  assert.ok(!day.hasRoom());
});
