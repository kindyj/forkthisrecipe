import type { KrogerModality, KrogerProduct, KrogerProductAtStore } from '@forkthisrecipe/shared';

import { usdWords } from './usd-words';

/** What a member gets their cart by, in a sentence. */
export const MODALITY_WORDS = {
  PICKUP: 'pickup',
  DELIVERY: 'delivery',
} satisfies Record<KrogerModality, string>;

const STOCK_WORDS = {
  HIGH: 'In stock',
  LOW: 'Low stock',
  TEMPORARILY_OUT_OF_STOCK: 'Temporarily out of stock',
} satisfies Record<NonNullable<KrogerProductAtStore['stock_level']>, string>;

/** What the store says of a product, a line for each thing. */
export function atStoreWords(at_store: KrogerProductAtStore, modality: KrogerModality): string[] {
  const { stock_level } = at_store;
  return [
    priceWords(at_store),
    ...(stock_level === null ? [] : [STOCK_WORDS[stock_level]]),
    availabilityWords(at_store, modality),
  ];
}

function priceWords({ regular_price_usd, promo_price_usd }: KrogerProductAtStore): string {
  if (promo_price_usd !== null && promo_price_usd !== regular_price_usd) {
    const regular_words =
      regular_price_usd === null ? '' : `, regular price ${usdWords(regular_price_usd)}`;
    return `On sale for ${usdWords(promo_price_usd)}${regular_words}`;
  }
  return regular_price_usd === null ? 'Kroger gives no price.' : usdWords(regular_price_usd);
}

function availabilityWords(at_store: KrogerProductAtStore, modality: KrogerModality): string {
  const way = MODALITY_WORDS[modality];
  const is_sold_so = isSoldFor(at_store, modality);
  if (is_sold_so === null) return `Kroger does not say whether it is available for ${way}.`;
  return is_sold_so ? `Available for ${way}` : `Not available for ${way}`;
}

const isSoldFor = (at_store: KrogerProductAtStore, modality: KrogerModality) =>
  modality === 'PICKUP' ? at_store.is_for_pickup : at_store.is_for_delivery;

/**
 * The first product the member can get in the chosen way, else the first of which that is not known.
 * Nothing when the store has none of them that way now.
 */
export function firstToGet(
  products: KrogerProduct[],
  modality: KrogerModality,
): KrogerProduct | undefined {
  const isSold = ({ at_store }: KrogerProduct) => at_store && isSoldFor(at_store, modality);
  const in_stock = products.filter(
    ({ at_store }) => at_store?.stock_level !== 'TEMPORARILY_OUT_OF_STOCK',
  );
  return (
    in_stock.find((product) => isSold(product)) ??
    in_stock.find((product) => isSold(product) === null)
  );
}

/** What the products cost together, or undefined when one has no price or there are none. */
export function estimateUsd(products: KrogerProduct[]): number | undefined {
  let total_usd = 0;
  for (const { at_store } of products) {
    const price_usd = at_store?.promo_price_usd ?? at_store?.regular_price_usd;
    if (price_usd === undefined || price_usd === null) return undefined;
    total_usd += price_usd;
  }
  // To the cent, or adding 0.1 and 0.2 would show.
  return products.length === 0 ? undefined : Math.round(total_usd * 100) / 100;
}
