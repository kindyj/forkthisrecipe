import { MAX_KROGER_INGREDIENTS } from '@forkthisrecipe/shared';

import type { Clock } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { siteDay, type SiteDay } from './site-day.ts';

const HOUR_MS = 60 * 60 * 1000;

/** How many times an hour a member may have a recipe's ingredients looked for. */
const MEMBER_SEARCHES_PER_HOUR = 10;
/**
 * How many terms an hour a member may have sent to Kroger, the shorter ones included. It is what
 * their searches come to when every one has as many ingredients as are looked for, at a store.
 */
const MEMBER_TERMS_PER_HOUR = MEMBER_SEARCHES_PER_HOUR * (MAX_KROGER_INGREDIENTS + 1);
/** How many times an hour a member may look for stores near a ZIP code. */
const MEMBER_STORE_SEARCHES_PER_HOUR = 10;
/** How many trips an hour a member may start, and so how many codes are traded for them. */
const MEMBER_TRIP_STARTS_PER_HOUR = 10;
/** Each trip is finished once, so the limit on starts is reached first. */
const MEMBER_TRIP_FINISHES_PER_HOUR = 20;
/**
 * How many terms the whole site looks for in a UTC day. Kroger allows 10,000 a day and does not say
 * when its day starts, so two of these together stay below that.
 */
const SITE_TERMS_PER_DAY = 4500;
/** How many times the whole site looks for stores in a UTC day. Kroger allows 1,600. */
const SITE_STORE_SEARCHES_PER_DAY = 700;
/** How many times the whole site adds to a cart in a UTC day. Kroger allows 5,000. */
const SITE_CART_CALLS_PER_DAY = 2000;

/** Counts something each member may do so often in an hour, whatever address they come from. */
export interface MemberHour {
  /** Whether the member may do it once more. */
  hasRoom(member_id: string): boolean;
  /** Answers 429 when this many more, or one, would go past the limit, and counts nothing. */
  check(member_id: string, count?: number): void;
  /** Counts them, or answers 429 as `check` does. */
  add(member_id: string, count?: number): void;
}

/** The hour starts with the first count. The counts are in memory. */
function memberHour(clock: Clock, limit: number): MemberHour {
  const windows = new Map<string, { count: number; ends_at_ms: number }>();

  function ownWindow(member_id: string) {
    const now_ms = clock.now().getTime();
    for (const [id, { ends_at_ms }] of windows) if (ends_at_ms <= now_ms) windows.delete(id);
    return windows.get(member_id) ?? { count: 0, ends_at_ms: now_ms + HOUR_MS };
  }
  function check(member_id: string, count = 1) {
    const own = ownWindow(member_id);
    if (own.count + count > limit) {
      const words = 'Too many attempts. Wait a while and try again.';
      const wait_ms = own.ends_at_ms - clock.now().getTime();
      throw new ReplyError(429, words, Math.ceil(wait_ms / 1000));
    }
  }
  return {
    hasRoom: (member_id) => ownWindow(member_id).count < limit,
    check,
    add(member_id, count = 1) {
      check(member_id, count);
      const own = ownWindow(member_id);
      windows.set(member_id, { ...own, count: own.count + count });
    },
  };
}

/** Counts what is sent to Kroger to find products. The counts name no term. */
export interface SearchLimits {
  /** Counts a member's search and the terms it begins with, or answers 429 when a limit is reached. */
  countSearch(member_id: string, terms_count: number): void;
  /** Counts one shorter term and answers true, or false when there is no room to send it. */
  countShorterTerm(member_id: string): boolean;
}

export function searchLimits(clock: Clock): SearchLimits {
  const member_searches = memberHour(clock, MEMBER_SEARCHES_PER_HOUR);
  const member_terms = memberHour(clock, MEMBER_TERMS_PER_HOUR);
  const site_terms = siteDay(clock, {
    limit: SITE_TERMS_PER_DAY,
    words: 'This site has searched Kroger as often as it can today. Try again tomorrow.',
  });

  return {
    countSearch(member_id, terms_count) {
      member_searches.check(member_id);
      member_terms.check(member_id, terms_count);
      site_terms.add(terms_count);
      member_terms.add(member_id, terms_count);
      member_searches.add(member_id);
    },
    countShorterTerm(member_id) {
      if (!member_terms.hasRoom(member_id) || !site_terms.hasRoom()) return false;
      site_terms.add(1);
      member_terms.add(member_id);
      return true;
    },
  };
}

/** Counts a member's search for stores, or answers 429 when either limit is reached. */
export function storeSearchLimits(clock: Clock): (member_id: string) => void {
  const member_searches = memberHour(clock, MEMBER_STORE_SEARCHES_PER_HOUR);
  const site_searches = siteDay(clock, {
    limit: SITE_STORE_SEARCHES_PER_DAY,
    words: 'This site has looked for Kroger stores as often as it can today. Try again tomorrow.',
  });

  return (member_id) => {
    member_searches.check(member_id);
    site_searches.add(1);
    member_searches.add(member_id);
  };
}

export const tripStarts = (clock: Clock) => memberHour(clock, MEMBER_TRIP_STARTS_PER_HOUR);
export const tripFinishes = (clock: Clock) => memberHour(clock, MEMBER_TRIP_FINISHES_PER_HOUR);

export const cartCalls = (clock: Clock): SiteDay =>
  siteDay(clock, {
    limit: SITE_CART_CALLS_PER_DAY,
    words: 'This site has added to Kroger carts as often as it can today. Try again tomorrow.',
  });
