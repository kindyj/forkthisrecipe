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

/** Kroger may send a promotion that is no lower than the regular price, which is no sale. */
const isBelow = (promo_price_usd: number, regular_price_usd: number | null) =>
  regular_price_usd === null || promo_price_usd < regular_price_usd;

function priceWords({ regular_price_usd, promo_price_usd }: KrogerProductAtStore): string {
  if (promo_price_usd !== null && isBelow(promo_price_usd, regular_price_usd)) {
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
  if (!is_sold_so) return `Not available for ${way}`;
  return isSoldOut(at_store) ? `Not available for ${way} now` : `Available for ${way}`;
}

const isSoldOut = ({ stock_level }: KrogerProductAtStore) =>
  stock_level === 'TEMPORARILY_OUT_OF_STOCK';

const isSoldFor = (at_store: KrogerProductAtStore, modality: KrogerModality) =>
  modality === 'PICKUP' ? at_store.is_for_pickup : at_store.is_for_delivery;

/** Whether the member can get a product in the chosen way now, or null when that is not known. */
export function canGet({ at_store }: KrogerProduct, modality: KrogerModality): boolean | null {
  if (!at_store) return null;
  return isSoldOut(at_store) ? false : isSoldFor(at_store, modality);
}

/**
 * The products the member can get in the chosen way first, then those of which that is not known,
 * then the rest, each group in Kroger's own order.
 */
export function inOrderToShow(
  products: KrogerProduct[],
  modality: KrogerModality,
): KrogerProduct[] {
  const those = (can_get: boolean | null) =>
    products.filter((product) => canGet(product, modality) === can_get);
  return [...those(true), ...those(null), ...those(false)];
}

/**
 * The first product the member can get in the chosen way, else the first of which that is not known.
 * Nothing when the store has none of them that way now.
 */
export function firstToGet(
  products: KrogerProduct[],
  modality: KrogerModality,
): KrogerProduct | undefined {
  return inOrderToShow(products, modality).find((product) => canGet(product, modality) !== false);
}

/** What the products cost together, or undefined when one has no price or there are none. */
export function estimateUsd(products: KrogerProduct[]): number | undefined {
  let total_usd = 0;
  for (const { at_store } of products) {
    if (!at_store) return undefined;
    const { regular_price_usd, promo_price_usd } = at_store;
    const is_on_sale = promo_price_usd !== null && isBelow(promo_price_usd, regular_price_usd);
    const price_usd = is_on_sale ? promo_price_usd : regular_price_usd;
    if (price_usd === null) return undefined;
    total_usd += price_usd;
  }
  // To the cent, or adding 0.1 and 0.2 would show.
  return products.length === 0 ? undefined : Math.round(total_usd * 100) / 100;
}
