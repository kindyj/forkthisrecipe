import type { KrogerStores } from '@forkthisrecipe/shared';

import type { Clock, Kroger } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { storeSearchLimits } from './limits.ts';

const TIMEOUT_MS = 10_000;

interface FinderOptions {
  clock: Clock;
  kroger: Kroger;
  log_error: (error: unknown) => void;
}

/** Asks Kroger for the stores near a ZIP code, which is used for this one search and kept nowhere. */
export function storeFinder({ clock, kroger, log_error }: FinderOptions) {
  const countSearch = storeSearchLimits(clock);

  return async (member_id: string, zip_code: string): Promise<KrogerStores> => {
    countSearch(member_id);
    try {
      return { stores: await kroger.findStores(zip_code, AbortSignal.timeout(TIMEOUT_MS)) };
    } catch (error) {
      log_error(error);
      const words = "Kroger's stores could not be looked for just now. Try again later.";
      throw new ReplyError(503, words);
    }
  };
}
