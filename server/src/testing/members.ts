import assert from 'node:assert/strict';

import { createMember, startSession } from '../auth/index.ts';
import type { TestServer } from './test-server.ts';

export type TestMember = ReturnType<typeof addMember>;

/**
 * A signed-in member in a household of their own, or in `household_id`. Each joins a second after
 * the one before. Their password is not usable: a test of signing in goes through the routes.
 */
export function addMember(server: TestServer, email: string, household_id?: string) {
  const { database, clock } = server;
  clock.advance(1000);
  const now_ms = clock.now().getTime();
  const member = createMember(database, { email, password_hash: 'unusable', now_ms });
  if (household_id !== undefined) {
    database.run('UPDATE members SET household_id = ? WHERE id = ?', household_id, member.id);
    database.run('DELETE FROM households WHERE id = ?', member.household_id);
  }
  const { token } = startSession(database, { member_id: member.id, now_ms });
  return {
    id: member.id,
    email,
    household_id: household_id ?? member.household_id,
    token,
    api: (method: string, path: string, body?: unknown) =>
      server.api(method, path, { token, body }),
  };
}

/** The token in the link of the newest message to an address. */
export function mailedToken({ mail }: TestServer, email: string): string {
  const message = mail.sent.findLast(({ to }) => to === email);
  const token = /#token=(\S+)/.exec(message?.text ?? '')?.[1];
  assert.ok(token, `a link sent to ${email}`);
  return token;
}
