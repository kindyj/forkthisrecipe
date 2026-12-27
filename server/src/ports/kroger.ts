import type {
  KrogerItem,
  KrogerModality,
  KrogerProduct,
  KrogerStore,
} from '@forkthisrecipe/shared';

export interface ProductSearch {
  term: string;
  /** Asks for what this store sells, with its prices and stock. */
  store_id?: string | undefined;
}

export interface CartAddition {
  items: KrogerItem[];
  /** Kroger takes it to be pickup when this is not said. */
  modality?: KrogerModality | undefined;
}

/** What the server asks Kroger. A failure is thrown, with nothing secret in its message. */
export interface Kroger {
  /** Kroger's page where a customer signs in and lets the site add to their cart. */
  signInAddress(asking: { state: string; code_challenge: string; redirect_uri: string }): string;
  /** The stores near a ZIP code, the nearest first. `signal` ends the wait. */
  findStores(zip_code: string, signal: AbortSignal): Promise<KrogerStore[]>;
  /**
   * The products that match a term best, in Kroger's own words, or undefined when Kroger does not
   * take the term or the store. `signal` ends the wait.
   */
  findProducts(search: ProductSearch, signal: AbortSignal): Promise<KrogerProduct[] | undefined>;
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
  addToCart(customer_token: string, addition: CartAddition): Promise<void>;
}

/** Kroger answered, and said no. */
export class KrogerRefusedError extends Error {}
