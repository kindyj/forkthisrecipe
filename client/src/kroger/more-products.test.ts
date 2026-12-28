import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { KrogerProduct, KrogerProductAtStore } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import {
  memoryStorage,
  openScreen,
  PANCAKES,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { KrogerScreen } from './index.ts';

const STORE_ID = '01400943';
const ADD = 'Add 2 items to my Kroger cart';
const EGG_NAMES = ['Large', 'Brown', 'Jumbo', 'Medium', 'White', 'Small'];

const product = (upc: string, description: string, picture_url: string | null = null) =>
  ({
    ...{ upc, description, brand: null, size_text: null, at_store: null, picture_url },
  }) satisfies KrogerProduct;

const SOLD_OUT: KrogerProductAtStore = {
  ...{ regular_price_usd: 2, promo_price_usd: null, stock_level: 'TEMPORARILY_OUT_OF_STOCK' },
  ...{ is_for_pickup: true, is_for_delivery: false },
};
const DELIVERABLE: KrogerProductAtStore = {
  ...{ regular_price_usd: 3, promo_price_usd: null, stock_level: null },
  ...{ is_for_pickup: false, is_for_delivery: true },
};
const PICKUP_ONLY: KrogerProductAtStore = {
  ...{ regular_price_usd: 4, promo_price_usd: null, stock_level: null },
  ...{ is_for_pickup: true, is_for_delivery: false },
};
const SAID_OF_EGGS = [SOLD_OUT, SOLD_OUT, SOLD_OUT, DELIVERABLE, PICKUP_ONLY, PICKUP_ONLY];

/** Opens the screen for delivery from a store whose first three kinds of eggs are sold out. */
async function openEggs(names = EGG_NAMES) {
  const server = smallServer();
  const eggs = names.map((name, index) =>
    product(`1${index}`, `${name} Eggs`, `https://www.kroger.com/product/images/${name}`),
  );
  server.box.kroger = { flour: eggs, salt: [product('3', 'Iodized Salt')] };
  const shelf = SAID_OF_EGGS.map((said, index) => [`1${index}`, said] as const);
  server.box.kroger_shelves = { [STORE_ID]: Object.fromEntries([...shelf, ['3', DELIVERABLE]]) };
  const device = new Map([
    ['kroger_store_id', STORE_ID],
    ['kroger_modality', 'DELIVERY'],
  ]);
  const { id: recipe_id, version_id } = server.box.seedRecipe(PANCAKES);
  const screen = await openScreen(createElement(KrogerScreen), {
    ...{ token: 'token-1', server, params: { recipe_id, version_id } },
    ...{ browser: smallBrowser(), storage: memoryStorage(device) },
  });
  const sent = (path_end: string) =>
    server.writes().flatMap(({ url, body }) => (url.endsWith(path_end) ? [body] : []));
  return { ...screen, sent };
}

/** The kinds of eggs on the page, in order, by the pictures loaded. */
const eggsShown = (pictures: { words: string | undefined }[]) =>
  pictures.map(({ words }) => words?.replace(' Eggs', ''));

test('the three shown are first those that can be had, also past the first three', async () => {
  const { pictures, text, hasButton, press, sent } = await openEggs();
  assert.deepEqual(eggsShown(pictures()), ['Medium', 'Large', 'Brown']);
  assert.ok(!text().includes('None of the products'), text());
  assert.ok(hasButton(ADD));
  await press(ADD);
  const [trip] = sent('/kroger/trips') as { items: { upc: string }[] }[];
  assert.equal(trip?.items[0]?.upc, '13');
});

test('the three shown follow pickup or delivery, with no other search', async () => {
  const { pictures, press, sent } = await openEggs();
  await press('Pickup');
  assert.deepEqual(eggsShown(pictures()), ['White', 'Small', 'Large']);
  assert.equal(sent('/kroger-products').length, 1);
});

test('the rest can be shown and put away again, and their pictures load only then', async () => {
  const { pictures, press, hasButton } = await openEggs();
  await press('flour: show 3 more');
  assert.deepEqual(eggsShown(pictures()), ['Medium', 'Large', 'Brown', 'Jumbo', 'White', 'Small']);
  await press('flour: show fewer');
  assert.equal(pictures().length, 3);
  assert.ok(hasButton('flour: show 3 more'));
  // Of the salt there is one, so there is no more to show.
  assert.ok(!hasButton('salt: show fewer') && !hasButton('salt: show 0 more'));
});

test('a product chosen from the rest stays on the page when they are put away', async () => {
  const { pictures, press, text, hasButton } = await openEggs();
  await press('flour: show 3 more');
  await press('flour: Small Eggs, $4.00, Not available for delivery');
  await press('flour: show fewer');
  assert.deepEqual(eggsShown(pictures()), ['Medium', 'Large', 'Brown', 'Small']);
  assert.ok(text().includes('The product you chose is not available for delivery now.'));
  assert.ok(hasButton('flour: show 2 more'));
});

test('Space chooses the focused product, and does not scroll the page', async () => {
  const { press, pressKeyOnButton, sent } = await openEggs();
  await press('flour: show 3 more');
  const small = 'flour: Small Eggs, $4.00, Not available for delivery';
  assert.equal(await pressKeyOnButton(small, { key: ' ' }), true);
  await press(ADD);
  const [trip] = sent('/kroger/trips') as { items: { upc: string }[] }[];
  assert.equal(trip?.items[0]?.upc, '15');
});

test('fewer is not offered when all four of four would stay on the page', async () => {
  const { press, hasButton, pictures } = await openEggs(EGG_NAMES.slice(0, 4));
  await press('flour: show 1 more');
  assert.ok(hasButton('flour: show fewer'));
  await press('flour: Brown Eggs, $2.00, Temporarily out of stock, Not available for delivery');
  assert.ok(hasButton('flour: show fewer'));
  // The one that was fourth in line, so putting the rest away would now hide nothing.
  await press('flour: Jumbo Eggs, $2.00, Temporarily out of stock, Not available for delivery');
  assert.ok(!hasButton('flour: show fewer'));
  assert.equal(pictures().length, 4);
});

const LARGE = 'flour: Large Eggs, $2.00, Temporarily out of stock, Not available for delivery';
const BROWN = 'flour: Brown Eggs, $2.00, Temporarily out of stock, Not available for delivery';
const MEDIUM = 'flour: Medium Eggs, $3.00, Available for delivery';
const NONE = 'flour: leave it out';

test('the arrows move among the products shown, and Tab stops at the chosen one', async () => {
  const { radios, focus, sendKey, focusedLabel } = await openEggs();
  const stops = () => radios().flatMap(({ label, is_tab_stop }) => (is_tab_stop ? [label] : []));
  // Delivery or pickup, then the flour, then the salt.
  assert.deepEqual(stops(), [
    'Delivery',
    MEDIUM,
    'salt: Iodized Salt, $3.00, Available for delivery',
  ]);
  focus(MEDIUM);
  const reached: (string | undefined)[] = [];
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) {
    assert.equal(await sendKey({ key }), true);
    reached.push(focusedLabel());
  }
  assert.deepEqual(reached, [LARGE, BROWN, NONE, MEDIUM, NONE]);
  assert.deepEqual(stops()[1], NONE);
  assert.ok(radios().some(({ label, is_chosen }) => label === NONE && is_chosen));
});

test('the arrows choose pickup or delivery in turn, and the focus stays on the row', async () => {
  const { focus, sendKey, focusedLabel } = await openEggs();
  focus('Delivery');
  for (const way of ['Pickup', 'Delivery']) {
    await sendKey({ key: 'ArrowDown' });
    assert.equal(focusedLabel(), way);
  }
});
