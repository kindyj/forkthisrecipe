import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { WebSearch } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { AddRecipeScreen, RecipeScreen } from '../recipes/index.ts';
import { BIG_ONE, handed_over, openScreen, smallBrowser, smallServer } from '../testing/index.ts';

const WEB_SEARCH: WebSearch = {
  suggestions_html:
    '<div class="chips"><a href="https://www.google.com/search?q=big+one">big one</a></div>',
  queries: ['big one #1 sauce'],
};

/** Adds a dish that was searched for, and shows its recipe with what this device then holds. */
async function openSearched(web_search: WebSearch, is_website: boolean) {
  const server = smallServer();
  server.box.recreate = async () => ({ recreation: BIG_ONE, web_search });
  const adding = await openScreen(createElement(AddRecipeScreen), { token: 'token-1', server });
  await adding.press('Name a dish');
  await adding.type('Dish', 'Big One');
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
  const { frameElements, text, browser } = await openSearched(WEB_SEARCH, true);
  const [frame, ...others] = frameElements();
  assert.deepEqual(others, []);
  const attribute = (name: string) =>
    [...(frame?.attributes ?? [])].find(([key]) => key.toLowerCase() === name)?.[1];
  assert.equal(attribute('title'), 'Google Search suggestions');
  assert.equal(attribute('sandbox'), 'allow-popups allow-popups-to-escape-sandbox');
  assert.equal(attribute('referrerpolicy'), 'no-referrer');
  assert.equal(
    attribute('srcdoc'),
    [
      '<!DOCTYPE html><meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`,
      '<meta name="referrer" content="no-referrer">',
      '<meta http-equiv="x-dns-prefetch-control" content="off">',
      '<meta name="color-scheme" content="dark">',
      '<base target="_blank"><style>body { margin: 0 }</style>',
      browser.withLinksApart(WEB_SEARCH.suggestions_html ?? ''),
    ].join(''),
  );
  assert.equal(frame?.style.colorScheme, 'dark');
  assert.ok(!text().includes('class="chips"'));
  assert.ok(text().includes('Only you see this, and only for now.'));
});

test('a search of which nothing came is not spoken of', async () => {
  const nothing = { suggestions_html: null, queries: [] };
  const { frameElements, headings } = await openSearched(nothing, true);
  assert.deepEqual(frameElements(), []);
  assert.ok(!headings().includes('Searched with Google'));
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
