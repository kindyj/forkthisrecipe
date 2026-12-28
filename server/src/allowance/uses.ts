import { randomUUID } from 'node:crypto';

import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import { AiSentError, type AiSpend, type Database, type Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { countFreeToday, readStanding, type AllowanceLimits, type Standing } from './limits.ts';

export type UseKind = 'link' | 'text' | 'pictures' | 'recreation' | 'cooking' | 'check';

export interface AllowanceOptions extends Pick<Ports, 'database' | 'clock'> {
  allowance_limits: AllowanceLimits;
  log_error: (error: unknown) => void;
}

/** Answers 429, saying when the allowance renews. */
export class OutOfAllowanceError extends ReplyError {
  constructor({ tier, uses_allowed, renews_at_ms, spent }: Standing, now_ms: number) {
    const renews_at = new Date(renews_at_ms ?? now_ms).toISOString();
    const when = `${renews_at.slice(0, 10)} at ${renews_at.slice(11, 16)} UTC`;
    const what =
      spent === 'site'
        ? 'Everybody together has used up what the site can read with AI today.'
        : `You have used your ${uses_allowed} AI uses for ${tier === 'beta' ? 'today' : 'this month'}.`;
    const wait_secs = Math.ceil(((renews_at_ms ?? now_ms) - now_ms) / 1000);
    super(
      429,
      `${what} More are available from ${when}. You can still type recipes in.`,
      wait_secs,
    );
  }
}

/** The AI could not be reached or its answer was no use. */
export class AiFailedError extends ReplyError {
  constructor() {
    super(503, 'The AI could not read that just now. Try again later, or type the recipe in.');
  }
}

/** More than these in a day are uses, because the AI is paid for each. */
const MAX_FREE_PER_DAY = 20;

interface Use {
  member: SignedInMember;
  kind: UseKind;
  /** Given where a request that is sent again is not to cost a second use. */
  request_id?: string;
}

interface UseOutcome {
  spend: AiSpend;
  is_free?: boolean;
  /** Set when nothing came of it for the member. */
  refusal?: unknown;
}

/**
 * Asks the AI on a member's behalf and counts it as one use. The use is taken before asking, so that
 * requests sent together cannot pass the limit, and given back unless the AI may have been paid.
 * The caller may have waited for a page first, so the member is checked again as it is taken.
 *
 * It is free when the outcome says so, or when the member had a use for the same request already.
 */
export async function useAi<Outcome extends UseOutcome>(
  { database, clock, allowance_limits, log_error }: AllowanceOptions,
  { member, kind, request_id }: Use,
  ask: () => Promise<Outcome>,
): Promise<Outcome> {
  const now_ms = clock.now().getTime();
  const use_id = database.transaction(() => {
    checkStillInHousehold(database, member);
    const is_free =
      request_id !== undefined &&
      isKnownRequest(database, member.id, request_id) &&
      countFreeToday(database, member.id, now_ms) < MAX_FREE_PER_DAY;
    const standing = readStanding(database, allowance_limits, { member, now_ms });
    if (standing.spent && !is_free) throw new OutOfAllowanceError(standing, now_ms);
    const { tier } = standing;
    return takeUse(database, { member_id: member.id, tier, kind, now_ms, is_free, request_id });
  });

  let outcome: Outcome;
  try {
    outcome = await ask();
  } catch (error) {
    if (error instanceof AiSentError) recordSpend(database, use_id, error.spend);
    else database.run('DELETE FROM ai_uses WHERE id = ?', use_id);
    if (error instanceof ReplyError) throw error;
    log_error(error);
    throw new AiFailedError();
  }
  recordSpend(database, use_id, outcome.spend);
  // The recipe that came of it has that id, and a use does not say which one it was for.
  if (!outcome.refusal) {
    database.run('UPDATE ai_uses SET request_id = NULL WHERE id = ?', use_id);
  }
  if (outcome.is_free && countFreeToday(database, member.id, now_ms) < MAX_FREE_PER_DAY) {
    database.run('UPDATE ai_uses SET is_free = 1 WHERE id = ?', use_id);
  }
  return outcome;
}

function isKnownRequest(database: Database, member_id: string, request_id: string): boolean {
  const row = database.get(
    'SELECT id FROM ai_uses WHERE member_id = ? AND request_id = ?',
    ...[member_id, request_id],
  );
  return row !== undefined;
}

function takeUse(
  database: Database,
  use: {
    member_id: string;
    tier: string;
    kind: UseKind;
    now_ms: number;
    is_free: boolean;
    request_id: string | undefined;
  },
): string {
  const id = randomUUID();
  database.run(
    `INSERT INTO ai_uses (id, member_id, tier, kind, used_at_ms, is_free, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ...[id, use.member_id, use.tier, use.kind, use.now_ms],
    ...[use.is_free ? 1 : 0, use.request_id ?? null],
  );
  return id;
}

function recordSpend(database: Database, use_id: string, spend: AiSpend): void {
  database.run(
    'UPDATE ai_uses SET model_id = ?, input_tokens = ?, output_tokens = ? WHERE id = ?',
    ...[spend.model_id, spend.input_tokens, spend.output_tokens, use_id],
  );
}
