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
  ['See shop.com/soup or a.b.shop.co.uk/', 'See or'],
  ['See (shop.com/soup)', 'See ()'],
  ['See https://a.example/x, www.b.example!', 'See,!'],
  ['Write to ada@example.test for more', 'Write to for more'],
  ['Write to mailto:ada for more', 'Write to for more'],
  ['Click javascript:alert(1) here', 'Click here'],
  ['Use [this pan](https://shop.example/pan) for it', 'Use this pan for it'],
  ['Use [this pan](shop.example "A pan") for it', 'Use this pan for it'],
  ['Use [this pan](/pan) for it', 'Use this pan for it'],
  ['Use ![a pan](//shop.example/pan.png) for it', 'Use a pan for it'],
  ['Stir <a href="//shop.example" onclick="x()">well</a>.<br/>', 'Stir well.'],
  ['Stir<!-- hidden --> well <script>x</script>', 'Stir well x'],
  ['Stir<!-- hidden\nand more --> well', 'Stir well'],
  ['Stir <<b>i>well</<b>i>', 'Stir well'],
  ['Stir <script async>well</script >', 'Stir well'],
  ['Stir <script src=x well <!-- and rest', 'Stir script src=x well -- and rest'],
  // What shows nothing goes first, so that it hides nothing.
  ['Stir <\ue000script src=x>well', 'Stir well'],
  ['Click java\ue000script:alert(1) here', 'Click here'],
  ['Click java\u200bscript:alert(1) here', 'Click here'],
  ['Click java\u0000script:alert(1) here', 'Click here'],
  ['Stir \u202ewell\u2066', 'Stir well'],
  // Nor does taking one thing out make another.
  ['Click javahttps://a.example/x.script:alert(1) here', 'Click here'],
] as const) {
  test(`without links and markup: ${JSON.stringify(written)}`, () => {
    assert.equal(plainStep(written), plain);
  });
}

for (const ending of ['com', 'net', 'org', 'info', 'io', 'app', 'shop', 'co', 'co.uk']) {
  test(`an address that ends in .${ending} is one when a path follows`, () => {
    assert.equal(plainStep(`See shop.${ending}/a, then stir`), 'See, then stir');
    assert.equal(plainStep(`Stir the milk.${ending} slowly`), `Stir the milk.${ending} slowly`);
  });
}

for (const text of [
  'Fry at 180°C for 1.5 min.Then rest.',
  'Keep it at < 5 °C and > 0 °C.',
  'Temp <-18 °C freezer',
  'Cook until <165F, then until >180F -->',
  'Set to <medium heat, then raise to >high',
  'Stop if it is <x and the pan >y',
  'Cook <a minute, then >b',
  '1/2 cup [see note], 1/4 cup',
  '1 cup [8 oz](227 g) cheese',
  '1 cup [half](1/2) cheese',
  'Mix (e.g. by hand), ratio 3:1.',
  'Add flour, salt etc.\n\n\tRest.',
  'Serve c.1 hour later',
  'Stir in the milk.Info: warm',
  'Then add oil.Info below',
  'Chill 1hr.IO',
  'Stir in the milk.App/oven on',
  'Use Dr. Pepper, A.1. sauce, J.J.Net or Dr.Oetker',
  'Bring crème.com/pot to heat',
  'See shop.community/a',
]) {
  test(`stays as it is: ${JSON.stringify(text)}`, () => {
    assert.equal(plainStep(text), text);
  });
}

test('a text of which only marks are left is none', () => {
  assert.equal(plainRecipe(recipe({ notes: '(https://a.example/x).' }))?.notes, null);
  assert.equal(plainRecipe(recipe({ notes: '<b>!</b>' }))?.notes, null);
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
