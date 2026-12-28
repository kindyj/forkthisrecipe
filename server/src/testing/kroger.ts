import type {
  KrogerItem,
  KrogerModality,
  KrogerProduct,
  KrogerStore,
} from '@forkthisrecipe/shared';

import type { Kroger } from '../ports/index.ts';

/** A product no stand-in answer names, for a test to look for. */
export const ADAS_ITEM: KrogerItem = { upc: '0009876543210', quantity: 1 };

/** What the stand-in finds for every ingredient. */
export const FLOUR: KrogerProduct = {
  upc: '0001111000001',
  description: 'Kroger® All Purpose  Flour ',
  brand: 'Kroger',
  size_text: '5 lb',
  picture_url: 'https://www.kroger.com/product/images/small/front/0001111000001',
  at_store: null,
};

/** The one store the stand-in knows. */
export const MAIN_STREET: KrogerStore = {
  id: '01400943',
  name: 'Kroger - Main Street',
  chain: 'KROGER',
  address_parts: ['1 Main St', 'Springfield', 'OH', '45501'],
};

/** What that store says of every product. */
export const FLOUR_AT_STORE: KrogerProduct = {
  ...FLOUR,
  at_store: {
    ...{ regular_price_usd: 3.5, promo_price_usd: 2.99, stock_level: 'LOW' },
    ...{ is_for_pickup: true, is_for_delivery: false },
  },
};

const eggs = (upc: string, description: string, at_store: KrogerProduct['at_store']) =>
  ({ ...FLOUR, upc, description, size_text: '12 ct', at_store }) satisfies KrogerProduct;
const SOLD_OUT: KrogerProduct['at_store'] = {
  ...{ regular_price_usd: 2.79, promo_price_usd: null },
  ...{ stock_level: 'TEMPORARILY_OUT_OF_STOCK', is_for_pickup: true, is_for_delivery: false },
};

/** What the store says of eggs: the first three are sold out, and the fourth can be had. */
export const EGGS_AT_STORE: KrogerProduct[] = [
  eggs('0001111000011', 'Grade A Large Eggs', SOLD_OUT),
  eggs('0001111000012', 'Cage Free Brown Eggs', SOLD_OUT),
  eggs('0001111000013', 'Jumbo Eggs', SOLD_OUT),
  eggs('0001111000014', 'Medium Eggs', {
    ...{ regular_price_usd: 3.29, promo_price_usd: null, stock_level: 'HIGH' },
    ...{ is_for_pickup: true, is_for_delivery: true },
  }),
];

interface Added {
  customer_token: string;
  items: KrogerItem[];
  modality: KrogerModality | undefined;
}

/** Kroger for tests: it finds the same product for every term but eggs, knows one store, takes every code, and adds everything. */
export function standInKroger() {
  const stand_in = {
    states: [] as string[],
    terms: [] as string[],
    store_ids: [] as (string | undefined)[],
    zip_codes: [] as string[],
    grants: [] as Parameters<Kroger['exchangeCode']>[0][],
    added: [] as Added[],
    signInAddress({ state, code_challenge, redirect_uri }) {
      stand_in.states.push(state);
      return `https://api.kroger.com/v1/connect/oauth2/authorize?${new URLSearchParams({ state, code_challenge, redirect_uri })}`;
    },
    async findStores(zip_code) {
      stand_in.zip_codes.push(zip_code);
      return [MAIN_STREET];
    },
    async findProducts({ term, store_id }) {
      stand_in.terms.push(term);
      stand_in.store_ids.push(store_id);
      if (store_id === undefined) return [FLOUR];
      if (store_id !== MAIN_STREET.id) return undefined;
      return term === 'eggs' ? EGGS_AT_STORE : [FLOUR_AT_STORE];
    },
    async exchangeCode(grant) {
      stand_in.grants.push(grant);
      return 'a-customer-token';
    },
    async addToCart(customer_token, { items, modality }) {
      stand_in.added.push({ customer_token, items, modality });
    },
  } as Kroger & {
    /** The state of every trip that was started, the newest last. */
    states: string[];
    terms: string[];
    /** The store named with each term. */
    store_ids: (string | undefined)[];
    zip_codes: string[];
    grants: Parameters<Kroger['exchangeCode']>[0][];
    added: Added[];
  };
  return stand_in;
}
