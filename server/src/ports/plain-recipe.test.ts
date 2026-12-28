import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recipeContentSchema, type RecipeContentInput } from '@forkthisrecipe/shared';

import { plainRecipe } from './plain-recipe.ts';
import { systemClock } from './system-clock.ts';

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
  ['Stir\u200d well\u200c, th\u200den \u200drest 🍲\u200d', 'Stir well, then rest 🍲'],
  ['Use [this pan](https://shop.example/a_(b)) for it', 'Use this pan for it'],
  ['Stir <<<<b>b>b>b>well', 'Stir well'],
  ['Stir \ud800well', 'Stir well'],
  ['Stir <b <i class="x">well', 'Stir <b well'],
  ['Stir <script <i class="x">well', 'Stir script well'],
  ['Use [this pan](#pan) for it', 'Use this pan for it'],
  ['Call [them](tel:123) or [see](data:x)', 'Call them or see'],
  ['Stir <B>well</B>', 'Stir well'],
  ['می\u200c خواهم', 'می خواهم'],
  ['Click java\u200dscript:alert(1) here', 'Click here'],
  ['Click java\ufe0fscript:alert(1) here', 'Click here'],
  ['Write to ada@example.ایر‌ان for more', 'Write to for more'],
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
  '* * *',
  'Mix [dry](flour: 200 g)',
  'Add [half](/2) of it',
  'Stop <!now',
  'Bring É.oven.com/pot to heat',
  '2 <cup> flour',
  // The joiners that some writing and some emoji are made with.
  'For the family 👨‍👩‍👧, 👩🏽‍🍳 and 🏳️‍🌈',
  'Serve with ❤️, ✔️ and 1️⃣',
  'می‌خواهم',
  'ක්‍රීම්',
  'क्‍ष',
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

test('a text that is not settled after five rounds is left out', () => {
  assert.equal(plainStep(`Stir ${'<'.repeat(5)}${'b>'.repeat(5)}well`), undefined);
});

const NESTED = `${'<'.repeat(330)}${'b>'.repeat(330)}${' '.repeat(1000)}x`;
/** Each is much of what one of the patterns begins with, and never ends as it has to. */
const UNFINISHED = {
  ...{ spaces: ' ', brackets: '[', 'links in Markdown': '[](#', 'names in brackets': '[](a.a.' },
  ...{ comments: '<!--', tags: '<a =', 'names of tags': '<a', 'equals signs': '=', dots: 'a.' },
  ...{ hyphens: '-', letters: 'a', 'at signs': 'a@', 'parts of addresses': 'a@.', 'www.': 'www.,' },
  ...{ schemes: 'a+', colons: 'a:/', brackets_in_brackets: '[](#()', points: '.' },
};
const LONGEST = Object.entries(UNFINISHED).map(
  ([name, part]) => [name, `x${part.repeat(2000)}`.slice(0, 1998) + 'x'] as const,
);

function fastestOf(tries: number, step: () => void): number {
  const durations_ms = Array.from({ length: tries }, () => {
    const started_at_ms = systemClock.now().getTime();
    step();
    return systemClock.now().getTime() - started_at_ms;
  });
  return Math.min(...durations_ms);
}

for (const [name, step] of [['nested tags', NESTED], ...LONGEST] as const) {
  test(`the longest recipe takes little time to be made plain: ${name}`, () => {
    for (const steps_count of [1, 8, 32]) {
      const steps = ['Heat.', ...Array.from({ length: steps_count }, () => step)];
      const content = recipe({ steps });
      // It takes some 10 ms. The fastest of five is not that of a machine that was busy.
      const duration_ms = fastestOf(5, () => assert.ok(plainRecipe(content)));
      assert.ok(duration_ms < 80, `${steps_count} steps took ${duration_ms} ms`);
    }
  });
}

test('a recipe longer than one is, or with a text longer than it may be, is none', () => {
  const steps = (count: number) => Array.from({ length: count }, () => 'a'.repeat(2000));
  assert.ok(plainRecipe(recipe({ steps: steps(32) })));
  assert.equal(plainRecipe(recipe({ steps: steps(33) })), undefined);
  // It would be short enough once its link is taken out.
  const long = `Heat. https://a.example/${'a'.repeat(2000)}`;
  assert.equal(plainRecipe({ ...recipe(), steps: [long] }), undefined);
});
