import assert from 'node:assert/strict';
import { test } from 'node:test';

import { splitIngredientLine, splitIngredients, writeIngredientLine } from './ingredient-lines.ts';

for (const [line, quantity_text, name, note = null] of [
  ['2 cups flour', '2 cups', 'flour'],
  ['200g flour', '200g', 'flour'],
  ['200 g flour', '200 g', 'flour'],
  ['1 1/2 tsp. baking powder', '1 1/2 tsp.', 'baking powder'],
  ['1½ cups milk', '1½ cups', 'milk'],
  ['½ onion', '½', 'onion'],
  ['0.5 l stock', '0.5 l', 'stock'],
  ['2-3 cloves garlic', '2-3 cloves', 'garlic'],
  ['2 to 3 carrots', '2 to 3', 'carrots'],
  ['a pinch of salt', '', 'a pinch of salt'],
  ['1 pinch of salt', '1 pinch', 'salt'],
  ['3 eggs', '3', 'eggs'],
  ['1 large egg', '1', 'large egg'],
  ['2 lemons', '2', 'lemons'],
  ['1 can tomatoes (400 g)', '1 can', 'tomatoes', '400 g'],
  ['2 cloves', '2', 'cloves'],
  ['salt', '', 'salt'],
  ['salt (to taste)', '', 'salt', 'to taste'],
  ['2-inch piece of ginger', '', '2-inch piece of ginger'],
  ['7up', '', '7up'],
  ['12', '', '12'],
] as const) {
  test(`"${line}" is "${quantity_text}" of "${name}"`, () => {
    assert.deepEqual(splitIngredientLine(line), { quantity_text, name, note });
  });
}

test('blank lines are left out, and an unchanged line keeps how it was split', () => {
  const known = { quantity_text: 'two big', name: 'eggs', note: 'beaten' };
  assert.equal(writeIngredientLine(known), 'two big eggs (beaten)');
  assert.deepEqual(splitIngredients('two big  eggs (beaten)\n\n 1 cup milk ', [known]), [
    known,
    { quantity_text: '1 cup', name: 'milk', note: null },
  ]);
});
