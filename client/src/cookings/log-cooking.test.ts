import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  DESKTOP_WIDTH,
  offline,
  openScreen,
  OPENED_AT_MS,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { LogCookingScreen } from './index.ts';

async function openLogging(prepare: (server: ReturnType<typeof smallServer>) => void = () => {}) {
  const server = smallServer();
  prepare(server);
  const { id: recipe_id, version_id } = server.box.seedRecipe();
  const opening = { token: 'token-1', server, params: { recipe_id } };
  const screen = await openScreen(createElement(LogCookingScreen), opening);
  return { server, recipe_id, version_id, ...screen };
}

test('a cooking needs a verdict, and is logged now with the version on the screen', async () => {
  const { text, press, server, version_id } = await openLogging();
  await press('Save');
  assert.ok(text().includes('Choose how it was.'));
  assert.deepEqual(server.writes(), []);

  await press('Never again');
  await press('Save');
  const [{ body } = {}] = server.writes();
  assert.deepEqual(
    { ...(body as object), id: undefined },
    {
      id: undefined,
      version_id,
      cooked_at_ms: OPENED_AT_MS,
      utc_offset_mins: 0,
      verdict: 'never_again',
      change_note: null,
      next_time_note: null,
    },
  );
  assert.ok(text().includes('Saved') && text().includes('Verdict: Never again.'));
});

test('a change becomes our version, and its summary is shown', async () => {
  const { text, type, press, links, server, recipe_id } = await openLogging();
  assert.ok(text().includes('uses one import from your allowance'));
  assert.ok(text().includes('3 of 5'));
  await press('Make again');
  await type('What did you change?', 'Half the sugar');
  await type('What will you try next time?', 'Brown butter');
  await press('Save');
  assert.ok(text().includes('Version 2 is now our version.'));
  assert.ok(text().includes('What is different Half the sugar'));
  assert.ok(text().includes('on top of the recipe'));
  const version_id = server.box.recipes[0]?.current_version_id;
  assert.ok(links().some(({ href }) => href === `/recipes/${recipe_id}/versions/${version_id}`));
});

for (const version_outcome of [
  ...['no_change_found', 'ai_not_set_up', 'out_of_allowance'],
  ...['too_many_attempts', 'ai_failed', 'already_logged'],
]) {
  test(`a cooking saved without a version (${version_outcome}) says why, and keeps the words`, async () => {
    const message = `The cooking is saved. Why: ${version_outcome}.`;
    const { text, type, press, links, recipe_id } = await openLogging(({ box }) => {
      box.rewrite = async () => ({ version_outcome, message });
    });
    await press('Make again');
    await type('What did you change?', 'Half the sugar');
    await press('Save');
    assert.ok(text().includes(message) && text().includes('Half the sugar'));
    assert.ok(!text().includes('is now our version'));
    assert.ok(links().some(({ href }) => href === `/recipes/${recipe_id}/edit`));
  });
}

test('a failure keeps what was typed, and trying again sends the same id', async () => {
  const { text, type, press, field, server } = await openLogging();
  await press('It was fine');
  await type('What did you change?', 'Half the sugar');
  server.failure = offline;
  await press('Save');
  assert.ok(text().includes('cannot be reached'));
  assert.equal(field('What did you change?').value, 'Half the sugar');
  server.failure = undefined;
  await press('Save');
  const [first, second] = server.writes();
  assert.deepEqual(first?.body, second?.body);
});

test('a note that is too long is not cut, but said', async () => {
  const { text, type, press, field, server } = await openLogging();
  await press('It was fine');
  await type('What will you try next time?', 'x'.repeat(2003));
  await press('Save');
  assert.ok(text().includes('What to try next time is 3 characters too long.'));
  assert.equal(field('What will you try next time?').value?.length, 2003);
  assert.deepEqual(server.writes(), []);
});

test('another day is taken at noon, and one that is not a day or yet to come is refused', async () => {
  const { text, type, press, field, server } = await openLogging();
  assert.equal(field('When').value, '2026-01-02');
  await press('Make again');
  for (const [day, words] of [
    ['last week', 'Write the day like 2026-01-31.'],
    ['2026-01-03', 'That day is yet to come.'],
  ] as const) {
    await type('When', day);
    await press('Save');
    assert.ok(text().includes(words));
  }
  await type('When', '2025-12-30');
  await press('Save');
  assert.equal(server.box.cookings[0]?.cooked_at_ms, Date.parse('2025-12-30T12:00:00Z'));
});

test('the version logged is the one the screen opened with', async () => {
  const { text, press, passTime, server, recipe_id, version_id } = await openLogging();
  server.box.seedVersion(recipe_id, 'Made by somebody else meanwhile');
  await passTime(30_000);
  assert.ok(text().includes('Pancakes, version 1'));
  await press('Make again');
  await press('Save');
  assert.equal(server.box.cookings[0]?.version_id, version_id);
});

test('the change note says that Google’s AI reads it', async () => {
  const { text } = await openLogging();
  assert.ok(text().includes('Google’s Gemini AI reads this note and the recipe.'));
});

test('a wide window puts the fields in pairs, and keeps what was typed on a phone', async () => {
  const { type, press, field, hasRow, text, resize } = await openLogging();
  await type('What did you change?', 'Half the sugar');
  await press('It was fine');
  const phone_text = text();
  assert.ok(!hasRow('How was it?', 'When'));

  await resize(DESKTOP_WIDTH);
  assert.ok(hasRow('How was it?', 'When'));
  assert.ok(hasRow('What did you change?', 'What will you try next time?'));
  assert.equal(text(), phone_text);
  assert.equal(field('What did you change?').value, 'Half the sugar');
  await press('Save');
  assert.ok(text().includes('Verdict: It was fine.'));
});

test('the arrows choose how it was, one after another, and the focus stays on the row', async () => {
  const server = smallServer();
  const { id: recipe_id } = server.box.seedRecipe();
  const { focus, sendKey, focusedLabel, radios } = await openScreen(
    createElement(LogCookingScreen),
    { token: 'token-1', server, params: { recipe_id }, browser: smallBrowser() },
  );
  focus('Make again');
  for (const verdict of ['It was fine', 'Never again']) {
    await sendKey({ key: 'ArrowDown' });
    assert.equal(focusedLabel(), verdict);
    assert.ok(radios().some(({ label, is_chosen }) => label === verdict && is_chosen));
  }
});
