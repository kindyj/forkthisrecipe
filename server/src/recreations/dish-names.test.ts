import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dishKey, isLikelySameMaker } from './dish-names.ts';

const key = (maker_name: string | null, dish_name: string) => dishKey({ maker_name, dish_name });

test('a dish is the same however its name and maker are written', () => {
  const written = [
    key("Example Joe's", 'The Big One'),
    key('EXAMPLE JOE’S®', 'Big  One™'),
    key('Example Joes', 'big-one'),
    key("The Example Joe's", 'Big One'),
    key("Example Joe's", "Example Joe's Big One"),
    key("The Example Joe's", "The Example Joe's the Big One"),
  ];
  assert.deepEqual(new Set(written), new Set(['example joes|big one']));
  assert.equal(key(null, 'Crème Brûlée'), key(null, 'creme brulee'));
  assert.equal(key('A & B', 'J.J. Roll'), key('a and b', 'JJ roll'));
});

test('dishes that only resemble each other are different', () => {
  const different = [
    key("Example Joe's", 'Big One'),
    key('Another Maker', 'Big One'),
    key(null, 'Big One'),
    key(null, "Example Joe's Big One"),
    key('Example', "Joe's Big One"),
    key("Example Joe's", 'Big One Deluxe'),
    key("Example Joe's", 'Bigger One'),
  ];
  assert.equal(new Set(different).size, different.length);
});

test('signs and dots that tell two dishes apart are kept, however they are written', () => {
  for (const [one, other] of [
    ['No. 1.5 Roll', 'No. 15 Roll'],
    ['No. 1.5 Roll', 'No. 1 5 Roll'],
    ['Burger+', 'Burger'],
    ['100% Burger', '100 Burger'],
  ] as const) {
    assert.notEqual(key(null, one), key(null, other), one);
  }
  assert.equal(key(null, 'Burger+'), key(null, 'burger plus'));
  assert.equal(key(null, 'No. 1.5 Roll'), key(null, 'no 1.5 roll'));
});

test('a country or year that is put after a dish in brackets makes no other dish', () => {
  for (const name of [
    'Big One (UK)',
    'Big One (2024)',
    'Big One (U.S. version)',
    'big one (Canada)',
    'Big One (Mexico)',
    'Big One (1999)',
  ]) {
    assert.equal(key(null, name), key(null, 'Big One'), name);
  }
  // Part of a name, or a word that can mean something else.
  for (const name of [
    '1955 Big One',
    'Big One 1955',
    'Big One (Turkey)',
    'Big One (GF)',
    'UK Big One',
  ]) {
    assert.notEqual(key(null, name), key(null, 'Big One'), name);
  }
  assert.equal(key(null, '(UK)'), '|uk');
});

test('a name in another script keeps its letters and their marks', () => {
  assert.notEqual(key(null, 'かき'), key(null, 'かぎ'));
  assert.notEqual(key(null, 'भेल पूरी'), key(null, 'भल पर'));
  assert.equal(key(null, 'か\u3099き'), key(null, 'がき'));
  assert.equal(key(null, '麻婆豆腐'), '|麻婆豆腐');
});

test('a dish is told by a name that is only an article or the maker’s own', () => {
  assert.equal(key(null, 'The'), '|the');
  assert.equal(key('Example', 'Example'), 'example|example');
});

test('a name with no letter or digit is no name', () => {
  assert.equal(key(null, '🍔'), undefined);
  assert.equal(key('Example', '!!'), undefined);
});

test('two forms of a maker’s name are told from two makers', () => {
  for (const [one, other, is_same] of [
    ['Example Joe’s', 'The EXAMPLE JOES®', true],
    ['Joe’s', 'Joe’s Sandwiches', true],
    ['Joe’s Sandwiches', 'Joes', true],
    ['Joe’s', 'Moe’s', false],
    ['Joe’s Sandwiches', 'Joe’s Burgers', false],
    ['Joe', 'Joe’s Sandwiches', false],
    ['A', 'A&W', false],
    ['A&W', 'The A&W', true],
    ['Joe', 'Joe Sandwiches', false],
    ['Joe’s', null, false],
    ['Joe’s', '!!', false],
  ] as const) {
    assert.equal(isLikelySameMaker(one, other), is_same, `${one}, ${other}`);
  }
});
