import assert from 'node:assert/strict';
import { test } from 'node:test';

import { movableClock } from '../ports/fixed-clock.ts';
import { searchLimits, type SearchLimits } from './limits.ts';

const SITE_TERMS_PER_DAY = 4500;
const MEMBER_FULL = { status: 429, message: 'Too many attempts. Wait a while and try again.' };

const startLimits = () => searchLimits(movableClock('2026-01-02T03:04:05.000Z'));

/** Counts terms for the site, by members of which each searches once. */
function fillSite(limits: SearchLimits, terms_count: number) {
  for (let left = terms_count; left > 0; left -= 41) {
    limits.countSearch(`filler-${left}`, Math.min(left, 41));
  }
}

test('a shorter term with no room left in the day of the site is not counted, and refuses nothing', () => {
  const limits = startLimits();
  fillSite(limits, SITE_TERMS_PER_DAY - 1);
  assert.equal(limits.countShorterTerm('ada'), true);
  assert.equal(limits.countShorterTerm('ada'), false);
});

test('what a member is refused takes nothing from the day of the site', () => {
  const limits = startLimits();
  // One has had every search, and the other every term with a search to spare.
  for (let made = 0; made < 10; made += 1) limits.countSearch('ada', 1);
  for (let made = 0; made < 9; made += 1) limits.countSearch('bob', 41);
  for (let made = 0; made < 41; made += 1) assert.equal(limits.countShorterTerm('bob'), true);

  for (let refused = 0; refused < 3; refused += 1) {
    assert.throws(() => limits.countSearch('ada', 41), MEMBER_FULL);
    assert.throws(() => limits.countSearch('bob', 41), MEMBER_FULL);
    assert.equal(limits.countShorterTerm('bob'), false);
  }
  // So all but their 10 and 410 are left, and no more.
  fillSite(limits, SITE_TERMS_PER_DAY - 420);
  assert.equal(limits.countShorterTerm('cy'), false);
});
