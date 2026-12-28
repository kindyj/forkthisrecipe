import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { holdAnswers, openScreen, refusal, smallServer } from '../testing/index.ts';
import { RecipeScreen } from './index.ts';

test('“Keep it” takes no press while the removal is out, and a refusal is shown', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe();
  const held = holdAnswers(server, 'DELETE');
  const opening = { token: 'token-1', server, params: { recipe_id: id } };
  const { text, press, isDisabled, catchUp, visited } = await openScreen(
    createElement(RecipeScreen),
    opening,
  );
  await press('Remove from our box');
  assert.ok(!isDisabled('Keep it'));
  await press('Remove it for good');
  assert.ok(isDisabled('Keep it'));

  server.failure = () => refusal(500, 'Something broke.');
  held.letGo();
  await catchUp();
  assert.ok(text().includes('Something broke.'));
  assert.ok(!isDisabled('Keep it'));
  assert.deepEqual(visited, []);
});
