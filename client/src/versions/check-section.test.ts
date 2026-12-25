import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { VersionFindings } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import {
  DESKTOP_WIDTH,
  offline,
  openScreen,
  PHONE_WIDTH,
  refusal,
  smallServer,
} from '../testing/index.ts';
import { VersionScreen } from './index.ts';

const DRY: VersionFindings = {
  summary: 'The batter is too dry.',
  findings: [
    {
      kind: 'proportion',
      text: 'There is twice the flour and no more milk.',
      step_number: 1,
      ingredient_name: 'flour',
    },
    {
      kind: 'food_safety',
      text: 'The chicken needs longer.',
      step_number: null,
      ingredient_name: null,
    },
  ],
};
const NOT_ADVICE =
  'These are suggestions from an AI, not advice. It can be wrong or miss a problem.';

async function openVersion() {
  const server = smallServer();
  const { id: recipe_id, version_id } = server.box.seedRecipe();
  const open = () =>
    openScreen(createElement(VersionScreen), {
      ...{ token: 'token-1', server, params: { recipe_id, version_id } },
    });
  return { server, open, ...(await open()) };
}

test('nothing is checked before the press, which says who reads it and what it uses', async () => {
  const { text, server } = await openVersion();
  assert.ok(
    text().includes('Google’s Gemini AI reads this version, and an earlier one if there is one,'),
  );
  assert.ok(text().includes('uses one import from your allowance'));
  assert.ok(text().includes('3 of 5'));
  assert.ok(!text().includes(NOT_ADVICE) && !text().includes('Checked'));
  assert.deepEqual(server.writes(), []);
});

test('a check shows what was found, and is there without paying when opened again', async () => {
  const { server, open, text, press } = await openVersion();
  server.box.check = async () => {
    server.box.allowance.uses_left = 2;
    return DRY;
  };
  await press('Check this version');

  const shown = [
    'The batter is too dry.',
    'Amounts · step 1 · flour There is twice the flour and no more milk.',
    'Food safety The chicken needs longer.',
    'Checked January 2, 2026 at 3:10 AM.',
    NOT_ADVICE,
  ];
  for (const words of shown) assert.ok(text().includes(words), `${words} in ${text()}`);
  assert.ok(!text().includes('Nothing found.'));
  assert.ok(text().includes('2 of 5'));

  const again = await open();
  for (const words of shown) assert.ok(again.text().includes(words), words);
  assert.equal(server.writes().length, 1);
});

test('checking again replaces what was found, and nothing found says so', async () => {
  const { server, text, press } = await openVersion();
  server.box.check = async () => DRY;
  await press('Check this version');
  server.box.check = async () => ({ summary: 'It holds together.', findings: [] });
  await press('Check this version again');
  assert.ok(text().includes('Nothing found.') && text().includes('It holds together.'));
  assert.ok(text().includes(NOT_ADVICE) && !text().includes('too dry'));
});

test('while the AI reads, the screen says so and a second press sends nothing', async () => {
  const { server, text, press, catchUp } = await openVersion();
  let letGo = (_found: VersionFindings) => {};
  server.box.check = () => new Promise((resolve) => (letGo = resolve));
  await press('Check this version');
  assert.ok(text().includes('Checking this version. This can take a minute.'));
  await press('Check this version');
  assert.equal(server.writes().length, 1);
  letGo(DRY);
  await catchUp();
  assert.ok(text().includes('too dry') && !text().includes('Checking this version.'));
});

test('a refusal is shown in its own words, and the last check stays', async () => {
  const { server, text, press } = await openVersion();
  server.box.check = async () => DRY;
  await press('Check this version');
  const words = 'You have used your 5 AI uses for this month. More are available from 2026-02-01.';
  server.box.check = async () => refusal(429, words);
  await press('Check this version again');
  assert.ok(text().includes(words) && text().includes('too dry'));
  server.failure = offline;
  await press('Check this version again');
  assert.ok(text().includes('cannot be reached') && text().includes('too dry'));
});

test('a check that failed after it was paid for shows what is left of the allowance', async () => {
  const { server, text, press } = await openVersion();
  server.box.check = async () => {
    server.box.allowance.uses_left = 2;
    return refusal(503, 'The AI could not check this version just now. Try again later.');
  };
  await press('Check this version');
  assert.ok(text().includes('could not check this version just now'));
  assert.ok(text().includes('2 of 5') && !text().includes('3 of 5'));
});

test('on the version’s own screen it is below the steps at both widths, and stays put', async () => {
  const { server, text, press, rowOf, resize } = await openVersion();
  assert.match(text(), /Steps .*Check by AI .*Check this version Back to the recipe/);
  server.box.check = async () => refusal(503, 'Try again later.');
  await press('Check this version');

  await resize(DESKTOP_WIDTH);
  const [ingredients, steps] = rowOf('Ingredients', 'Steps') ?? [];
  assert.match(steps ?? '', /Check by AI .*Try again later\. Check this version$/);
  assert.ok(ingredients && !ingredients.includes('Check by AI'));

  await resize(PHONE_WIDTH);
  assert.ok(text().includes('Try again later.') && rowOf('Ingredients', 'Steps') === undefined);
});
