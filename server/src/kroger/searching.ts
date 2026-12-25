import {
  MAX_KROGER_INGREDIENTS,
  type Ingredient,
  type KrogerProduct,
  type KrogerProducts,
} from '@forkthisrecipe/shared';

import type { Clock, Kroger } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { searchLimits } from './search-limits.ts';

const SEARCHES_AT_ONCE = 4;
/** For all of a recipe's searches together. Cloudflare waits 125 seconds for the server. */
const TIMEOUT_MS = 45_000;

interface FinderOptions {
  clock: Clock;
  kroger: Kroger;
  log_error: (error: unknown) => void;
}

/** Looks for each ingredient at Kroger, by its name alone. Nothing of it is kept. */
export function productFinder({ clock, kroger, log_error }: FinderOptions) {
  const countSearch = searchLimits(clock);

  return async (member_id: string, ingredients: Ingredient[]): Promise<KrogerProducts> => {
    const searched = ingredients.slice(0, MAX_KROGER_INGREDIENTS);
    const not_searched = ingredients.slice(MAX_KROGER_INGREDIENTS).map(({ name }) => name);
    countSearch(member_id, searched.length);

    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let found: (KrogerProduct[] | undefined)[];
    try {
      found = await mapSome(searched, ({ name }) => kroger.findProducts(name, signal));
    } catch (error) {
      log_error(error);
      throw new ReplyError(503, 'Kroger could not be searched just now. Try again later.');
    }
    const refused_count = found.filter((products) => products === undefined).length;
    if (refused_count > 0) {
      log_error(new Error(`Kroger did not take ${refused_count} of ${found.length} terms.`));
    }
    return {
      ingredients: searched.map((ingredient, index) => ({
        ...ingredient,
        products: found[index] ?? [],
      })),
      not_searched,
    };
  };
}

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
