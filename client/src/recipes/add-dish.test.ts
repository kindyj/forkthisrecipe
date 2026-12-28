import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { WebSearch } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import {
  BIG_ONE,
  offline,
  openScreen,
  refusal,
  smallBrowser,
  smallPictures,
  smallServer,
} from '../testing/index.ts';
import { AddRecipeScreen } from './index.ts';

const NAME = 'Big One from Example Burger';
const WEB_SEARCH: WebSearch = {
  suggestions_html:
    '<div class="chips"><a href="https://www.google.com/search?q=big+one">big one</a></div>',
  queries: ['big one #1 sauce'],
};

async function openNaming(server = smallServer(), browser?: ReturnType<typeof smallBrowser>) {
  const opening = { token: 'token-1', server, ...(browser && { browser }) };
  const screen = await openScreen(createElement(AddRecipeScreen), opening);
  await screen.press('Name a dish');
  return { server, ...screen };
}

const sentBodies = (server: ReturnType<typeof smallServer>) =>
  server.writes().map(({ body }) => body as { id: string; dish_text: string });

test('a dish is sent by its name as one import, and its recipe opens', async () => {
  const { text, type, press, server, visited } = await openNaming();
  for (const words of [
    'Having a recipe written uses one import, even if no recipe comes of it. A dish your household already has usually uses none.',
    '3 of 5 free imports left',
    ...['Google’s Gemini AI reads what you submit here', 'may search the web'],
    'It gets a public page here, and whoever asks for the same dish is given it too.',
    'What you change stays in your household.',
    'If you have the recipe, use “Paste text” instead.',
  ]) {
    assert.ok(text().includes(words), words);
  }
  assert.ok(!text().includes('who asked'));
  await type('Dish', `  ${NAME} `);
  await press('Write a recipe');
  assert.equal(new URL(server.writes()[0]?.url ?? '').pathname, '/api/recipes/from-dish');
  const { id } = server.box.recipes[0] ?? {};
  assert.deepEqual(sentBodies(server), [{ id, dish_text: NAME }]);
  assert.deepEqual(visited, [`replace /recipes/${id}`]);
});

for (const [name, typed, words] of [
  ['nothing', ' ', 'Type the name of a dish first.'],
  ['no letter', '12', 'Type the name of a dish first.'],
  ['one letter', 'a', 'Type the name of a dish first.'],
  ['several lines', 'Pancakes\n200 g flour', 'That is more than a name.'],
  ['a long text', 'flour, '.repeat(20), 'That is more than a name.'],
] as const) {
  test(`${name} is not sent as the name of a dish`, async () => {
    const { text, type, press, server } = await openNaming();
    await type('Dish', typed);
    await press('Write a recipe');
    assert.ok(text().includes(words), text());
    assert.deepEqual(server.writes(), []);
  });
}

test('a dish that is not known is said as written, and the name stays, with its id', async () => {
  const { text, type, press, field, server, visited } = await openNaming();
  const words = 'That dish could not be identified, so nothing was saved.';
  server.box.recreate = async () => refusal(422, words);
  await type('Dish', NAME);
  await press('Write a recipe');
  assert.ok(text().includes(words));
  assert.equal(field('Dish').value, NAME);
  server.failure = offline;
  await press('Write a recipe');
  await type('Dish', 'Another');
  await press('Write a recipe');
  const [first, again, other] = sentBodies(server).map(({ id }) => id);
  assert.equal(first, again);
  assert.notEqual(first, other);
  assert.deepEqual(visited, []);
});

/** Has the AI wait with its answer until `finish` is called. */
async function openWaiting() {
  const server = smallServer();
  let finish = () => {};
  server.box.recreate = () =>
    new Promise((resolve) => {
      finish = () => resolve({ recreation: BIG_ONE, web_search: WEB_SEARCH });
    });
  const screen = await openNaming(server);
  await screen.type('Dish', NAME);
  await screen.press('Write a recipe');
  return { ...screen, server, finish: () => finish() };
}

test('while a recipe is written it says so, and the name stays as it is', async () => {
  const { text, field, server, press, finish, catchUp, visited } = await openWaiting();
  assert.ok(
    text().includes(
      'Finding out about the dish and writing a recipe. This can take two minutes. Keep this page open.',
    ),
  );
  assert.equal(field('Dish').editable, false);
  await press('Write a recipe');
  assert.equal(server.writes().length, 1);
  finish();
  await catchUp();
  assert.equal(visited.length, 1);
});

test('a recipe that comes when the screen was left does not open, and its search is held', async () => {
  const { server, services, finish } = await openWaiting();
  const { visited, catchUp } = await openScreen(createElement('p'));
  finish();
  await catchUp();
  assert.deepEqual(visited, []);
  const recipe_id = server.box.recipes[0]?.id ?? '';
  assert.deepEqual(services.web_searches.find(recipe_id), WEB_SEARCH);
});

for (const signs_in_again of [false, true]) {
  test(`a search that comes after the session ended is not held${signs_in_again ? ' for who signed in since' : ''}`, async () => {
    const { server, services, session, finish, catchUp } = await openWaiting();
    await session.end();
    if (signs_in_again) await session.start('token-2');
    finish();
    await catchUp();
    const recipe_id = server.box.recipes[0]?.id ?? '';
    assert.ok(recipe_id);
    assert.equal(services.web_searches.find(recipe_id), undefined);
  });
}

test('what went wrong is no longer said once the name is changed', async () => {
  const { text, type, press, server } = await openNaming();
  server.box.recreate = async () => refusal(422, 'That does not name a dish.');
  await type('Dish', NAME);
  await press('Write a recipe');
  assert.ok(text().includes('That does not name a dish.'));
  await type('Dish', 'Another');
  assert.ok(!text().includes('That does not name a dish.'));
});

test('the field keeps the lines of what is pasted, as a browser does only where it takes several', async () => {
  const { field } = await openNaming();
  assert.equal(field('Dish').multiline, true);
});

test('the field is little taller than one of a single line', async () => {
  const { field } = await openNaming();
  assert.equal(field('Dish').rows, 2);
});

test('Enter on the website sends the name, adds no line, and leaves the focus where it is', async () => {
  const { server, type, pressKey, field, visited } = await openNaming(
    smallServer(),
    smallBrowser(),
  );
  await type('Dish', NAME);
  // One that ends the writing of a character is not for the field, nor is another key.
  assert.equal(await pressKey('Dish', { key: 'Enter', isComposing: true }), false);
  assert.equal(await pressKey('Dish', { key: 'Enter', keyCode: 229 }), false);
  assert.equal(await pressKey('Dish', { key: 'Enter', shiftKey: true }), false);
  assert.equal(await pressKey('Dish', { key: 'a' }), false);
  assert.deepEqual(server.writes(), []);
  assert.equal(await pressKey('Dish', { key: 'Enter' }), true);
  assert.deepEqual(
    sentBodies(server).map(({ dish_text }) => dish_text),
    [NAME],
  );
  assert.equal(visited.length, 1);
  assert.ok(!field('Dish').blurOnSubmit);
});

test('Enter that is held down sends once, and adds no line', async () => {
  const words = 'That dish could not be identified.';
  const server = smallServer();
  server.box.recreate = async () => refusal(422, words);
  const { type, pressKey, text } = await openNaming(server, smallBrowser());
  await type('Dish', NAME);
  await pressKey('Dish', { key: 'Enter' });
  assert.ok(text().includes(words));
  for (let repeats = 0; repeats < 3; repeats += 1) {
    assert.equal(await pressKey('Dish', { key: 'Enter', repeat: true }), true);
  }
  assert.equal(server.writes().length, 1);
});

test('Enter does not send a recipe of several lines as a dish', async () => {
  const { server, type, pressKey, text } = await openNaming(smallServer(), smallBrowser());
  await type('Dish', 'Pancakes\n200 g flour');
  await pressKey('Dish', { key: 'Enter' });
  assert.ok(text().includes('That is more than a name.'));
  assert.deepEqual(server.writes(), []);
});

test('in the iPhone app the return key sends the name once', async () => {
  const { server, type, pressKey, submitField, field } = await openNaming();
  await type('Dish', NAME);
  assert.equal(field('Dish').submitBehavior, 'submit');
  assert.equal(await pressKey('Dish', { key: 'Enter' }), false);
  assert.deepEqual(server.writes(), []);
  await submitField('Dish');
  assert.equal(server.writes().length, 1);
});

test('a dish in pictures opens as a recreation, with its search', async () => {
  const server = smallServer();
  server.box.is_dish_in_pictures = true;
  server.box.recreate = async () => ({ recreation: BIG_ONE, web_search: WEB_SEARCH });
  const pictures = smallPictures([{ jpegs_base64: ['AAAA'] }]);
  const opening = { token: 'token-1', server, pictures };
  const { press, visited, services } = await openScreen(createElement(AddRecipeScreen), opening);
  await press('Use pictures');
  await press('Choose pictures');
  await press('Read the recipe');
  const { id = '' } = server.box.recipes[0] ?? {};
  assert.deepEqual(visited, [`replace /recipes/${id}`]);
  assert.deepEqual(services.web_searches.find(id), WEB_SEARCH);
});
