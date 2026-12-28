import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Recipe } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { ShownError } from '../ui/index.ts';
import { openScreen } from '../testing/index.ts';
import { SaveButton } from './index.ts';

const LABEL = 'Save to my recipe box';

/** The button of a page, whose saving a test ends when it wants to. */
async function openSaving(token?: string) {
  const ids: string[] = [];
  const ends: { save: () => void; fail: () => void }[] = [];
  const save = (id: string) => {
    ids.push(id);
    return new Promise<Recipe>((resolve, reject) => {
      ends.push({
        save: () => resolve({ id } as Recipe),
        fail: () => reject(new ShownError('It was not saved.')),
      });
    });
  };
  const button = createElement(SaveButton, {
    ...{ saved_key: 'key', save, rememberWanted: async () => undefined },
  });
  return { ids, ends, ...(await openScreen(button, token === undefined ? {} : { token })) };
}

test('it says that it is saving, then what went wrong, and tries again with the same id', async () => {
  const { ids, ends, press, text, isDisabled, catchUp, visited } = await openSaving('token-1');
  assert.ok(!text().includes('Saving…'));
  await press(LABEL);
  assert.ok(text().includes('Saving…') && isDisabled(LABEL));
  ends[0]?.fail();
  await catchUp();
  assert.ok(text().includes('It was not saved.') && !text().includes('Saving…'));
  assert.deepEqual(visited, []);

  await press(LABEL);
  assert.ok(!text().includes('It was not saved.'));
  ends[1]?.save();
  await catchUp();
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.deepEqual(visited, [`push /recipes/${ids[0]}`]);
});

test('a recipe that is saved when the page was left does not open', async () => {
  const { ends, press } = await openSaving('token-1');
  await press(LABEL);
  const { visited, catchUp } = await openScreen(createElement('p'));
  ends[0]?.save();
  await catchUp();
  assert.deepEqual(visited, []);
});

test('a visitor is told of the account it takes', async () => {
  const { text } = await openSaving();
  assert.ok(text().includes('You need a free account. We bring you back here afterwards.'));
});
