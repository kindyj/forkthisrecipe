import {
  MAX_KROGER_INGREDIENTS,
  type Ingredient,
  type KrogerProduct,
  type KrogerProducts,
} from '@forkthisrecipe/shared';

import type { Clock, Kroger } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { searchLimits } from './limits.ts';
import { searchTerms } from './search-term.ts';

const SEARCHES_AT_ONCE = 4;
/** For all of a recipe's searches together. Cloudflare waits 125 seconds for the server. */
const TIMEOUT_MS = 45_000;
/** Every shop has it, so a store that refuses this term is one Kroger does not know. */
const KNOWN_TERM = 'milk';

interface FinderOptions {
  clock: Clock;
  kroger: Kroger;
  log_error: (error: unknown) => void;
}

interface Search {
  member_id: string;
  ingredients: Ingredient[];
  /** The store chosen on the member's device, if any. */
  store_id?: string | undefined;
}

/** An ingredient while it is looked for. */
interface Lookup {
  ingredient: Ingredient;
  /** What to look for in turn. None when the name is too short. */
  terms: string[];
  /** What the last term sent found, or undefined when Kroger did not take it. */
  products: KrogerProduct[] | undefined;
  /** The term that found them, when it is not the first. */
  shorter_term: string | null;
}

/**
 * Looks for each ingredient at Kroger, by its name alone, and by fewer of its words when nothing is
 * found. Nothing of it is kept.
 */
export function productFinder({ clock, kroger, log_error }: FinderOptions) {
  const limits = searchLimits(clock);

  return async ({ member_id, ingredients, store_id }: Search): Promise<KrogerProducts> => {
    const searched = ingredients.slice(0, MAX_KROGER_INGREDIENTS);
    const not_searched = ingredients.slice(MAX_KROGER_INGREDIENTS).map(({ name }) => name);
    const lookups = searched.map((ingredient): Lookup => {
      return { ingredient, terms: searchTerms(ingredient.name), products: [], shorter_term: null };
    });
    let sent_count = lookups.filter(({ terms }) => terms.length > 0).length;
    // One more for a store, which may have to be asked about by itself.
    limits.countSearch(member_id, store_id === undefined ? sent_count : sent_count + 1);

    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let is_store_refused = false;
    try {
      await forSome(lookups, async (lookup) => {
        const [term] = lookup.terms;
        if (term === undefined) return;
        lookup.products = await kroger.findProducts({ term, store_id }, signal);
      });
      if (store_id !== undefined && sent_count > 0 && countRefused(lookups) === sent_count) {
        const known = await kroger.findProducts({ term: KNOWN_TERM, store_id }, signal);
        is_store_refused = known === undefined;
      }
    } catch (error) {
      log_error(error);
      throw new ReplyError(503, 'Kroger could not be searched just now. Try again later.');
    }
    try {
      // One step at a time, so that every ingredient has had its next term before any has its last.
      for (const step of [1, 2]) {
        const unfound = lookups.filter(
          ({ products, terms }) => products?.length === 0 && terms.length > step,
        );
        await forSome(unfound, async (lookup) => {
          const term = lookup.terms[step];
          if (term === undefined || !limits.countShorterTerm(member_id)) return;
          sent_count += 1;
          lookup.products = await kroger.findProducts({ term, store_id }, signal);
          if (lookup.products?.length) lookup.shorter_term = term;
        });
      }
    } catch (error) {
      // The whole names have been answered, and what they found is of use without the rest.
      log_error(error);
    }
    const refused_count = countRefused(lookups);
    if (is_store_refused) {
      log_error(new Error('Kroger does not know the store a member chose.'));
    } else if (refused_count > 0) {
      log_error(new Error(`Kroger did not take ${refused_count} of ${sent_count} terms.`));
    }
    return {
      ingredients: lookups.map(({ ingredient, terms, products, shorter_term }) => ({
        ...ingredient,
        products: products ?? [],
        is_name_too_short: terms.length === 0,
        shorter_term,
      })),
      not_searched,
      is_store_refused,
    };
  };
}

const countRefused = (lookups: Lookup[]) =>
  lookups.filter(({ products }) => products === undefined).length;

/** Does the work for each item, a few at once, and starts no more once one has failed. */
async function forSome<Item>(items: Item[], work: (item: Item) => Promise<void>): Promise<void> {
  const waiting = items.map((item) => ({ item }));
  async function workOn() {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      try {
        await work(next.item);
      } catch (error) {
        waiting.length = 0;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: SEARCHES_AT_ONCE }, workOn));
}
