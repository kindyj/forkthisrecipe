import type { KrogerItem, KrogerProduct } from '@forkthisrecipe/shared';

import type { Kroger } from '../ports/index.ts';

/** A product no stand-in answer names, for a test to look for. */
export const ADAS_ITEM: KrogerItem = { upc: '0009876543210', quantity: 1 };

/** What the stand-in finds for every ingredient. */
export const FLOUR: KrogerProduct = {
  upc: '0001111000001',
  description: 'Kroger® All Purpose  Flour ',
  brand: 'Kroger',
  size_text: '5 lb',
};

/** Kroger for tests: it finds the same product for every term, takes every code, and adds everything. */
export function standInKroger() {
  const stand_in = {
    states: [] as string[],
    terms: [] as string[],
    grants: [] as Parameters<Kroger['exchangeCode']>[0][],
    added: [] as { customer_token: string; items: KrogerItem[] }[],
    signInAddress({ state, code_challenge, redirect_uri }) {
      stand_in.states.push(state);
      return `https://api.kroger.com/v1/connect/oauth2/authorize?${new URLSearchParams({ state, code_challenge, redirect_uri })}`;
    },
    async findProducts(term) {
      stand_in.terms.push(term);
      return [FLOUR];
    },
    async exchangeCode(grant) {
      stand_in.grants.push(grant);
      return 'a-customer-token';
    },
    async addToCart(customer_token, items) {
      stand_in.added.push({ customer_token, items });
    },
  } as Kroger & {
    /** The state of every trip that was started, the newest last. */
    states: string[];
    terms: string[];
    grants: Parameters<Kroger['exchangeCode']>[0][];
    added: { customer_token: string; items: KrogerItem[] }[];
  };
  return stand_in;
}
