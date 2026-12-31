import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';

import type { Database, Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { createToken, DAY_SECS, hashToken, TOKEN_LIFETIMES_SECS } from './tokens.ts';

const DAY_MS = DAY_SECS * 1000;
/** A session unused for this long has ended. `expires_at_ms` ends it 180 days after it began. */
const UNUSED_LIMIT_MS = 30 * DAY_MS;
const LIFETIME_MS = TOKEN_LIFETIMES_SECS.session * 1000;
/** SQL for a session's last use on record or, with none, when it began. */
const LAST_USE_MS = `coalesce(last_used_at_ms, expires_at_ms - ${LIFETIME_MS})`;

/** The member a request is from, as the database has them at this moment. */
export interface SignedInMember {
  id: string;
  household_id: string;
  email: string;
}

const memberRowSchema = z.object({
  id: z.string(),
  household_id: z.string(),
  email: z.string(),
});
const lastUseSchema = z.object({ last_use_ms: z.int() });

/** Starts a session, and removes every one that has ended, whoever's it was. */
export function startSession(
  database: Database,
  { member_id, now_ms }: { member_id: string; now_ms: number },
) {
  const { token, token_hash, expires_at_ms } = createToken('session', now_ms);
  database.run(
    `DELETE FROM sessions WHERE expires_at_ms <= ? OR ${LAST_USE_MS} <= ?`,
    ...[now_ms, now_ms - UNUSED_LIMIT_MS],
  );
  database.run(
    `INSERT INTO sessions (token_hash, member_id, expires_at_ms, last_used_at_ms)
     VALUES (?, ?, ?, ?)`,
    ...[token_hash, member_id, expires_at_ms, now_ms],
  );
  return { token, expires_at_ms };
}

/** Starts a session unless the password changed, or the member went, while it was being checked. */
export function startSessionIfUnchanged(
  database: Database,
  checked: { member_id: string; password_hash: string; now_ms: number },
) {
  return database.transaction(() => {
    const { member_id, password_hash } = checked;
    const member = database.get(
      'SELECT id FROM members WHERE id = ? AND password_hash = ?',
      ...[member_id, password_hash],
    );
    return member && startSession(database, checked);
  });
}

export function endSession(database: Database, request: Request): void {
  database.run('DELETE FROM sessions WHERE token_hash = ?', bearerTokenHash(request) ?? '');
}

/**
 * Records that a session is in use, a day or more after the last use on record. An earlier use
 * changes nothing, and neither does one that comes after the session has ended.
 */
export function recordUse(
  database: Database,
  { token_hash, now_ms }: { token_hash: string; now_ms: number },
): void {
  database.run(
    `UPDATE sessions SET last_used_at_ms = ?
     WHERE token_hash = ? AND expires_at_ms > ?
       AND ${LAST_USE_MS} <= ? AND ${LAST_USE_MS} > ?`,
    ...[now_ms, token_hash, now_ms, now_ms - DAY_MS, now_ms - UNUSED_LIMIT_MS],
  );
}

/**
 * Wraps a route that needs a member, and answers 401 without one. The member is read as the
 * handler starts: one that waits for something must check the household again when it writes.
 */
export function signedIn(
  { database, clock }: Pick<Ports, 'database' | 'clock'>,
  handler: (member: SignedInMember, request: Request, response: Response) => void | Promise<void>,
): RequestHandler {
  return (request, response) => {
    const token_hash = bearerTokenHash(request);
    const now_ms = clock.now().getTime();
    const row =
      token_hash &&
      database.get(
        `SELECT members.id, members.household_id, members.email, ${LAST_USE_MS} AS last_use_ms
         FROM sessions JOIN members ON members.id = sessions.member_id
         WHERE sessions.token_hash = ? AND sessions.expires_at_ms > ?
           AND ${LAST_USE_MS} > ?`,
        ...[token_hash, now_ms, now_ms - UNUSED_LIMIT_MS],
      );
    if (!row) throw new ReplyError(401, 'Sign in to continue.');
    const { last_use_ms } = lastUseSchema.parse(row);
    // Asked here too, so that most requests do not wait for the database's write lock.
    if (last_use_ms <= now_ms - DAY_MS) {
      recordUse(database, { token_hash, now_ms });
    }
    return handler(memberRowSchema.parse(row), request, response);
  };
}

function bearerTokenHash(request: Request): string | undefined {
  const token = /^Bearer (\S+)$/i.exec(request.get('authorization') ?? '')?.[1];
  return token && hashToken(token);
}
