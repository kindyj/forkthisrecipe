import { randomUUID } from 'node:crypto';

import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import {
  AiSentError,
  type AiSpend,
  type Ports,
  type Reader,
  type Transaction,
} from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import {
  countFreeToday,
  isAdmin,
  readStanding,
  type AllowanceLimits,
  type Standing,
} from './limits.ts';

export type UseKind = 'link' | 'text' | 'pictures' | 'recreation' | 'cooking' | 'check' | 'report';

export interface AllowanceOptions extends Pick<Ports, 'database' | 'async_database' | 'clock'> {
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
        : `You have used your ${uses_allowed} imports for ${tier === 'beta' ? 'today' : 'this month'}.`;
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
  constructor(kind: UseKind) {
    const what = kind === 'recreation' ? 'write a recipe for that dish' : 'read that';
    super(503, `The AI could not ${what} just now. Try again later, or type the recipe in.`);
  }
}

/** A refusal that took a use, and says so. An admin is told nothing, whose uses are not counted. */
export function afterUse(
  { allowance_limits }: Pick<AllowanceOptions, 'allowance_limits'>,
  member: SignedInMember,
  refusal: ReplyError,
): ReplyError {
  if (isAdmin(allowance_limits, member)) return refusal;
  const { status, message, retry_after_secs } = refusal;
  return new ReplyError(status, `${message} This took one of your imports.`, retry_after_secs);
}

/** More than these in a day are uses of who asks, because the AI is paid for each. */
const MAX_FREE_PER_DAY = { member: 5, site: 200 };

interface UseOutcome {
  spend: AiSpend;
  /** Whether it is given back to the member, though the AI was paid. */
  is_given_back?: boolean;
}

interface Use<Outcome> {
  member: SignedInMember;
  kind: UseKind;
  /** Writes that are kept if the use can be taken, and are not made if it cannot. */
  writeFirst?: (transaction: Transaction) => void | Promise<void>;
  /**
   * Whether what came back takes none of the member's uses. Asked inside the transaction that settles
   * the use, so that it goes by what is there then.
   */
  isFree?: (outcome: Outcome) => boolean;
  /** Whether what came back counts for the site's day only, and not for the member. */
  isSiteOnly?: (outcome: Outcome) => boolean;
}

/**
 * Asks the AI on a member's behalf and counts it as one use. The use is taken before asking, so that
 * requests sent together cannot pass the limit, and given back unless the AI may have been paid.
 * The caller may have waited for a page first, so the member is checked again as it is taken.
 */
export async function useAi<Outcome extends UseOutcome>(
  { database, async_database, clock, allowance_limits, log_error }: AllowanceOptions,
  { member, kind, writeFirst, isFree, isSiteOnly = () => false }: Use<Outcome>,
  ask: () => Promise<Outcome>,
): Promise<Outcome> {
  const now_ms = clock.now().getTime();
  const use_id = await async_database.transaction(async (transaction) => {
    // Households are on the sync port still, which is the same connection.
    checkStillInHousehold(database, member);
    const standing = await readStanding(transaction, allowance_limits, { member, now_ms });
    if (standing.spent) throw new OutOfAllowanceError(standing, now_ms);
    await writeFirst?.(transaction);
    return takeUse(transaction, { member_id: member.id, tier: standing.tier, kind, now_ms });
  });

  let outcome: Outcome;
  try {
    outcome = await ask();
  } catch (error) {
    if (error instanceof AiSentError) await recordSpend(async_database, use_id, error.spend);
    else await async_database.run('DELETE FROM ai_uses WHERE id = $1', use_id);
    if (error instanceof ReplyError) throw error;
    log_error(error);
    const failed = new AiFailedError(kind);
    const is_kept = error instanceof AiSentError;
    throw is_kept && kind === 'recreation'
      ? afterUse({ allowance_limits }, member, failed)
      : failed;
  }
  // Worked out before the transaction, which waits for nothing but the database.
  const is_site_only = isSiteOnly(outcome);
  await async_database.transaction(async (transaction) => {
    await recordSpend(transaction, use_id, outcome.spend);
    if (outcome.is_given_back) {
      await transaction.run('UPDATE ai_uses SET is_given_back = 1 WHERE id = $1', use_id);
    } else if (isFree?.(outcome) && (await hasFreeLeft(transaction, member.id, now_ms))) {
      await transaction.run('UPDATE ai_uses SET is_free = 1 WHERE id = $1', use_id);
    }
    if (is_site_only) {
      await transaction.run('UPDATE ai_uses SET is_site_only = 1 WHERE id = $1', use_id);
    }
  });
  return outcome;
}

async function hasFreeLeft(database: Reader, member_id: string, now_ms: number): Promise<boolean> {
  const free = await countFreeToday(database, member_id, now_ms);
  return free.own < MAX_FREE_PER_DAY.member && free.site < MAX_FREE_PER_DAY.site;
}

async function takeUse(
  database: Transaction,
  use: { member_id: string; tier: string; kind: UseKind; now_ms: number },
): Promise<string> {
  const id = randomUUID();
  await database.run(
    'INSERT INTO ai_uses (id, member_id, tier, kind, used_at_ms) VALUES ($1, $2, $3, $4, $5)',
    ...[id, use.member_id, use.tier, use.kind, use.now_ms],
  );
  return id;
}

async function recordSpend(database: Transaction, use_id: string, spend: AiSpend): Promise<void> {
  await database.run(
    'UPDATE ai_uses SET model_id = $1, input_tokens = $2, output_tokens = $3 WHERE id = $4',
    ...[spend.model_id, spend.input_tokens, spend.output_tokens, use_id],
  );
}
