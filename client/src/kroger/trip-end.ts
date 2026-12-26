import type { KrogerTripEnd } from '@forkthisrecipe/shared';

/** How the last trip to Kroger ended, in memory only, until a page has said it. */
export interface KrogerTripEndHolder {
  keep(end: KrogerTripEnd): void;
  /** Gives it once. */
  take(): KrogerTripEnd | undefined;
}

export function createKrogerTripEndHolder(): KrogerTripEndHolder {
  let kept: KrogerTripEnd | undefined;
  return {
    keep(end) {
      kept = end;
    },
    take() {
      const taken = kept;
      kept = undefined;
      return taken;
    },
  };
}
