import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recipeContentSchema } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { DESKTOP_WIDTH, openScreen, PHONE_WIDTH } from '../testing/index.ts';
import { RecipeText } from './index.ts';

/** A made-up address with no space in it. An ingredient's name holds no more than 200 characters. */
const long_word = (length: number) => 'https://example.com/'.padEnd(length, 'pancakes');
const long_name = long_word(200);
const long_step = long_word(300);
const content = recipeContentSchema.parse({
  title: 'Pancakes',
  ingredients: [{ name: long_name }],
  steps: [long_step],
});

for (const window_width of [PHONE_WIDTH, DESKTOP_WIDTH]) {
  test(`a long word wraps inside its column at ${window_width} px`, async () => {
    const { isStyled } = await openScreen(createElement(RecipeText, { content }), {
      window_width,
    });
    // A box beside another is as wide as its longest word unless it may be narrower, and only a
    // box that is narrower than a word breaks it.
    for (const words of [long_step, long_name]) {
      assert.ok(isStyled(words, 'min-width', '0px'), 'it may be narrower than the word');
      assert.ok(isStyled(words, 'word-wrap', 'break-word'), 'the word may break');
    }
  });
}
