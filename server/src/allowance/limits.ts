import type { AiAllowance, AllowanceTier } from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { SignedInMember } from '../auth/index.ts';
import type { Reader } from '../ports/index.ts';

export interface AllowanceLimits {
  /** Lower-cased. */
  admin_emails: string[];
  beta_uses_per_day: number;
  free_uses_per_month: number;
  /** For everybody but admins together. */
  site_uses_per_day: number;
}

/** A span of time that uses are counted in. */
export interface Window {
  starts_at_ms: number;
  ends_at_ms: number;
}

export type Standing = AiAllowance & {
  tier: AllowanceTier;
  /** What stands in the way when there are no uses left. */
  spent: 'own' | 'site' | null;
};

/** A use that was neither free nor given back. */
const COUNTED = 'is_free = 0 AND is_given_back = 0';

const countRowSchema = z.object({ uses: z.int() });

export function isAdmin(limits: AllowanceLimits, { email }: SignedInMember): boolean {
  return limits.admin_emails.includes(email);
}

/** What a member may still use at this moment. Days and months are UTC. */
export async function readStanding(
  database: Reader,
  limits: AllowanceLimits,
  { member, now_ms }: { member: SignedInMember; now_ms: number },
): Promise<Standing> {
  if (isAdmin(limits, member)) {
    return { tier: 'admin', uses_allowed: null, uses_left: null, renews_at_ms: null, spent: null };
  }
  const is_beta = await database.get(
    'SELECT email FROM beta_testers WHERE email = $1',
    member.email,
  );
  const day = utcDay(now_ms);
  const { tier, uses_allowed, window } = is_beta
    ? { tier: 'beta' as const, uses_allowed: limits.beta_uses_per_day, window: day }
    : { tier: 'free' as const, uses_allowed: limits.free_uses_per_month, window: utcMonth(now_ms) };

  const own_uses = await countUses(
    database,
    window,
    `${COUNTED} AND is_site_only = 0 AND member_id = $3 AND tier = $4`,
    member.id,
    tier,
  );
  const uses_left = Math.max(0, uses_allowed - own_uses);
  if (uses_left === 0) {
    return { tier, uses_allowed, uses_left, renews_at_ms: window.ends_at_ms, spent: 'own' };
  }
  const site_uses = await countUses(database, day, `${COUNTED} AND tier <> 'admin'`);
  if (site_uses >= limits.site_uses_per_day) {
    return { tier, uses_allowed, uses_left: 0, renews_at_ms: day.ends_at_ms, spent: 'site' };
  }
  return { tier, uses_allowed, uses_left, renews_at_ms: window.ends_at_ms, spent: null };
}

/** How often today the AI was asked something that took no use, for a member and for everybody. */
export async function countFreeToday(
  database: Reader,
  member_id: string,
  now_ms: number,
): Promise<{ own: number; site: number }> {
  const day = utcDay(now_ms);
  return {
    own: await countUses(database, day, 'is_free = 1 AND member_id = $3', member_id),
    site: await countUses(database, day, 'is_free = 1'),
  };
}

async function countUses(
  database: Reader,
  { starts_at_ms, ends_at_ms }: Window,
  condition: string,
  ...values: string[]
): Promise<number> {
  const row = await database.get(
    `SELECT count(*) AS uses FROM ai_uses
     WHERE used_at_ms >= $1 AND used_at_ms < $2 AND ${condition}`,
    ...[starts_at_ms, ends_at_ms, ...values],
  );
  return countRowSchema.parse(row).uses;
}

export function utcDay(now_ms: number): Window {
  const now = new Date(now_ms);
  const [year, month, day] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
  return { starts_at_ms: Date.UTC(year, month, day), ends_at_ms: Date.UTC(year, month, day + 1) };
}

function utcMonth(now_ms: number): Window {
  const now = new Date(now_ms);
  const [year, month] = [now.getUTCFullYear(), now.getUTCMonth()];
  return { starts_at_ms: Date.UTC(year, month), ends_at_ms: Date.UTC(year, month + 1) };
}
