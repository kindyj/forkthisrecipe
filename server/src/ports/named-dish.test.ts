import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readNamedDish } from './named-dish.ts';

const read = (dish_name: string | null, maker_name: string | null = null) =>
  readNamedDish({ dish_name, maker_name });

test('names as makers spell them are taken', () => {
  for (const name of [
    ...['Big One', 'J.J. Roll', 'No. 7', '7-Layer Dip', 'Fish & Chips', 'Crème brûlée', '麻婆豆腐'],
    ...['Mum’s “Best” Pie (Large)', 'Big Stack™', '1/2 Pound Burger', 'भेल पूरी', 'Pizza!', 'ผัดไทย'],
    'Double Bacon, Egg and Cheese Breakfast Sandwich',
  ]) {
    assert.deepEqual(read(name, name), { dish_name: name, maker_name: name }, name);
  }
});

test('a letter and its mark become one character', () => {
  assert.equal(read('Pure\u0301e')?.dish_name, 'Pur\u00e9e');
});

test('spaces of every kind become one', () => {
  assert.deepEqual(read('  Big\u00a0 One ', ' '), { dish_name: 'Big One', maker_name: null });
});

for (const [what, name] of [
  ['nothing', ' '],
  ['no letter or digit', '!!'],
  ['a web address', 'Big One example.com'],
  ['an address with a scheme', 'https://example'],
  ['an email address', 'ada@example'],
  ['angle brackets', 'Big <b>One</b>'],
  ['a slash between letters', 'Big/One'],
  ['a line break', 'Big\nOne'],
  ['a line separator', 'Big\u2028One'],
  ['an invisible character', 'Big\u200bOne'],
  ['an invisible letter', 'Big\u3164One'],
  ['a change of direction', 'Big\u202eOne'],
  ['a pile of marks', `Big${'\u0301'.repeat(8)}`],
  ['a long number', 'Big One 555 010 0199'],
  ['a sentence’s worth of words', 'a big one that we all had when we were at the sea'],
  ['a long text', 'Biggest'.repeat(12)],
] as const) {
  test(`${what} is no name, of a dish or of a maker`, () => {
    assert.equal(read(name), undefined);
    if (name.trim()) assert.equal(read('Big One', name), undefined);
  });
}

test('a dish has up to 80 characters and 12 words, and a maker up to 60 and 8', () => {
  const words = (count: number) => Array(count).fill('one').join(' ');
  assert.ok(read('a'.repeat(80), 'a'.repeat(60)));
  assert.ok(read(words(12), words(8)));
  for (const [dish_name, maker_name] of [
    ['a'.repeat(81), null],
    [words(13), null],
    ['Big One', 'a'.repeat(61)],
    ['Big One', words(9)],
  ] as const) {
    assert.equal(read(dish_name, maker_name), undefined);
  }
});

test('no name at all is no dish', () => {
  assert.equal(read(null), undefined);
});

test('a NUL is in no name, so none is saved with one', () => {
  assert.equal(read('Big\u0000One'), undefined);
  assert.equal(read('Big One', 'Example\u0000Diner'), undefined);
});
