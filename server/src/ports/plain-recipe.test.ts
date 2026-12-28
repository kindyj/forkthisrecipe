import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recipeContentSchema, type RecipeContentInput } from '@forkthisrecipe/shared';

import { plainRecipe } from './plain-recipe.ts';

const recipe = (fields: Partial<RecipeContentInput> = {}) =>
  recipeContentSchema.parse({
    ...{ title: 'Soup', ingredients: [{ quantity_text: '1 l', name: 'stock' }], steps: ['Heat.'] },
    ...fields,
  });
const plainStep = (step: string) => plainRecipe(recipe({ steps: ['Heat.', step] }))?.steps[1];

for (const [written, plain] of [
  ['Buy it at https://shop.example/a?b=1#c now.', 'Buy it at now.'],
  ['Buy it at HTTP://shop.example now', 'Buy it at now'],
  ['See www.shop.example/soup, then stir.', 'See, then stir.'],
  ['See shop.com/soup or shop.co.uk', 'See or'],
  ['Write to ada@example.test for more', 'Write to for more'],
  ['Use [this pan](https://shop.example/pan) for it', 'Use this pan for it'],
  ['Use ![a pan](//shop.example/pan.png) for it', 'Use a pan for it'],
  ['Stir <a href="//shop.example" onclick="x()">well</a>.<br/>', 'Stir well.'],
  ['Stir<!-- hidden --> well <script>x</script>', 'Stir well x'],
  ['Stir <<b>i>well</<b>i>', 'Stir well'],
  ['Stir <script src=x well <!-- and rest', 'Stir script src=x well -- and rest'],
  ['Click javascript:alert(1) here', 'Click here'],
] as const) {
  test(`without links and markup: ${written}`, () => {
    assert.equal(plainStep(written), plain);
  });
}

test('everything else that a recipe says stays as it is', () => {
  for (const text of [
    ...[
      'Fry at 180°C for 1.5 min.Then rest.',
      'Keep it at < 5 °C and > 0 °C.',
      '1/2 cup [see note]',
    ],
    ...['Mix (e.g. by hand), ratio 3:1.', 'Add flour, salt etc.\n\nRest.', 'Serve c.1 hour later'],
  ]) {
    assert.equal(plainStep(text), text);
  }
});

test('every text of a recipe is made plain, and one with nothing left is left out', () => {
  const link = 'https://a.example';
  const content = plainRecipe(
    recipe({
      ...{ title: `Soup ${link}`, description: link, servings_text: `4 ${link}` },
      ...{ notes: `Good. ${link}`, steps: [link, 'Heat.'] },
      ingredients: [
        { quantity_text: `1 l ${link}`, name: `stock ${link}`, note: `warm ${link}` },
        { quantity_text: '', name: link },
      ],
    }),
  );
  assert.deepEqual(
    content,
    recipe({
      ...{ servings_text: '4', notes: 'Good.' },
      ingredients: [{ quantity_text: '1 l', name: 'stock', note: 'warm' }],
    }),
  );
});

test('a recipe with no title, ingredient or step left is none', () => {
  const link = 'https://a.example';
  assert.equal(plainRecipe(recipe({ title: link })), undefined);
  assert.equal(plainRecipe(recipe({ steps: [link] })), undefined);
  assert.equal(plainRecipe(recipe({ ingredients: [{ name: link }] })), undefined);
});
