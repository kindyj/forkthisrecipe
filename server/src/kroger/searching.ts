import {
  MAX_KROGER_INGREDIENTS,
  type Ingredient,
  type KrogerProduct,
  type KrogerProducts,
} from '@forkthisrecipe/shared';

import type { Clock, Kroger, Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { searchLimits } from './limits.ts';
import { findSavedTerms, saveTerms, type Lesson, type SavedTerm } from './saved-terms.ts';
import { searchTerms } from './search-term.ts';

const SEARCHES_AT_ONCE = 4;
/** For all of a recipe's searches together. Cloudflare waits 125 seconds for the server. */
const TIMEOUT_MS = 45_000;
/** Every shop has it, so a store that refuses this term is one Kroger does not know. */
const KNOWN_TERM = 'milk';

interface FinderOptions {
  async_database: Ports['async_database'];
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

interface Asking {
  /** The place of the term in line. */
  step: number;
  store_id: string | undefined;
  signal: AbortSignal;
}

/** An ingredient while it is looked for. */
interface Lookup {
  ingredient: Ingredient;
  /** The first of its terms. Undefined when the name is too short, and then there are no terms. */
  whole_term: string | undefined;
  /** The term that found products for the whole one before. It is the first of `terms`. */
  saved: SavedTerm | undefined;
  /** What to look for in turn. */
  terms: string[];
  /** How many of them Kroger answered with nothing. */
  empty_count: number;
  /** What the last term sent found, or undefined when Kroger did not take it. */
  products: KrogerProduct[] | undefined;
  /** The term that found them, when it is not the whole one. */
  shorter_term: string | null;
}

/**
 * Looks for each ingredient at Kroger, by its name alone, and by fewer of its words when nothing is
 * found. Only which of its terms found something is kept, and for nobody in particular.
 */
export function productFinder({ async_database, clock, kroger, log_error }: FinderOptions) {
  const limits = searchLimits(clock);

  async function lookupsOf(ingredients: Ingredient[]): Promise<Lookup[]> {
    const named = ingredients.map((ingredient) => ({
      ingredient,
      in_turn: searchTerms(ingredient.name),
    }));
    const saved_terms = await findSavedTerms(async_database, {
      whole_terms: named.flatMap(({ in_turn }) => in_turn.slice(0, 1)),
      now_ms: clock.now().getTime(),
    });
    return named.map(({ ingredient, in_turn }) => {
      const [whole_term] = in_turn;
      const row = saved_terms.get(whole_term);
      // One that is not among them was saved for a name shortened in another way.
      const saved = row && in_turn.indexOf(row.found_term) > 0 ? row : undefined;
      const terms =
        saved === undefined
          ? in_turn
          : [saved.found_term, ...in_turn.filter((term) => term !== saved.found_term)];
      const unsearched = { products: [], empty_count: 0, shorter_term: null };
      return { ingredient, whole_term, saved, terms, ...unsearched };
    });
  }

  /** Sends the term that is next in line for an ingredient, once it has been counted. */
  async function lookFor(lookup: Lookup, { step, store_id, signal }: Asking) {
    const term = lookup.terms[step];
    if (term === undefined) return;
    lookup.products = await kroger.findProducts({ term, store_id }, signal);
    if (lookup.products?.length === 0) lookup.empty_count += 1;
    else if (lookup.products && term !== lookup.whole_term) lookup.shorter_term = term;
  }

  return async ({ member_id, ingredients, store_id }: Search): Promise<KrogerProducts> => {
    const searched = ingredients.slice(0, MAX_KROGER_INGREDIENTS);
    const not_searched = ingredients.slice(MAX_KROGER_INGREDIENTS).map(({ name }) => name);
    const lookups = await lookupsOf(searched);
    let sent_count = lookups.filter(({ terms }) => terms.length > 0).length;
    // One more for a store, which may have to be asked about by itself.
    limits.countSearch(member_id, store_id === undefined ? sent_count : sent_count + 1);

    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let is_store_refused = false;
    try {
      await forSome(lookups, (lookup) => lookFor(lookup, { step: 0, store_id, signal }));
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
          if (!limits.countShorterTerm(member_id)) return;
          sent_count += 1;
          await lookFor(lookup, { step, store_id, signal });
        });
      }
    } catch (error) {
      // Each ingredient has been answered once, and what was found is of use without the rest.
      log_error(error);
    }
    try {
      await saveTerms({ async_database, clock }, lookups.flatMap(lessonOf));
    } catch (error) {
      // What Kroger answered is worth showing all the same.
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

/** Only an empty answer teaches anything. One that found products leaves its saved term as it is. */
function lessonOf({ whole_term, saved, empty_count, shorter_term }: Lookup): Lesson[] {
  if (whole_term === undefined || empty_count === 0) return [];
  if (shorter_term !== null) return [{ whole_term, found_term: shorter_term }];
  return saved === undefined ? [] : [{ whole_term, found_term: null, read: saved }];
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
