import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { KrogerProduct } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { RecipeScreen } from '../recipes/index.ts';
import {
  handed_over,
  KROGER_PAGE,
  offline,
  openScreen,
  PANCAKES,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { KrogerScreen } from './index.ts';

const product = (upc: string, description: string, size_text: string | null = null) =>
  ({
    ...{ upc, description, brand: 'Kroger', size_text },
    ...{ picture_url: null, at_store: null },
  }) satisfies KrogerProduct;
const PLAIN_FLOUR = product('1', 'Kroger® All Purpose  Flour', '5 lb');
const RYE_FLOUR = product('2', 'Rye Flour', '2 lb');
const SALT = product('3', 'Iodized Salt');
const BUTTON = 'Add ingredients to a Kroger cart';

function serverWithKroger() {
  const server = smallServer();
  server.box.kroger = { flour: [PLAIN_FLOUR, RYE_FLOUR], salt: [SALT] };
  return server;
}

async function openKroger({
  server = serverWithKroger(),
  is_website = true,
  content = PANCAKES,
} = {}) {
  const { id: recipe_id, version_id } = server.box.seedRecipe(content);
  const browser = smallBrowser();
  const screen = await openScreen(createElement(KrogerScreen), {
    ...{ token: 'token-1', server, params: { recipe_id, version_id } },
    ...(is_website && { browser }),
  });
  return { server, browser, recipe_id, ...screen };
}

const tripsSent = (server: ReturnType<typeof smallServer>) =>
  server.writes().flatMap(({ url, body }) => (url.endsWith('/api/kroger/trips') ? [body] : []));

test('a recipe leads to its Kroger screen, for the version shown, once Kroger is set up', async () => {
  const server = serverWithKroger();
  const { id, version_id } = server.box.seedRecipe();
  const open = () =>
    openScreen(createElement(RecipeScreen), {
      token: 'token-1',
      server,
      params: { recipe_id: id },
    });
  const { links } = await open();
  assert.deepEqual(
    links().find(({ label }) => label === BUTTON),
    { label: BUTTON, href: `/recipes/${id}/versions/${version_id}/kroger` },
  );

  server.box.kroger = undefined;
  assert.ok(!(await open()).text().includes('Kroger'));
});

test("shows each product in Kroger's words, the first chosen, and says whose cart it is", async () => {
  const { text, hasButton, server } = await openKroger();
  for (const words of [
    ...['200 g flour', PLAIN_FLOUR.description, '5 lb', RYE_FLOUR.description, SALT.description],
    'your own cart at Kroger',
    'Fork This Recipe is not part of Kroger',
  ]) {
    assert.ok(text().includes(words), `${words} in ${text()}`);
  }
  assert.ok(hasButton('Add 2 items to my Kroger cart'));
  assert.deepEqual(tripsSent(server), []);
});

test('sends what was chosen, and leaves for Kroger in the same tab', async () => {
  const { press, server, browser, recipe_id } = await openKroger();
  await press('flour: Rye Flour, Kroger, 2 lb');
  await press('Add 2 items to my Kroger cart');
  assert.deepEqual(tripsSent(server), [
    {
      recipe_id,
      items: [
        { upc: '2', quantity: 1 },
        { upc: '3', quantity: 1 },
      ],
      modality: 'PICKUP',
      returns_to: 'website',
    },
  ]);
  assert.deepEqual(browser.left_for, [KROGER_PAGE]);
});

test('an ingredient can be left out, and with none chosen there is nothing to press', async () => {
  const { press, hasButton, text, server } = await openKroger();
  await press('flour: leave it out');
  await press('Add 1 item to my Kroger cart');
  assert.deepEqual((tripsSent(server)[0] as { items: unknown }).items, [{ upc: '3', quantity: 1 }]);
  await press('salt: leave it out');
  assert.ok(!hasButton('Add 0 items to my Kroger cart'));
  assert.ok(text().includes('Choose at least one product to go on.'));
});

test('the iPhone app opens Kroger in the system browser, and asks to come back to the app', async () => {
  handed_over.opened.length = 0;
  const { press, server } = await openKroger({ is_website: false });
  await press('Add 2 items to my Kroger cart');
  assert.deepEqual(handed_over.opened, [KROGER_PAGE]);
  assert.equal((tripsSent(server)[0] as { returns_to: string }).returns_to, 'app');
});

test('names what was not found, and what was not looked for', async () => {
  const server = serverWithKroger();
  server.box.kroger_limit = 3;
  const ingredients = ['flour', 'moon dust', 'salt', 'thyme', 'sage'].map((name) => ({
    ...{ name, quantity_text: '', note: null },
  }));
  const { text } = await openKroger({ server, content: { ...PANCAKES, ingredients } });
  assert.ok(text().includes('Not found at Kroger: moon dust.'), text());
  assert.ok(
    text().includes('Only the first 3 ingredients are looked for. Not looked for: thyme, sage.'),
  );
});

test('says which fewer words found the products, for the ingredient whose whole name found none', async () => {
  const server = serverWithKroger();
  const words = 'Nothing was found for the whole name, so these are results for “rice cereal”.';
  const ingredients = ['crispy puffed rice cereal', 'salt'].map((name) => ({
    ...{ name, quantity_text: '', note: null },
  }));
  const content = { ...PANCAKES, ingredients };
  server.box.kroger = { 'crispy puffed rice cereal': [PLAIN_FLOUR], salt: [SALT] };
  assert.ok(!(await openKroger({ server, content })).text().includes('whole name'));

  server.box.kroger_shorter_terms = { 'crispy puffed rice cereal': 'rice cereal' };
  const { text } = await openKroger({ server, content });
  assert.equal(text().split(words).length, 2, text());
  assert.ok(text().indexOf('crispy puffed rice cereal') < text().indexOf(words));
  assert.ok(text().indexOf(words) < text().indexOf(PLAIN_FLOUR.description));
});

test('a recipe of which nothing was found says so, and offers nothing to add', async () => {
  const server = serverWithKroger();
  server.box.kroger = {};
  const { text } = await openKroger({ server });
  assert.ok(text().includes('Not found at Kroger: flour, salt.'));
  assert.ok(!text().includes('These are products Kroger lists'), text());
  assert.ok(!text().includes('They go into your own cart'), text());
  assert.ok(!text().includes('Choose at least one'));
});

test('searches once however long the screen is open, and again only when asked', async () => {
  const server = serverWithKroger();
  server.failure = offline;
  const { text, press, passTime, setFocused, requests } = await openKroger({ server });
  const searches = () => requests.filter(({ url }) => url.endsWith('/kroger-products')).length;
  assert.ok(text().includes('cannot be reached'));
  server.failure = undefined;
  await passTime(60_000);
  assert.equal(searches(), 1);

  await press('Try again');
  assert.ok(text().includes(PLAIN_FLOUR.description) && !text().includes('cannot be reached'));
  await setFocused(false);
  await setFocused(true);
  await passTime(60_000);
  assert.equal(searches(), 2);
});

test('a trip that could not start says why, and keeps what was chosen', async () => {
  const { text, press, server, browser, hasButton } = await openKroger();
  await press('flour: leave it out');
  server.failure = offline;
  await press('Add 1 item to my Kroger cart');
  assert.ok(text().includes('cannot be reached') && hasButton('Add 1 item to my Kroger cart'));
  assert.deepEqual(browser.left_for, []);
});
