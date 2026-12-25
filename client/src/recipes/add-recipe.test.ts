import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  DESKTOP_WIDTH,
  offline,
  openScreen,
  PANCAKES,
  PHONE_WIDTH,
  refusal,
  smallServer,
} from '../testing/index.ts';
import { AddRecipeScreen } from './index.ts';

const LINK = 'https://blog.example.com/pancakes';

async function openAdding(server = smallServer()) {
  const opening = { token: 'token-1', server };
  return { server, ...(await openScreen(createElement(AddRecipeScreen), opening)) };
}

test('a link is imported, and its recipe opens in place of the form', async () => {
  const { text, type, press, visited, server } = await openAdding();
  assert.ok(text().includes('3 of 5 free imports left this month, renews on February 1, 2026.'));
  await type('Link', ` ${LINK} `);
  await press('Read the recipe');
  const [sent] = server.writes();
  assert.equal(new URL(sent?.url ?? '').pathname, '/api/recipes/import');
  const { id } = server.box.recipes[0] ?? {};
  assert.deepEqual(sent?.body, { id, url: LINK });
  assert.deepEqual(visited, [`replace /recipes/${id}`]);
});

test('the link field says what kinds of link work', async () => {
  const { text } = await openAdding();
  assert.ok(text().includes('A YouTube video, a Facebook reel or a web page with a recipe.'));
});

test('while a link is read it says so, with no percentage, and cannot be sent twice', async () => {
  const server = smallServer();
  let finish = () => {};
  server.box.read = () => new Promise((resolve) => (finish = () => resolve(PANCAKES)));
  const { text, type, press, field, catchUp, visited } = await openAdding(server);
  await type('Link', LINK);
  await press('Read the recipe');
  await press('Read the recipe');
  assert.ok(text().includes('A video can take more than a minute.'));
  assert.ok(!text().includes('%'));
  assert.equal(server.writes().length, 1);
  assert.equal(field('Link').value, LINK);
  finish();
  await catchUp();
  assert.equal(visited.length, 1);
});

for (const [status, words] of [
  [400, 'Links from TikTok and Instagram do not work yet. So far only YouTube and web pages do.'],
  [422, 'No recipe was found there. You can type it in instead.'],
  [422, 'That page could not be read. Check the link, or paste the recipe as text instead.'],
  [429, 'You have used your 5 AI uses for this month. More are available from 2027-01-01.'],
  [503, 'Reading recipes with AI is not set up yet. You can type the recipe in instead.'],
] as const) {
  test(`shows "${words}" as written, and keeps the link`, async () => {
    const server = smallServer();
    server.box.read = async () => refusal(status, words);
    const { text, type, press, field, visited } = await openAdding(server);
    await type('Link', LINK);
    server.box.allowance.uses_left = 2;
    await press('Read the recipe');
    assert.ok(text().includes(words));
    assert.equal(field('Link').value, LINK);
    assert.ok(text().includes('2 of 5'), 'the allowance is read again');
    assert.deepEqual(visited, []);
  });
}

test('sending the same link again keeps its id, and another link gets another', async () => {
  const { type, press, server } = await openAdding();
  server.failure = offline;
  await type('Link', LINK);
  await press('Read the recipe');
  await press('Read the recipe');
  await type('Link', `${LINK}-2`);
  await press('Read the recipe');
  const [first, again, other] = server.writes().map(({ body }) => (body as { id: string }).id);
  assert.equal(first, again);
  assert.notEqual(first, other);
});

test('pasted text is sent as it is, and is still there after looking at another way', async () => {
  const { type, press, field, server } = await openAdding();
  await press('Paste text');
  await type('The recipe', 'Pancakes: flour, milk. Fry.');
  await press('Paste a link');
  await press('Paste text');
  assert.equal(field('The recipe').value, 'Pancakes: flour, milk. Fry.');
  await press('Read the recipe');
  const [sent] = server.writes();
  assert.equal(new URL(sent?.url ?? '').pathname, '/api/recipes/from-text');
  assert.equal((sent?.body as { text: string }).text, 'Pancakes: flour, milk. Fry.');
});

test('nothing is sent for an empty field', async () => {
  const { text, press, server } = await openAdding();
  await press('Read the recipe');
  assert.ok(text().includes('Paste a link first.'));
  assert.deepEqual(server.writes(), []);
});

test('a typed recipe is checked, put right and saved, and says it uses no import', async () => {
  const { text, type, press, field, visited, server } = await openAdding();
  await press('Type it in');
  assert.ok(text().includes('uses none of your imports'));
  await press('Next: check the ingredients');
  assert.ok(text().includes('Give the recipe a title.'));

  await type('Title', 'Toast');
  await type('Ingredients', '2 slices bread\na little butter');
  await type('Steps', 'Toast it.\nButter it.');
  await press('Next: check the ingredients');
  assert.equal(field('Amount of ingredient 1').value, '2 slices');
  assert.equal(field('Ingredient 2').value, 'a little butter');
  await type('Amount of ingredient 2', 'a little');
  await type('Ingredient 2', 'butter');

  // What was put right is still so after going back for another look.
  await press('Back to the recipe’s words');
  assert.equal(field('Title').value, 'Toast');
  await press('Next: check the ingredients');
  assert.equal(field('Amount of ingredient 2').value, 'a little');

  server.failure = offline;
  await press('Save to our recipe box');
  assert.ok(text().includes('cannot be reached'));
  server.failure = undefined;
  await press('Save to our recipe box');
  const [recipe] = server.box.recipes;
  assert.deepEqual(
    recipe?.versions[0]?.content.ingredients.map(({ quantity_text, name }) => [
      quantity_text,
      name,
    ]),
    [
      ['2 slices', 'bread'],
      ['a little', 'butter'],
    ],
  );
  assert.deepEqual(visited, [`replace /recipes/${recipe?.id}`]);
});

test('a link and pasted text say that Google’s AI reads them, and typing does not', async () => {
  const { text, press } = await openAdding();
  const notice = 'Google’s Gemini AI reads what you submit here.';
  assert.ok(text().includes(notice));
  await press('Paste text');
  assert.ok(text().includes(notice));
  await press('Type it in');
  assert.ok(!text().includes('Gemini'));
});

test('a wide window puts ingredients beside steps, and keeps what was typed on a phone', async () => {
  const { press, type, field, hasRow, text, resize } = await openAdding();
  await press('Type it in');
  await type('Title', 'Soup');
  await type('Ingredients', '2 cups water (warm)\nsalt');
  await type('Steps', 'Boil it.');
  assert.ok(!hasRow('Ingredients', 'Steps') && !hasRow('Serves', 'Preparation, in minutes'));
  const phone_text = text();

  await resize(DESKTOP_WIDTH);
  assert.ok(hasRow('Ingredients', 'Steps'));
  assert.ok(hasRow('Serves', 'Preparation, in minutes', 'Cooking, in minutes'));
  assert.equal(text(), phone_text.replace('Recipe box ', ''));
  assert.equal(field('Ingredients').value, '2 cups water (warm)\nsalt');

  await press('Next: check the ingredients');
  assert.equal(field('Note on ingredient 1').value, 'warm');
  assert.ok(hasRow('Save to our recipe box', 'Back to the recipe’s words'));
  await resize(PHONE_WIDTH);
  assert.equal(field('Note on ingredient 1').value, 'warm');
  assert.ok(!hasRow('Save to our recipe box', 'Back to the recipe’s words'));
});
