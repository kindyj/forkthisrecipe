import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';

import type { Database, Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { createToken, hashToken } from './tokens.ts';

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

export function startSession(
  database: Database,
  { member_id, now_ms }: { member_id: string; now_ms: number },
) {
  const { token, token_hash, expires_at_ms } = createToken('session', now_ms);
  database.run('DELETE FROM sessions WHERE expires_at_ms <= ?', now_ms);
  database.run(
    'INSERT INTO sessions (token_hash, member_id, expires_at_ms) VALUES (?, ?, ?)',
    ...[token_hash, member_id, expires_at_ms],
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
 * Wraps a route that needs a member, and answers 401 without one. The member is read as the
 * handler starts: one that waits for something must check the household again when it writes.
 */
export function signedIn(
  { database, clock }: Pick<Ports, 'database' | 'clock'>,
  handler: (member: SignedInMember, request: Request, response: Response) => void | Promise<void>,
): RequestHandler {
  return (request, response) => {
    const token_hash = bearerTokenHash(request);
    const row =
      token_hash &&
      database.get(
        `SELECT members.id, members.household_id, members.email
         FROM sessions JOIN members ON members.id = sessions.member_id
         WHERE sessions.token_hash = ? AND sessions.expires_at_ms > ?`,
        ...[token_hash, clock.now().getTime()],
      );
    if (!row) throw new ReplyError(401, 'Sign in to continue.');
    return handler(memberRowSchema.parse(row), request, response);
  };
}

function bearerTokenHash(request: Request): string | undefined {
  const token = /^Bearer (\S+)$/i.exec(request.get('authorization') ?? '')?.[1];
  return token && hashToken(token);
}
