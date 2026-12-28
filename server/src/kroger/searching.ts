import {
  MAX_KROGER_INGREDIENTS,
  type Ingredient,
  type KrogerProduct,
  type KrogerProducts,
} from '@forkthisrecipe/shared';

import type { Clock, Kroger } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { searchLimits } from './limits.ts';
import { searchTerm } from './search-term.ts';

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

/** Looks for each ingredient at Kroger, by its name alone. Nothing of it is kept. */
export function productFinder({ clock, kroger, log_error }: FinderOptions) {
  const countSearch = searchLimits(clock);

  return async ({ member_id, ingredients, store_id }: Search): Promise<KrogerProducts> => {
    const searched = ingredients.slice(0, MAX_KROGER_INGREDIENTS);
    const not_searched = ingredients.slice(MAX_KROGER_INGREDIENTS).map(({ name }) => name);
    const terms = searched.map(({ name }) => searchTerm(name));
    const sent_count = terms.filter((term) => term !== undefined).length;
    // One more for a store, which may have to be asked about by itself.
    countSearch(member_id, store_id === undefined ? sent_count : sent_count + 1);

    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let found: (KrogerProduct[] | undefined)[];
    let is_store_refused = false;
    try {
      found = await mapSome(terms, async (term) =>
        term === undefined ? [] : kroger.findProducts({ term, store_id }, signal),
      );
      if (store_id !== undefined && sent_count > 0 && countRefused(found) === sent_count) {
        const known = await kroger.findProducts({ term: KNOWN_TERM, store_id }, signal);
        is_store_refused = known === undefined;
      }
    } catch (error) {
      log_error(error);
      throw new ReplyError(503, 'Kroger could not be searched just now. Try again later.');
    }
    const refused_count = countRefused(found);
    if (is_store_refused) {
      log_error(new Error('Kroger does not know the store a member chose.'));
    } else if (refused_count > 0) {
      log_error(new Error(`Kroger did not take ${refused_count} of ${sent_count} terms.`));
    }
    return {
      ingredients: searched.map((ingredient, index) => ({
        ...ingredient,
        products: found[index] ?? [],
        is_name_too_short: terms[index] === undefined,
      })),
      not_searched,
      is_store_refused,
    };
  };
}

const countRefused = (found: (KrogerProduct[] | undefined)[]) =>
  found.filter((products) => products === undefined).length;

/** Does the work for each item, a few at once, and starts no more once one has failed. */
async function mapSome<Item, Outcome>(
  items: Item[],
  work: (item: Item) => Promise<Outcome>,
): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  const waiting = [...items.entries()];
  async function workOn() {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [index, item] = next;
      try {
        outcomes[index] = await work(item);
      } catch (error) {
        waiting.length = 0;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: SEARCHES_AT_ONCE }, workOn));
  return outcomes;
}
