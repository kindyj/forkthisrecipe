import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readProduct, readStore } from './kroger-readings.ts';

const NAMED = { upc: '0001111041600', description: 'Kroger®  2% Reduced Fat Milk' };
const PICTURES = 'https://www.kroger.com/product/images';

const pictureOf = (images: unknown) =>
  readProduct({ ...NAMED, images }, { has_store: false })[0]?.picture_url;
const atStore = (item: unknown) =>
  readProduct({ ...NAMED, items: [item] }, { has_store: true })[0]?.at_store;
const picture = (perspective: string, sizes: string[], more: object = {}) => ({
  perspective,
  sizes: sizes.map((size) => ({ size, url: `${PICTURES}/${size}/${perspective}/1` })),
  ...more,
});

const NOTHING_SAID = {
  ...{ regular_price_usd: null, promo_price_usd: null, stock_level: null },
  ...{ is_for_pickup: null, is_for_delivery: null },
};

test('reads what a store says of a product, with the numbers as they are', () => {
  assert.deepEqual(
    atStore({
      fulfillment: { curbside: true, delivery: false, inStore: false, shipToHome: true },
      price: { regular: 2.29, promo: 1.995 },
      inventory: { stockLevel: 'TEMPORARILY_OUT_OF_STOCK' },
    }),
    {
      ...{ regular_price_usd: 2.29, promo_price_usd: 1.995 },
      ...{ stock_level: 'TEMPORARILY_OUT_OF_STOCK', is_for_pickup: true, is_for_delivery: false },
    },
  );
});

test('pickup is the curbside flag and delivery its own, whatever the other two say', () => {
  for (const [curbside, delivery] of [
    [true, false],
    [false, true],
  ] as const) {
    const fulfillment = { curbside, delivery, inStore: !curbside, shipToHome: !delivery };
    const { is_for_pickup, is_for_delivery } = atStore({ fulfillment }) ?? {};
    assert.deepEqual([is_for_pickup, is_for_delivery], [curbside, delivery]);
  }
});

test('a price of 0 is no price, which is how Kroger says there is no promotion', () => {
  const { regular_price_usd, promo_price_usd } = atStore({ price: { regular: 2, promo: 0 } }) ?? {};
  assert.deepEqual([regular_price_usd, promo_price_usd], [2, null]);
});

test('what is missing or of another shape is not said, and the product stays', () => {
  for (const item of [
    ...[undefined, null, 'milk', {}],
    { price: null, fulfillment: null, inventory: null },
    { price: 2, fulfillment: 'csp', inventory: [] },
    { price: { regular: '2.29', promo: -1 }, fulfillment: { curbside: 'yes', delivery: 1 } },
    { inventory: { stockLevel: 'PLENTY' } },
  ]) {
    assert.deepEqual(atStore(item), NOTHING_SAID, JSON.stringify(item));
  }
  assert.deepEqual(
    readProduct({ ...NAMED, items: 'none' }, { has_store: true })[0]?.at_store,
    NOTHING_SAID,
  );
});

test('one thing of another shape does not lose the others, nor the size', () => {
  const item = { size: '1/2 gal', price: { regular: 2.29, promo: 'none' }, fulfillment: 7 };
  const [product] = readProduct({ ...NAMED, items: [item] }, { has_store: true });
  assert.equal(product?.size_text, '1/2 gal');
  assert.deepEqual(product?.at_store, { ...NOTHING_SAID, regular_price_usd: 2.29 });
});

test('without a store nothing of one is said, whatever Kroger sent', () => {
  const [product] = readProduct(
    { ...NAMED, items: [{ price: { regular: 2.29 } }] },
    { has_store: false },
  );
  assert.equal(product?.at_store, null);
});

test('takes the featured picture, then the front, in a small size where there is one', () => {
  const sizes = ['xlarge', 'thumbnail', 'small'];
  const front = picture('front', sizes);
  assert.equal(pictureOf([picture('left', sizes), front]), `${PICTURES}/small/front/1`);
  assert.equal(
    pictureOf([front, picture('top', sizes, { featured: true })]),
    `${PICTURES}/small/top/1`,
  );
  assert.equal(pictureOf([picture('left', ['xlarge', 'medium'])]), `${PICTURES}/medium/left/1`);
  assert.equal(pictureOf([picture('left', ['giant'])]), `${PICTURES}/giant/left/1`);
});

test('a size that is no word is a size not known, and loses neither picture nor product', () => {
  const url = `${PICTURES}/odd/front/1`;
  for (const size of [{ toString: 1, valueOf: 1 }, ['small'], 7, null]) {
    const odd = { perspective: 'front', sizes: [{ size, url }] };
    assert.equal(pictureOf([odd]), url, JSON.stringify(size));
    const with_small = { ...odd, sizes: [...odd.sizes, ...picture('front', ['small']).sizes] };
    assert.equal(pictureOf([with_small]), `${PICTURES}/small/front/1`, JSON.stringify(size));
  }
});

test('a picture that is not at the address of Kroger over https is dropped, for the next', () => {
  for (const url of [
    'http://www.kroger.com/product/1',
    'https://www.kroger.com.evil.example/1',
    'https://www.kroger.com@evil.example/1',
    'https://evil.example/https://www.kroger.com/1',
    'https://www.kroger.com:8443/1',
    'https://kroger.com/1',
    'javascript:alert(1)',
    '//www.kroger.com/1',
    '',
    null,
  ]) {
    const images = [{ perspective: 'front', featured: true, sizes: [{ size: 'small', url }] }];
    assert.equal(pictureOf(images), null, String(url));
    assert.equal(
      pictureOf([...images, picture('left', ['small'])]),
      `${PICTURES}/small/left/1`,
      String(url),
    );
  }
});

const STORE = {
  ...{ locationId: '02600880', chain: 'KROGER', name: 'Kroger - East Side', phone: '5550100' },
  address: { addressLine1: '1 Main St', city: 'Springfield', state: 'OH', zipCode: '45501' },
};

test('reads a store in the words of Kroger', () => {
  assert.deepEqual(readStore(STORE), [
    {
      ...{ id: '02600880', name: 'Kroger - East Side', chain: 'KROGER' },
      address_parts: ['1 Main St', 'Springfield', 'OH', '45501'],
    },
  ]);
});

test('a store with no usable address stays, and one with no id or name does not', () => {
  for (const address of [undefined, null, 'here', { city: 7, addressLine1: '' }]) {
    assert.deepEqual(readStore({ ...STORE, address })[0]?.address_parts, []);
  }
  for (const sent of [
    null,
    { ...STORE, locationId: '123' },
    { ...STORE, locationId: 2600880 },
    { ...STORE, name: '' },
  ]) {
    assert.deepEqual(readStore(sent), []);
  }
});
