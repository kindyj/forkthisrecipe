import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { KrogerProduct, KrogerProductAtStore } from '@forkthisrecipe/shared';

import { atStoreWords, estimateUsd, inOrderToShow } from './at-store.ts';

const says = (fields: Partial<KrogerProductAtStore>): KrogerProductAtStore => ({
  ...{ regular_price_usd: null, promo_price_usd: null, stock_level: null },
  ...{ is_for_pickup: true, is_for_delivery: false },
  ...fields,
});
const sold = (fields: Partial<KrogerProductAtStore>): KrogerProduct => ({
  ...{ upc: '1', description: 'Flour', brand: null, size_text: null, picture_url: null },
  at_store: says(fields),
});

test('only a promotion below the regular price is a sale, in words and in the estimate', () => {
  for (const [promo_price_usd, words, estimate_usd] of [
    [2.99, 'On sale for $2.99, regular price $3.50', 2.99],
    [3.5, '$3.50', 3.5],
    [4, '$3.50', 3.5],
    [null, '$3.50', 3.5],
  ] as const) {
    const prices = { regular_price_usd: 3.5, promo_price_usd };
    assert.equal(atStoreWords(says(prices), 'PICKUP')[0], words);
    assert.equal(estimateUsd([sold(prices)]), estimate_usd);
  }
});

test('the estimate is to the cent', () => {
  const prices = [0.1, 0.2].map((regular_price_usd) => sold({ regular_price_usd }));
  assert.equal(estimateUsd(prices), 0.3);
  assert.equal(estimateUsd([...prices, sold({})]), undefined);
  assert.equal(estimateUsd([]), undefined);
});

test('what can be had comes first, then what is not known, then the rest, each as Kroger had it', () => {
  const [pickup, delivery] = [{ is_for_delivery: false }, { is_for_delivery: true }];
  const sold_out = { ...delivery, stock_level: 'TEMPORARILY_OUT_OF_STOCK' } as const;
  const products = [
    ...[sold(sold_out), sold(pickup), sold({ is_for_delivery: null })],
    ...[sold(delivery), sold(pickup), sold(delivery)],
  ].map((product, index) => ({ ...product, upc: String(index) }));
  const order = (modality: 'PICKUP' | 'DELIVERY') =>
    inOrderToShow(products, modality).map(({ upc }) => upc);
  assert.deepEqual(order('DELIVERY'), ['3', '5', '2', '0', '1', '4']);
  assert.deepEqual(order('PICKUP'), ['1', '2', '3', '4', '5', '0']);
  const unknown = products.map((product) => ({ ...product, at_store: null }));
  assert.deepEqual(inOrderToShow(unknown, 'PICKUP'), unknown);
});

test('what is sold out is not called available, whichever way the store sells it', () => {
  const sold_out = says({ stock_level: 'TEMPORARILY_OUT_OF_STOCK' });
  assert.deepEqual(atStoreWords(sold_out, 'PICKUP').slice(1), [
    'Temporarily out of stock',
    'Not available for pickup now',
  ]);
  assert.equal(atStoreWords(sold_out, 'DELIVERY').at(-1), 'Not available for delivery');
  assert.equal(atStoreWords(says({}), 'PICKUP').at(-1), 'Available for pickup');
});
