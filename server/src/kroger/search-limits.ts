import type { Clock } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** How many times an hour a member may have a recipe's ingredients looked for. */
const MEMBER_SEARCHES_PER_HOUR = 10;
/**
 * How many terms the whole site looks for in a UTC day. Kroger allows 10,000 a day and does not say
 * when its day starts, so two of these together stay below that.
 */
const SITE_TERMS_PER_DAY = 4500;

/**
 * Counts a member's search and the terms it asks Kroger about, or answers 429 when either limit is
 * reached. The counts are in memory, and name no term.
 */
export function searchLimits(clock: Clock): (member_id: string, terms: number) => void {
  const windows = new Map<string, { searches: number; ends_at_ms: number }>();
  let site = { terms: 0, ends_at_ms: 0 };

  return (member_id, terms) => {
    const now_ms = clock.now().getTime();
    for (const [id, { ends_at_ms }] of windows) if (ends_at_ms <= now_ms) windows.delete(id);
    if (site.ends_at_ms <= now_ms) {
      site = { terms: 0, ends_at_ms: (Math.floor(now_ms / DAY_MS) + 1) * DAY_MS };
    }
    const own = windows.get(member_id) ?? { searches: 0, ends_at_ms: now_ms + HOUR_MS };
    const waitSecs = (ends_at_ms: number) => Math.ceil((ends_at_ms - now_ms) / 1000);

    if (own.searches >= MEMBER_SEARCHES_PER_HOUR) {
      const words = 'Too many attempts. Wait a while and try again.';
      throw new ReplyError(429, words, waitSecs(own.ends_at_ms));
    }
    if (site.terms + terms > SITE_TERMS_PER_DAY) {
      const words = 'This site has searched Kroger as often as it can today. Try again tomorrow.';
      throw new ReplyError(429, words, waitSecs(site.ends_at_ms));
    }
    windows.set(member_id, { ...own, searches: own.searches + 1 });
    site.terms += terms;
  };
}
