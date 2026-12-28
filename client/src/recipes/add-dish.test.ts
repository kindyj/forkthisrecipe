import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { WebSearch } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import {
  BIG_ONE,
  handed_over,
  offline,
  openScreen,
  refusal,
  smallBrowser,
  smallPictures,
  smallServer,
} from '../testing/index.ts';
import { AddRecipeScreen, RecipeScreen } from './index.ts';

const NAME = 'Big One from Example Burger';
const WEB_SEARCH: WebSearch = {
  suggestions_html:
    '<div class="chips"><a href="https://www.google.com/search?q=big+one">big one</a></div>',
  queries: ['big one #1 sauce'],
};

async function openNaming(server = smallServer()) {
  const opening = { token: 'token-1', server };
  const screen = await openScreen(createElement(AddRecipeScreen), opening);
  await screen.press('Name a dish');
  return { server, ...screen };
}

const sentBodies = (server: ReturnType<typeof smallServer>) =>
  server.writes().map(({ body }) => body as { id: string; dish_text: string });

test('a dish is sent by its name as one import, and its recipe opens', async () => {
  const { text, type, press, server, visited } = await openNaming();
  for (const words of [
    ...['Having a recipe written uses one import.', '3 of 5 free imports left'],
    ...['Google’s Gemini AI reads what you submit here', 'may search the web'],
    'It gets a public page here',
  ]) {
    assert.ok(text().includes(words), words);
  }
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

/** Adds a dish that was searched for, and shows its recipe with what this device then holds. */
async function openSearched(web_search: WebSearch, is_website: boolean) {
  const server = smallServer();
  server.box.recreate = async () => ({ recreation: BIG_ONE, web_search });
  const adding = await openNaming(server);
  await adding.type('Dish', NAME);
  await adding.press('Write a recipe');
  const recipe_id = server.box.recipes[0]?.id ?? '';
  const { web_searches } = adding.services;
  const browser = smallBrowser();
  const screen = await openScreen(createElement(RecipeScreen), {
    ...{ token: 'token-1', server, params: { recipe_id } },
    ...(is_website && { browser }),
    prepare: (services) => {
      const held = web_searches.find(recipe_id);
      if (held) services.web_searches.remember(recipe_id, held);
    },
  });
  return { recipe_id, browser, ...screen };
}

test('the search provider’s own HTML is shown in a frame that can run nothing', async () => {
  const { frameElements, text } = await openSearched(WEB_SEARCH, true);
  const [frame, ...others] = frameElements();
  assert.deepEqual(others, []);
  const attribute = (name: string) =>
    [...(frame?.attributes ?? [])].find(([key]) => key.toLowerCase() === name)?.[1] ?? '';
  const allowed = attribute('sandbox').split(' ');
  assert.deepEqual(allowed, ['allow-popups', 'allow-popups-to-escape-sandbox']);
  const shown = attribute('srcdoc');
  assert.ok(shown.endsWith(WEB_SEARCH.suggestions_html ?? 'none'));
  const policy = shown.indexOf("default-src 'none'");
  assert.ok(policy > 0 && policy < shown.indexOf('class="chips"'));
  assert.ok(!text().includes('class="chips"'));
});

test('the iPhone app, and a search without such HTML, link to the searches themselves', async () => {
  for (const [web_search, is_website] of [
    [WEB_SEARCH, false],
    [{ ...WEB_SEARCH, suggestions_html: null }, true],
  ] as const) {
    const { frameElements, text, press, browser } = await openSearched(web_search, is_website);
    assert.deepEqual(frameElements(), []);
    assert.ok(text().includes('big one #1 sauce'));
    handed_over.opened.length = 0;
    await press('big one #1 sauce');
    const opened = is_website ? browser.left_for : handed_over.opened;
    assert.deepEqual(opened, ['https://www.google.com/search?q=big%20one%20%231%20sauce']);
  }
});

test('a search is held for this session only', async () => {
  const { services, session, recipe_id } = await openSearched(WEB_SEARCH, true);
  assert.deepEqual(services.web_searches.find(recipe_id), WEB_SEARCH);
  await session.end();
  assert.equal(services.web_searches.find(recipe_id), undefined);
});

test('a recipe with no search shows none', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe();
  const params = { recipe_id: id };
  const opening = { token: 'token-1', server, params, browser: smallBrowser() };
  const { frameElements, text } = await openScreen(createElement(RecipeScreen), opening);
  assert.deepEqual(frameElements(), []);
  assert.ok(!text().includes('searched'));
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
