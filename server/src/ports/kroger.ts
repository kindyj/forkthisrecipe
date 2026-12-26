import type { KrogerItem, KrogerProduct } from '@forkthisrecipe/shared';

/** What the server asks Kroger. A failure is thrown, with nothing secret in its message. */
export interface Kroger {
  /** Kroger's page where a customer signs in and lets the site add to their cart. */
  signInAddress(asking: { state: string; code_challenge: string; redirect_uri: string }): string;
  /**
   * The products that match a term best, in Kroger's own words, or undefined for a term that Kroger
   * does not take. `signal` ends the wait.
   */
  findProducts(term: string, signal: AbortSignal): Promise<KrogerProduct[] | undefined>;
  /** Trades the code a browser brought back for the customer's token, or undefined if it is refused. */
  exchangeCode(grant: {
    code: string;
    code_verifier: string;
    redirect_uri: string;
  }): Promise<string | undefined>;
  /**
   * Adds to the customer's cart. It throws a `KrogerRefusedError` when nothing was added, and any
   * other error when that is not known.
   */
  addToCart(customer_token: string, items: KrogerItem[]): Promise<void>;
}

/** Kroger answered, and said no. */
export class KrogerRefusedError extends Error {}
