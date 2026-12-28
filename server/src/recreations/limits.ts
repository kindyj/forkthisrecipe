import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { utcDay } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import type { Database } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';

/**
 * For each UTC day, beside the uses a member has. They count dishes the site did not have, also those
 * that could not be recreated, and hold for an admin too, because a search is paid for whoever asks.
 * What they cost at most is worked out in `docs/decisions/0013-recreations.md`.
 */
export const RECREATION_LIMITS = {
  member_writings_per_day: 10,
  member_searches_per_day: 5,
  site_writings_per_day: 100,
  /** Dishes that are looked up. The AI decides how many queries it makes for one. */
  site_searches_per_day: 50,
  /** Queries the AI has reported. It may have made more: Google's page says so. */
  site_queries_per_day: 150,
};

/**
 * What a search is taken to make while its answer is waited for. That many have to be left for one to
 * start. It is asked to make three, and nothing in the request can hold it to
 * that: https://ai.google.dev/api/caching#GoogleSearch
 */
const WAITING_QUERIES = 30;
/** What it is taken to have made when it ended and did not say. */
const UNREPORTED_QUERIES = 10;

const countsSchema = z.object({
  writings: z.int(),
  searches: z.int(),
  queries: z.int(),
  own_writings: z.int(),
  own_searches: z.int(),
});

interface Asking {
  member: SignedInMember;
  now_ms: number;
}

/** A new dish, counted from before the first question about its recipe. */
export interface Writing {
  /** Counts a search for a dish that was taken without one, or gives the refusal. */
  addSearch(now_ms: number): ReplyError | undefined;
  /** Keeps how many queries the answer reported, or null for one that did not say. */
  endSearch(queries_count: number | null): void;
  /** For a search that was not sent, when another question was. */
  giveSearchBack(): void;
  /** For a dish about which no question was sent. */
  giveBack(): void;
}

/**
 * Counts a new dish before its recipe is asked for, so that several sent together cannot pass a
 * limit. Gives the refusal instead when a limit is reached.
 */
export function takeWriting(
  database: Database,
  { member, now_ms, has_search }: Asking & { has_search: boolean },
): Writing | ReplyError {
  const id = randomUUID();
  const setSearch = (is_searched: boolean, queries_count: number) =>
    database.run(
      'UPDATE recreation_writings SET has_search = ?, queries_count = ? WHERE id = ?',
      ...[is_searched ? 1 : 0, queries_count, id],
    );
  const refusal = database.transaction(() => {
    const counts = countToday(database, { member, now_ms });
    const words = writingRefusal(counts) ?? (has_search ? searchRefusal(counts) : undefined);
    if (words) return refuse(words, now_ms);
    // The account may have been deleted while the dish was looked at.
    database.run(
      `INSERT INTO recreation_writings (id, member_id, has_search, queries_count, asked_at_ms)
       VALUES (?, (SELECT id FROM members WHERE id = ?), ?, ?, ?)`,
      ...[id, member.id, has_search ? 1 : 0, has_search ? WAITING_QUERIES : 0, now_ms],
    );
    return undefined;
  });
  if (refusal) return refusal;
  return {
    addSearch: (search_at_ms) =>
      database.transaction(() => {
        const words = searchRefusal(countToday(database, { member, now_ms: search_at_ms }));
        if (words) return refuse(words, search_at_ms);
        setSearch(true, WAITING_QUERIES);
        return undefined;
      }),
    endSearch: (queries_count) => setSearch(true, queries_count ?? UNREPORTED_QUERIES),
    giveSearchBack: () => setSearch(false, 0),
    giveBack: () => database.run('DELETE FROM recreation_writings WHERE id = ?', id),
  };
}

type Counts = z.output<typeof countsSchema>;

function countToday(database: Database, { member, now_ms }: Asking): Counts {
  const { starts_at_ms, ends_at_ms } = utcDay(now_ms);
  return countsSchema.parse(
    database.get(
      `SELECT count(*) AS writings,
         coalesce(sum(has_search), 0) AS searches,
         coalesce(sum(queries_count), 0) AS queries,
         coalesce(sum(member_id IS ?), 0) AS own_writings,
         coalesce(sum(has_search AND member_id IS ?), 0) AS own_searches
       FROM recreation_writings WHERE asked_at_ms >= ? AND asked_at_ms < ?`,
      ...[member.id, member.id, starts_at_ms, ends_at_ms],
    ),
  );
}

function writingRefusal({ own_writings, writings }: Counts): string | undefined {
  const { member_writings_per_day, site_writings_per_day } = RECREATION_LIMITS;
  if (own_writings >= member_writings_per_day) {
    return `You have asked for ${member_writings_per_day} new dishes today, counting any that could not be recreated.`;
  }
  return writings >= site_writings_per_day
    ? 'The site has taken as many new dishes today as it can.'
    : undefined;
}

function searchRefusal({ own_searches, searches, queries }: Counts): string | undefined {
  const { member_searches_per_day, site_searches_per_day, site_queries_per_day } =
    RECREATION_LIMITS;
  if (own_searches >= member_searches_per_day) {
    return `That dish has to be looked up on the web, and you have had ${member_searches_per_day} looked up today.`;
  }
  return searches >= site_searches_per_day || queries + WAITING_QUERIES > site_queries_per_day
    ? 'That dish has to be looked up on the web, and the site has looked up as many today as it can.'
    : undefined;
}

function refuse(reason: string, now_ms: number): ReplyError {
  const { ends_at_ms } = utcDay(now_ms);
  const when = `${new Date(ends_at_ms).toISOString().slice(0, 10)} at 00:00 UTC`;
  const wait_secs = Math.ceil((ends_at_ms - now_ms) / 1000);
  return new ReplyError(429, `${reason} Try again from ${when}.`, wait_secs);
}
