import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dishKey } from './dish-names.ts';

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

test('a name in another script keeps its letters and their marks', () => {
  assert.notEqual(key(null, 'かき'), key(null, 'かぎ'));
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
