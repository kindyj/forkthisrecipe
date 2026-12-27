import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Mistake } from '@forkthisrecipe/shared';

import { EGGS, FLOUR, line, MISSED, SALT, WRONG, withLines } from '../testing/mistake-reports.ts';
import {
  correctedCopy,
  correctedSource,
  findBorneOut,
  findMisfit,
  mistakeKey,
} from './mistakes.ts';

const SOURCE = withLines(FLOUR, SALT);

test('two reports are of the same mistake however they are typed, and of no other', () => {
  const typed = { ...MISSED, ingredient_name: '  EGGS ' };
  assert.equal(mistakeKey(typed), mistakeKey(MISSED));
  const amount = (quantity_text: string) => mistakeKey({ ...WRONG, quantity_text });
  assert.equal(amount('300g'), amount('300  G'));
  assert.equal(amount('1½ cups'), amount('1 1/2 cups'));
  assert.notEqual(amount('1½ cups'), amount('11/2 cups'));

  const others: Mistake[] = [
    { ...MISSED, quantity_text: '3' },
    { ...MISSED, ingredient_name: 'egg whites' },
    { ...WRONG, ingredient_name: 'eggs', read_quantity_text: '', quantity_text: '2' },
    { ...WRONG, read_quantity_text: '100 g' },
    { ...WRONG, quantity_text: '400 g' },
    { ...WRONG, ingredient_name: 'rye flour' },
    MISSED,
    WRONG,
  ];
  assert.equal(new Set(others.map(mistakeKey)).size, others.length);
});

test('a report has to be of something the source gets wrong now', () => {
  assert.equal(findMisfit(MISSED, SOURCE), undefined);
  assert.equal(findMisfit(WRONG, SOURCE), undefined);
  const refused: [Mistake, RegExp][] = [
    [{ ...MISSED, ingredient_name: 'Flour' }, /lists that ingredient/],
    [{ ...WRONG, quantity_text: '200g' }, /the amount the shared recipe gives/],
    [{ ...WRONG, read_quantity_text: '100 g' }, /does not say that any more/],
    [{ ...WRONG, ingredient_name: 'butter' }, /does not say that any more/],
  ];
  for (const [mistake, words] of refused) {
    assert.match(findMisfit(mistake, SOURCE)?.message ?? '', words);
  }
  const full = withLines(...Array.from({ length: 200 }, (_, index) => line('', `herb ${index}`)));
  assert.match(findMisfit(MISSED, full)?.message ?? '', /can hold no more/);
  assert.throws(() => correctedCopy(full, MISSED), /can hold no more/);
});

for (const { name, mistake = MISSED, source = SOURCE, reread, expected } of [
  { name: 'the missed ingredient with its amount', reread: [FLOUR, EGGS], expected: EGGS },
  {
    name: 'it under a longer name',
    reread: [line('2', 'large eggs')],
    expected: line('2', 'large eggs'),
  },
  { name: 'it with another amount', reread: [line('3', 'eggs')] },
  {
    name: 'it, when no amount was reported',
    mistake: { ...MISSED, quantity_text: '' },
    reread: [line('3', 'eggs', 'beaten')],
    expected: line('3', 'eggs', 'beaten'),
  },
  { name: 'nothing of it', reread: [FLOUR, SALT] },
  {
    name: 'only another ingredient the source has, with a name alike',
    mistake: { ...MISSED, ingredient_name: 'sugar', quantity_text: '' },
    source: withLines(FLOUR, line('50 g', 'brown sugar')),
    reread: [FLOUR, line('50 g', 'brown sugar')],
  },
  {
    name: 'the right amount',
    mistake: WRONG,
    reread: [line('300g', 'Flour')],
    expected: line('300g', 'Flour'),
  },
  { name: 'the same amount as before', mistake: WRONG, reread: [FLOUR] },
  { name: 'a third amount', mistake: WRONG, reread: [line('250 g', 'flour')] },
  {
    name: 'both amounts for one ingredient',
    mistake: WRONG,
    reread: [FLOUR, line('300 g', 'flour')],
  },
  {
    name: 'the amount for an ingredient with a name alike, and the old one for this',
    mistake: WRONG,
    reread: [FLOUR, line('300 g', 'rye flour')],
  },
]) {
  test(`a reading that gives ${name} ${expected ? 'bears' : 'does not bear'} the report out`, () => {
    assert.deepEqual(findBorneOut(mistake, source, withLines(...reread)), expected);
  });
}

test('a source is changed in that one line, and not if it has no such mistake any more', () => {
  const eggs = line('2', 'eggs', 'beaten');
  assert.deepEqual(correctedSource(SOURCE, MISSED, eggs), withLines(FLOUR, SALT, eggs));
  const flour = line('300 grams', 'white flour', 'sifted');
  const twice = withLines(line('10 g', 'flour'), FLOUR, SALT);
  assert.deepEqual(
    correctedSource(twice, WRONG, flour),
    withLines(line('10 g', 'flour'), line('300 grams', 'flour'), SALT),
  );
  assert.equal(correctedSource(withLines(FLOUR, eggs), MISSED, eggs), undefined);
  assert.equal(correctedSource(withLines(line('1 kg', 'flour')), WRONG, flour), undefined);
});

test("a household's own version is put right as it is now", () => {
  assert.deepEqual(correctedCopy(SOURCE, MISSED), withLines(FLOUR, SALT, EGGS));
  assert.deepEqual(correctedCopy(SOURCE, WRONG), withLines(line('300 g', 'flour'), SALT));
  const changed = withLines(line('50 g', 'flour', 'sifted'), line('1', 'eggs'));
  assert.deepEqual(
    correctedCopy(changed, WRONG),
    withLines(line('300 g', 'flour', 'sifted'), line('1', 'eggs')),
  );
  assert.deepEqual(
    correctedCopy(changed, MISSED),
    withLines(line('50 g', 'flour', 'sifted'), EGGS),
  );

  assert.equal(correctedCopy(withLines(EGGS), MISSED), undefined);
  assert.equal(correctedCopy(withLines(EGGS), { ...MISSED, quantity_text: '' }), undefined);
  assert.equal(correctedCopy(withLines(SALT), WRONG), undefined);
});
