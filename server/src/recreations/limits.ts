import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { utcDay } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import type { Database } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';

/**
 * For each UTC day, beside the uses a member has. They count new recreations only, and hold for an
 * admin too, because a search is paid for whoever asks. What they cost at most is worked out in
 * `docs/decisions/0013-recreations.md`.
 */
export const RECREATION_LIMITS = {
  member_writings_per_day: 10,
  member_searches_per_day: 5,
  site_writings_per_day: 100,
  /** Questions that may search. The AI decides how many queries it makes for one. */
  site_searches_per_day: 50,
  /** Queries the AI has reported. It may have made more: Google's page says so. */
  site_queries_per_day: 150,
};

/** What a question that may search is taken to have made until its answer says. */
const EXPECTED_QUERIES = 3;

const countsSchema = z.object({
  writings: z.int(),
  searches: z.int(),
  queries: z.int(),
  own_writings: z.int(),
  own_searches: z.int(),
});

interface Writing {
  id: string;
  /** Keeps how many queries the answer reported. */
  setQueries(queries_count: number): void;
  /** For a question that was not sent. */
  giveBack(): void;
}

/**
 * Counts one question for a recipe before it is asked, so that several sent together cannot pass a
 * limit. Gives the refusal instead when a limit is reached.
 */
export function takeWriting(
  database: Database,
  { member, may_search, now_ms }: { member: SignedInMember; may_search: boolean; now_ms: number },
): Writing | ReplyError {
  return database.transaction(() => {
    const refusal = findRefusal(database, { member, may_search, now_ms });
    if (refusal) return refusal;
    const id = randomUUID();
    // The account may have been deleted while the dish was looked at.
    database.run(
      `INSERT INTO recreation_writings (id, member_id, has_search, queries_count, asked_at_ms)
       VALUES (?, (SELECT id FROM members WHERE id = ?), ?, ?, ?)`,
      ...[id, member.id, may_search ? 1 : 0, may_search ? EXPECTED_QUERIES : 0, now_ms],
    );
    return {
      id,
      setQueries: (queries_count) =>
        database.run(
          'UPDATE recreation_writings SET queries_count = ? WHERE id = ?',
          ...[queries_count, id],
        ),
      giveBack: () => database.run('DELETE FROM recreation_writings WHERE id = ?', id),
    };
  });
}

function findRefusal(
  database: Database,
  { member, may_search, now_ms }: { member: SignedInMember; may_search: boolean; now_ms: number },
): ReplyError | undefined {
  const { starts_at_ms, ends_at_ms } = utcDay(now_ms);
  const counts = countsSchema.parse(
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
  const limits = RECREATION_LIMITS;
  const words = () => {
    if (counts.own_writings >= limits.member_writings_per_day) {
      return `You have had ${limits.member_writings_per_day} new dishes recreated today.`;
    }
    if (counts.writings >= limits.site_writings_per_day) {
      return 'The site has recreated as many new dishes today as it can.';
    }
    if (!may_search) return undefined;
    if (counts.own_searches >= limits.member_searches_per_day) {
      return `That dish has to be looked up on the web, and you have had ${limits.member_searches_per_day} looked up today.`;
    }
    const is_site_out =
      counts.searches >= limits.site_searches_per_day ||
      counts.queries >= limits.site_queries_per_day;
    return is_site_out
      ? 'That dish has to be looked up on the web, and the site has looked up as many today as it can.'
      : undefined;
  };
  const reason = words();
  if (!reason) return undefined;
  const when = `${new Date(ends_at_ms).toISOString().slice(0, 10)} at 00:00 UTC`;
  const wait_secs = Math.ceil((ends_at_ms - now_ms) / 1000);
  return new ReplyError(429, `${reason} Try again from ${when}.`, wait_secs);
}
