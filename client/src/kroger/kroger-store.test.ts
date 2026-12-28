import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { KrogerProduct, KrogerProductAtStore, KrogerStore } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { SettingsScreen } from '../settings/index.ts';
import {
  memoryStorage,
  offline,
  openScreen,
  PANCAKES,
  refusal,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { KrogerScreen } from './index.ts';

const STORE: KrogerStore = {
  ...{ id: '01400943', name: 'Kroger - Main Street', chain: 'KROGER' },
  address_parts: ['1 Main St', 'Springfield', 'OH', '45501'],
};
const OTHER_STORE: KrogerStore = { ...STORE, id: '01400944', name: 'Kroger - Hill Road' };
const FRONT = 'https://www.kroger.com/product/images/small/front/1';

const product = (upc: string, description: string, picture_url: string | null = null) =>
  ({
    ...{ upc, description, brand: null, size_text: null, at_store: null, picture_url },
  }) satisfies KrogerProduct;
const says = (fields: Partial<KrogerProductAtStore>): KrogerProductAtStore => ({
  ...{ regular_price_usd: null, promo_price_usd: null, stock_level: null },
  ...{ is_for_pickup: null, is_for_delivery: null },
  ...fields,
});

const SHELF = {
  1: says({
    ...{ regular_price_usd: 3.5, stock_level: 'HIGH' },
    ...{ is_for_pickup: true, is_for_delivery: false },
  }),
  2: says({
    ...{ regular_price_usd: 4.25, promo_price_usd: 3, stock_level: 'LOW' },
    ...{ is_for_pickup: false, is_for_delivery: true },
  }),
  3: says({ regular_price_usd: 1, is_for_pickup: true, is_for_delivery: true }),
};

function serverWithStore() {
  const server = smallServer();
  server.box.kroger = {
    flour: [product('1', 'Plain Flour', FRONT), product('2', 'Rye Flour')],
    salt: [product('3', 'Iodized Salt')],
  };
  server.box.kroger_stores = [STORE, OTHER_STORE];
  server.box.kroger_shelves = { [STORE.id]: SHELF, [OTHER_STORE.id]: {} };
  return server;
}

/** Opens the screen on a device that kept these. */
async function open(kept: Record<string, string> = {}, server = serverWithStore()) {
  const device = new Map(Object.entries(kept));
  const { id: recipe_id, version_id } = server.box.seedRecipe(PANCAKES);
  const screen = await openScreen(createElement(KrogerScreen), {
    ...{ token: 'token-1', server, params: { recipe_id, version_id } },
    ...{ browser: smallBrowser(), storage: memoryStorage(device) },
  });
  const sent = (path_end: string) =>
    server.writes().flatMap(({ url, body }) => (url.endsWith(path_end) ? [body] : []));
  return { ...screen, server, device, sent };
}

const AT_STORE = { kroger_store_id: STORE.id };
const ADD = 'Add 2 items to my Kroger cart';
const FLOUR_AT_STORE = 'flour: Plain Flour, $3.50, In stock, Available for pickup';

test('without a store there is no price, and nothing needs to be chosen to go on', async () => {
  const { text, hasButton, sent } = await open();
  assert.deepEqual(sent('/kroger-products'), [{}]);
  assert.ok(hasButton('Choose a store') && hasButton(ADD));
  assert.ok(!hasButton('Forget this store'));
  for (const words of ['$', 'vailable for', 'In stock', 'Estimate']) {
    assert.ok(!text().includes(words), `${words} in ${text()}`);
  }
});

test('a store is found by a ZIP code, and only its id is kept on the device', async () => {
  const { text, type, press, field, sent, device, hasButton } = await open();
  await press('Choose a store');
  await type('ZIP code', ' 45501 ');
  await press('Find stores');
  assert.deepEqual(sent('/kroger/stores'), [{ zip_code: '45501' }]);
  for (const words of [STORE.name, 'KROGER', '1 Main St, Springfield, OH, 45501']) {
    assert.ok(text().includes(words), `${words} in ${text()}`);
  }
  await press('Kroger - Main Street, KROGER, 1 Main St, Springfield, OH, 45501');

  assert.equal(device.get('kroger_store_id'), STORE.id);
  assert.ok(![...device.values()].some((kept) => /45501|Main/.test(kept)));
  assert.deepEqual(sent('/kroger-products'), [{}, { store_id: STORE.id }]);
  assert.ok(text().includes('$3.50'), text());
  assert.ok(hasButton('Change store') && hasButton('Forget this store'));
  assert.throws(() => field('ZIP code'));
});

test('a ZIP code that is not five digits is not sent', async () => {
  const { text, type, press, sent } = await open();
  await press('Choose a store');
  await type('ZIP code', '4550');
  await press('Find stores');
  assert.ok(text().includes('Enter a ZIP code of 5 digits.'));
  assert.deepEqual(sent('/kroger/stores'), []);
});

test('says when there is no store near, or no answer, and the products stay', async () => {
  const server = serverWithStore();
  server.box.kroger_stores = [];
  const { text, type, press, hasButton } = await open({}, server);
  await press('Choose a store');
  await type('ZIP code', '45501');
  await press('Find stores');
  assert.ok(text().includes('Kroger lists no store within 25 miles of that ZIP code.'), text());
  server.failure = offline;
  await press('Find stores');
  assert.ok(text().includes('cannot be reached'));
  assert.ok(!text().includes('Kroger lists no store'));
  await press('Carry on without a store');
  assert.ok(!text().includes('ZIP code') && hasButton(ADD));
});

test('a device that kept a store asks at once, and shows what the store says', async () => {
  const { text, sent, hasButton } = await open(AT_STORE);
  assert.deepEqual(sent('/kroger-products'), [{ store_id: STORE.id }]);
  for (const words of [
    ...['$3.50', 'In stock', 'Available for pickup', 'Not available for pickup', 'Low stock'],
    'On sale for $3.00, regular price $4.25',
    'Estimate for the 2 chosen: $4.50',
  ]) {
    assert.ok(text().includes(words), `${words} in ${text()}`);
  }
  assert.ok(hasButton(FLOUR_AT_STORE));
});

test('pickup is shown chosen at first, and delivery is kept and sent once chosen', async () => {
  const { text, press, device, sent, hasButton } = await open(AT_STORE);
  assert.ok(text().includes('The items are added for pickup.'));
  await press('Delivery');
  assert.equal(device.get('kroger_modality'), 'DELIVERY');
  assert.ok(text().includes('The items are added for delivery.'));
  // The rye flour is the first that can be delivered.
  assert.ok(text().includes('Estimate for the 2 chosen: $4.00'), text());
  assert.ok(hasButton('flour: Plain Flour, $3.50, In stock, Not available for delivery'));
  await press(ADD);
  const [trip] = sent('/kroger/trips') as { items: { upc: string }[]; modality: string }[];
  assert.deepEqual([trip?.modality, trip?.items.map(({ upc }) => upc)], ['DELIVERY', ['2', '3']]);
  assert.ok(!JSON.stringify(trip).includes(STORE.id));
  // Asked once: the way to get them changes nothing Kroger was asked.
  assert.equal(sent('/kroger-products').length, 1);
});

test('delivery kept on the device holds without a store too', async () => {
  const { text, press, sent } = await open({ kroger_modality: 'DELIVERY' });
  assert.ok(text().includes('The items are added for delivery.'));
  await press(ADD);
  assert.equal((sent('/kroger/trips')[0] as { modality: string }).modality, 'DELIVERY');
});

test('what the member chose stays when they turn to delivery', async () => {
  const { press, sent } = await open(AT_STORE);
  await press('flour: leave it out');
  await press('Delivery');
  await press('Add 1 item to my Kroger cart');
  const [trip] = sent('/kroger/trips') as { items: { upc: string }[] }[];
  assert.deepEqual(
    trip?.items.map(({ upc }) => upc),
    ['3'],
  );
});

test('an ingredient with nothing for the chosen way is left out until the member chooses', async () => {
  const server = serverWithStore();
  const none = says({ regular_price_usd: 2, is_for_pickup: false });
  const sold_out = says({ stock_level: 'TEMPORARILY_OUT_OF_STOCK', is_for_pickup: true });
  server.box.kroger_shelves = { [STORE.id]: { 1: none, 2: sold_out, 3: says({}) } };
  const { text, press, hasButton } = await open(AT_STORE, server);
  assert.ok(
    text().includes('None of the products found is available for pickup now, so none was chosen.'),
  );
  assert.ok(text().includes('Temporarily out of stock'));
  assert.ok(!text().includes('Available for pickup'), text());
  // Nothing is known of the salt, which is no reason to leave it out.
  assert.ok(text().includes('Kroger does not say whether it is available for pickup.'), text());
  assert.ok(hasButton('Add 1 item to my Kroger cart'));
  await press('flour: Plain Flour, $2.00, Not available for pickup');
  assert.ok(hasButton(ADD));
  // The salt has no price, so there is nothing to add up.
  assert.ok(!text().includes('Estimate'));
});

test('says of a kept choice that it cannot be had the new way, and not that none was chosen', async () => {
  const server = serverWithStore();
  const pickup_only = says({ is_for_pickup: true, is_for_delivery: false });
  server.box.kroger_shelves = { [STORE.id]: { 1: pickup_only, 2: pickup_only, 3: says({}) } };
  const { text, press, hasButton } = await open(AT_STORE, server);
  const none_words =
    'None of the products found is available for delivery now, so none was chosen.';
  const chosen_words = 'The product you chose is not available for delivery now.';
  await press('flour: Rye Flour, Kroger gives no price., Available for pickup');
  assert.ok(!text().includes('None of the products') && !text().includes('The product you chose'));

  await press('Delivery');
  assert.ok(text().includes(chosen_words) && !text().includes(none_words), text());
  assert.ok(hasButton(ADD));

  await press('flour: leave it out');
  assert.ok(text().includes(none_words) && !text().includes(chosen_words), text());
  await press('flour: Plain Flour, Kroger gives no price., Not available for delivery');
  assert.ok(text().includes(chosen_words) && !text().includes(none_words), text());
});

for (const [name, leave] of [
  ['forgotten', ['Forget this store']],
  [
    'changed',
    [
      'Change store',
      'Find stores',
      'Kroger - Hill Road, KROGER, 1 Main St, Springfield, OH, 45501',
    ],
  ],
] as const) {
  test(`a store at which every search fails can be ${name}`, async () => {
    const server = serverWithStore();
    const { answer } = server.box;
    server.box.answer = async (request) => {
      const { store_id } = (request.body ?? {}) as { store_id?: string };
      if (store_id === STORE.id) return refusal(503, 'Kroger could not be searched just now.');
      return answer(request);
    };
    const { text, type, press, hasButton, device } = await open(AT_STORE, server);
    assert.ok(text().includes('Kroger could not be searched just now.'));
    assert.ok(text().includes('or forget it to carry on without a store'), text());
    assert.ok(!text().includes('Prices and stock are from'));
    assert.ok(hasButton('Try again') && hasButton('Change store'));
    for (const label of leave) {
      if (label === 'Find stores') await type('ZIP code', '45501');
      await press(label);
    }
    assert.ok(hasButton(ADD), text());
    assert.notEqual(device.get('kroger_store_id'), STORE.id);
  });
}

test('without a store a failed search offers only to try again', async () => {
  const server = serverWithStore();
  server.failure = offline;
  const { hasButton } = await open({}, server);
  assert.ok(hasButton('Try again') && !hasButton('Choose a store'));
});

for (const is_website of [true, false]) {
  for (const [name, presses] of [
    ['signing out', ['Sign out']],
    ['deleting the account', ['Delete my account', 'Delete it for good']],
  ] as const) {
    test(`${name} takes the store and pickup or delivery off the ${is_website ? 'browser' : 'iPhone'}`, async () => {
      const kept = { ...AT_STORE, kroger_modality: 'DELIVERY', theme: 'light' };
      const device = new Map<string, string>(Object.entries(kept));
      const { press, services, session } = await openScreen(createElement(SettingsScreen), {
        ...{ token: 'token-1', server: serverWithStore(), storage: memoryStorage(device) },
        ...(is_website && { browser: smallBrowser() }),
      });
      assert.equal(services.kroger_store_id.get(), STORE.id);
      for (const label of presses) await press(label);
      assert.equal(session.getStatus(), 'signed_out');
      assert.deepEqual([...device.keys()], ['theme']);
      assert.equal(services.kroger_store_id.get(), '');
      assert.equal(services.kroger_modality.get(), 'PICKUP');
    });
  }
}

test('a sign-in the server has ended takes them off the device too', async () => {
  const server = serverWithStore();
  server.failure = () => refusal(401, 'Sign in again.');
  const { device, session } = await open(AT_STORE, server);
  assert.equal(session.getStatus(), 'signed_out');
  assert.ok(!device.has('kroger_store_id'));
});

test('forgetting the store takes it off the device, and searches as without one', async () => {
  const { text, press, device, sent, hasButton } = await open(AT_STORE);
  await press('Forget this store');
  assert.ok(![...device.values()].includes(STORE.id));
  assert.deepEqual(sent('/kroger-products'), [{ store_id: STORE.id }, {}]);
  assert.ok(!text().includes('$') && hasButton('Choose a store'));
});

test('a store can be changed, and an unchanged one is still there after all', async () => {
  const { text, type, press, device, hasButton } = await open(AT_STORE);
  await press('Change store');
  await press('Keep this store');
  assert.ok(hasButton('Change store') && text().includes('$3.50'));
  await press('Change store');
  await type('ZIP code', '45501');
  await press('Find stores');
  await press('Kroger - Hill Road, KROGER, 1 Main St, Springfield, OH, 45501');
  assert.equal(device.get('kroger_store_id'), OTHER_STORE.id);
  assert.ok(text().includes('Kroger - Hill Road'));
});

test('a store Kroger does not know is said, with a way to choose again or go without', async () => {
  const { text, press, device, sent, hasButton } = await open({ kroger_store_id: '99999999' });
  assert.ok(text().includes('Kroger does not know the store that was chosen on this device.'));
  assert.ok(!text().includes('Not found'), text());
  assert.ok(hasButton('Choose a store'));
  await press('Carry on without a store');
  assert.ok(![...device.values()].includes('99999999'));
  assert.deepEqual(sent('/kroger-products').at(-1), {});
  assert.ok(hasButton(ADD));
});

test('a kept text that is no store or no way to get things is passed over', async () => {
  const { text, sent } = await open({ kroger_store_id: 'Main St!', kroger_modality: 'SHIP' });
  assert.deepEqual(sent('/kroger-products'), [{}]);
  assert.ok(text().includes('The items are added for pickup.'));
});

test('each product shows its whole picture, named with its description', async () => {
  const { pictures, pictureFits } = await open();
  assert.deepEqual(pictures(), [{ words: 'Plain Flour', src: FRONT }]);
  assert.deepEqual(pictureFits(), ['contain']);
});

test('a name too short to look for is told apart from one not found', async () => {
  const server = serverWithStore();
  const ingredients = ['ox', 'moon dust', 'salt'].map((name) => ({
    ...{ name, quantity_text: '', note: null },
  }));
  const { id: recipe_id, version_id } = server.box.seedRecipe({ ...PANCAKES, ingredients });
  const { text } = await openScreen(createElement(KrogerScreen), {
    ...{ token: 'token-1', server, params: { recipe_id, version_id } },
  });
  assert.ok(text().includes('Not found at Kroger: moon dust.'), text());
  assert.ok(
    text().includes('Not looked for, because Kroger needs at least 3 characters: ox.'),
    text(),
  );
});
