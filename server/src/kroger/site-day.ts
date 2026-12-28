import type { Clock } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Counts something the whole site may do so often in a UTC day. */
export interface SiteDay {
  /** Whether the site may do it once more. */
  hasRoom(): boolean;
  /** Answers 429 when this many more would go past the limit, and counts nothing. */
  check(count: number): void;
  /** Counts them, or answers 429 as `check` does. */
  add(count: number): void;
}

/** The count is in memory, so a restart begins it again. */
export function siteDay(clock: Clock, { limit, words }: { limit: number; words: string }): SiteDay {
  let day = { count: 0, ends_at_ms: 0 };

  function startDay(now_ms: number) {
    if (day.ends_at_ms <= now_ms) {
      day = { count: 0, ends_at_ms: (Math.floor(now_ms / DAY_MS) + 1) * DAY_MS };
    }
  }
  function check(count: number) {
    const now_ms = clock.now().getTime();
    startDay(now_ms);
    if (day.count + count > limit) {
      throw new ReplyError(429, words, Math.ceil((day.ends_at_ms - now_ms) / 1000));
    }
  }
  return {
    hasRoom() {
      startDay(clock.now().getTime());
      return day.count < limit;
    },
    check,
    add(count) {
      check(count);
      day.count += count;
    },
  };
}
