import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { holdAnswers, OPENED_AT_MS, openScreen, refusal, smallServer } from '../testing/index.ts';
import { CookingListScreen } from './index.ts';

async function openList(server = smallServer()) {
  const { id: recipe_id } = server.box.seedRecipe();
  const cooking = server.box.seedCooking(recipe_id, {
    ...{ verdict: 'fine', change_note: 'Half the sugar', next_time_note: 'Brown butter' },
    next_time_state: 'dismissed',
  });
  const opening = { token: 'token-1', server, params: { recipe_id } };
  return { server, cooking, ...(await openScreen(createElement(CookingListScreen), opening)) };
}

test('the history has the day, the verdict, both notes and what became of the second', async () => {
  const { text } = await openList();
  for (const words of [
    ...['It was fine · January 2, 2026', 'Version 1', 'You changed: Half the sugar'],
    'Next time: Brown butter (dismissed)',
  ]) {
    assert.ok(text().includes(words), words);
  }
});

test('a cooking is edited in place, and a day left alone keeps its time', async () => {
  const { text, type, press, server, cooking } = await openList();
  await press('Edit the cooking of January 2, 2026');
  assert.ok(text().includes('makes no new version'));
  assert.ok(!text().includes('Gemini'), 'an edited note is not sent to the AI');
  await press('Never again');
  await type('What did you change?', '');
  await press('Save');
  assert.deepEqual(server.writes()[0]?.body, {
    cooked_at_ms: OPENED_AT_MS,
    utc_offset_mins: 0,
    verdict: 'never_again',
    change_note: null,
    next_time_note: 'Brown butter',
  });
  assert.equal(cooking.verdict, 'never_again');
  assert.ok(text().includes('Never again · January 2, 2026'));
  assert.ok(!text().includes('You changed'));
});

test('a cooking is deleted only after a second press', async () => {
  const { text, press, server } = await openList();
  await press('Delete the cooking of January 2, 2026');
  assert.deepEqual(server.writes(), []);
  await press('Delete it for good');
  assert.deepEqual(server.box.cookings, []);
  assert.ok(text().includes('You have not cooked this yet.'));
});

test('“Keep it” takes no press while the deletion is out, and a refusal is shown', async () => {
  const server = smallServer();
  const held = holdAnswers(server, 'DELETE');
  const { text, press, isDisabled, catchUp } = await openList(server);
  await press('Delete the cooking of January 2, 2026');
  assert.ok(!isDisabled('Keep it'));
  await press('Delete it for good');
  assert.ok(isDisabled('Keep it'));

  server.failure = () => refusal(500, 'Something broke.');
  held.letGo();
  await catchUp();
  assert.ok(text().includes('Something broke.'));
  assert.ok(text().includes('Delete this cooking?'));
  assert.ok(!isDisabled('Keep it'));
});

test('a refused deletion is forgotten when the question closes', async () => {
  const { text, press, server } = await openList();
  await press('Delete the cooking of January 2, 2026');
  server.failure = () => refusal(500, 'Something broke.');
  await press('Delete it for good');
  assert.ok(text().includes('Something broke.'));

  await press('Keep it');
  await press('Delete the cooking of January 2, 2026');
  assert.ok(text().includes('Delete this cooking?'));
  assert.ok(!text().includes('Something broke.'));
});

test('“Cancel” takes no press while the edit is out, and a refusal leaves the form open', async () => {
  const server = smallServer();
  const held = holdAnswers(server, 'PATCH');
  const { text, press, isDisabled, catchUp } = await openList(server);
  await press('Edit the cooking of January 2, 2026');
  assert.ok(!isDisabled('Cancel'));
  await press('Save');
  assert.ok(isDisabled('Cancel'));

  server.failure = () => refusal(500, 'Something broke.');
  held.letGo();
  await catchUp();
  assert.ok(text().includes('Something broke.'));
  assert.ok(text().includes('makes no new version'));
  assert.ok(!isDisabled('Cancel'));
});
