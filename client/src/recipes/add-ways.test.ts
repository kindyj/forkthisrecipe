import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { openScreen, smallBrowser, smallServer } from '../testing/index.ts';
import { AddRecipeScreen } from './index.ts';

const WAYS = ['Paste a link', 'Paste text', 'Use pictures', 'Name a dish', 'Type it in'];

async function openAdding() {
  const screen = await openScreen(createElement(AddRecipeScreen), {
    ...{ token: 'token-1', server: smallServer(), browser: smallBrowser() },
  });
  const chosenWay = () =>
    screen.radios().flatMap(({ label, is_chosen }) => (is_chosen ? [label] : []));
  return { ...screen, chosenWay };
}

for (const [key, order] of [
  ['ArrowDown', [...WAYS.slice(1), ...WAYS.slice(0, 2)]],
  ['ArrowUp', [...WAYS.toReversed(), 'Type it in']],
] as const) {
  test(`${key} goes through every way, and the focus stays on the chosen one`, async () => {
    const { focus, sendKey, focusedLabel, chosenWay } = await openAdding();
    focus('Paste a link');
    for (const way of order) {
      await sendKey({ key });
      assert.deepEqual(chosenWay(), [way]);
      assert.equal(focusedLabel(), way);
    }
  });
}

test('what was wrong with a typed recipe is gone after looking at another way', async () => {
  const { focus, sendKey, press, text } = await openAdding();
  focus('Paste a link');
  await sendKey({ key: 'ArrowUp' });
  await press('Next: check the ingredients');
  const problem = 'Give the recipe a title.';
  assert.ok(text().includes(problem), text());
  await sendKey({ key: 'ArrowDown' });
  await sendKey({ key: 'ArrowUp' });
  assert.ok(!text().includes(problem), text());
});
