import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PANCAKES } from '../testing/index.ts';
import { draftOf, EMPTY_DRAFT, readContent, readIngredients } from './draft.ts';

const TYPED = {
  ...EMPTY_DRAFT,
  title: ' Toast ',
  ingredients_text: '2 slices bread\n\nbutter',
  steps_text: '1. Toast it.\n2) Butter it.\n- Eat it at 1.5 bites a second.',
};

test('a typed recipe is read a line at a time, without the numbers of its steps', () => {
  const content = readContent(TYPED, readIngredients(TYPED));
  assert.equal(content.title, 'Toast');
  assert.deepEqual(
    content.ingredients.map(({ quantity_text, name }) => [quantity_text, name]),
    [
      ['2 slices', 'bread'],
      ['', 'butter'],
    ],
  );
  assert.deepEqual(content.steps, ['Toast it.', 'Butter it.', 'Eat it at 1.5 bites a second.']);
  assert.equal(content.prep_mins, null);
  assert.equal(content.notes, null);
});

test('a recipe that is opened to be changed and left alone reads back the same', () => {
  const draft = draftOf(PANCAKES);
  assert.deepEqual(readContent(draft, readIngredients(draft)), PANCAKES);
});

for (const [change, words] of [
  [{ title: ' ' }, /a title/],
  [{ ingredients_text: '\n' }, /one ingredient/],
  [{ steps_text: '' }, /one step/],
  [{ title: 'x'.repeat(201) }, /title is too long/],
  [{ steps_text: `Fine.\n${'x'.repeat(2001)}` }, /Step 2 is too long/],
  [{ steps_text: 'Stir.\n'.repeat(201) }, /200 steps/],
  [{ prep_mins_text: 'an hour' }, /preparation time as a number of minutes/],
  [{ notes: 'x'.repeat(2001) }, /notes are too long/],
] as const) {
  test(`says ${words} before the ingredients are checked`, () => {
    assert.throws(() => readIngredients({ ...TYPED, ...change }), { message: words });
  });
}

test('names the ingredient that is not right', () => {
  const bread = { quantity_text: '2 slices', name: 'bread', note: null };
  assert.throws(() => readContent(TYPED, [bread, { ...bread, name: ' ' }]), {
    message: /Ingredient 2 needs a name/,
  });
  assert.throws(() => readContent(TYPED, [{ ...bread, quantity_text: 'x'.repeat(101) }]), {
    message: /amount of ingredient 1/,
  });
});
