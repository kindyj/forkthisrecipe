import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ReportMistakeReply, Source } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { RecipeScreen } from '../recipes/index.ts';
import { BIG_ONE, openScreen, refusal, smallServer, VIDEO } from '../testing/index.ts';
import { ReportMistakeScreen } from './index.ts';

async function openReport(source: Source | null = structuredClone(VIDEO)) {
  const server = smallServer();
  const { id: recipe_id } = server.box.seedRecipe(undefined, source);
  if (source) server.box.sources.push(source);
  const opening = { token: 'token-1', server, params: { recipe_id } };
  const screen = await openScreen(createElement(ReportMistakeScreen), opening);
  return { server, recipe_id, opening, ...screen };
}

test('a missing ingredient is reported with its amount, and the answer is shown', async () => {
  const { server, recipe_id, text, press, type } = await openReport();
  await press('An ingredient is missing');
  await type('Missing ingredient', ' eggs ');
  await type('Its amount', '2');
  await press('Send report');

  const [sent] = server.writes();
  assert.equal(sent?.url, `https://example.test/api/recipes/${recipe_id}/mistake-reports`);
  const { mistake } = sent?.body as { mistake: unknown };
  assert.deepEqual(mistake, {
    ...{ kind: 'missed_ingredient', ingredient_name: 'eggs', quantity_text: '2' },
  });
  assert.ok(text().includes('Your own recipe is corrected. The shared recipe is corrected too.'));
});

test('a wrong amount is reported for an ingredient of the shared recipe', async () => {
  const { server, press, type } = await openReport();
  await press('An amount is wrong');
  await press('flour: 200 g');
  await type('Right amount', '300 g');
  await press('Send report');
  const { mistake } = server.writes()[0]?.body as { mistake: unknown };
  assert.deepEqual(mistake, {
    ...{ kind: 'wrong_amount', ingredient_name: 'flour' },
    ...{ read_quantity_text: '200 g', quantity_text: '300 g' },
  });
});

test('before anything is sent it says who reads it, what it uses and what is shown', async () => {
  const { server, text } = await openReport();
  for (const words of [
    'Google’s Gemini AI then reads the original again.',
    'The page can then show the words you type here, without your name.',
    'If the AI does not find the mistake, this uses one import from your allowance.',
    '3 of 5',
  ]) {
    assert.ok(text().includes(words), `${words} in ${text()}`);
  }
  assert.deepEqual(server.writes(), []);
});

test('a report with something missing says what, and is not sent', async () => {
  const { server, text, press, type } = await openReport();
  await press('Send report');
  assert.ok(text().includes('Choose what is wrong.'));
  await press('An ingredient is missing');
  await press('Send report');
  assert.ok(text().includes('Say which ingredient was missed.'));
  await type('Missing ingredient', 'a'.repeat(201));
  await press('Send report');
  assert.ok(text().includes('The ingredient is too long.'));
  await press('An amount is wrong');
  await press('Send report');
  assert.ok(text().includes('Choose the ingredient whose amount is wrong.'));
  await press('salt: no amount');
  await press('Send report');
  assert.ok(text().includes('Give the right amount.'));
  await type('Right amount', '1'.repeat(101));
  await press('Send report');
  assert.ok(text().includes('The amount is too long.'));
  assert.deepEqual(server.writes(), []);
});

test('while the AI reads the screen says so, and a second press sends nothing', async () => {
  const { server, text, press, type, catchUp } = await openReport();
  let letGo = (_reported: Omit<ReportMistakeReply, 'recipe'>) => {};
  server.box.report = () => new Promise((resolve) => (letGo = resolve));
  await press('An ingredient is missing');
  await type('Missing ingredient', 'eggs');
  await press('Send report');
  assert.ok(text().includes('Reading the original again. This can take a minute.'));
  await press('Send report');
  assert.equal(server.writes().length, 1);
  letGo({ outcome: 'not_confirmed', message: 'It did not bear this out.' });
  await catchUp();
  assert.ok(text().includes('It did not bear this out.'));
});

test('a refusal is shown, what was typed stays, and it is sent again under one id', async () => {
  const { server, text, press, type } = await openReport();
  const { report } = server.box;
  server.box.report = async () => refusal(429, 'You have used your 5 imports for this month.');
  await press('An ingredient is missing');
  await type('Missing ingredient', 'eggs');
  await press('Send report');
  assert.ok(text().includes('You have used your 5 imports for this month.'));
  server.box.report = report;
  await press('Send report');
  assert.ok(text().includes('The shared recipe is corrected too.'));
  const [first, second] = server.writes().map(({ body }) => body);
  assert.deepEqual(first, second);
});

test('a recipe with no shared one to correct has no form, and no way to it', async () => {
  for (const source of [null, { ...VIDEO, is_hidden: true }]) {
    const { opening, text, hasButton } = await openReport(source);
    assert.ok(text().includes('There is no shared recipe to correct here.'));
    assert.ok(!hasButton('Send report'));
    const { links } = await openScreen(createElement(RecipeScreen), opening);
    assert.ok(!links().some(({ label }) => label === 'Report a mistake'));
  }
  const { opening, recipe_id } = await openReport();
  const { links } = await openScreen(createElement(RecipeScreen), opening);
  const link = links().find(({ label }) => label === 'Report a mistake');
  assert.equal(link?.href, `/recipes/${recipe_id}/report-mistake`);
});

test('a recipe from pictures or a recreation has no way to a report', async () => {
  for (const { origin, shown } of [
    { origin: { where_from: 'A book' }, shown: 'A book' },
    { origin: { recreation: BIG_ONE }, shown: BIG_ONE.dish_name },
  ]) {
    const { server, opening } = await openReport(null);
    Object.assign(server.box.recipes[0] ?? {}, origin);
    const recipe_screen = await openScreen(createElement(RecipeScreen), opening);
    assert.ok(recipe_screen.text().includes(shown));
    assert.ok(!recipe_screen.links().some(({ label }) => label === 'Report a mistake'));
    const { text, hasButton } = await openScreen(createElement(ReportMistakeScreen), opening);
    assert.ok(text().includes('There is no shared recipe to correct here.'));
    assert.ok(!hasButton('Send report'));
  }
});
