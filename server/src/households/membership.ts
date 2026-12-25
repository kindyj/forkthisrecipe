import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { Database } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';

interface MemberInHousehold {
  id: string;
  household_id: string;
  email: string;
}

const memberRowsSchema = z.array(
  z.object({ id: z.string(), email: z.string(), joined_at_ms: z.int() }),
);

export function createHousehold(database: Database, now_ms: number): string {
  const id = randomUUID();
  database.run('INSERT INTO households (id, created_at_ms) VALUES (?, ?)', id, now_ms);
  return id;
}

/** The household's members, the longest-standing first. */
export function listMembers(database: Database, household_id: string) {
  const rows = database.all(
    `SELECT id, email, joined_at_ms FROM members WHERE household_id = ?
     ORDER BY joined_at_ms, id`,
    household_id,
  );
  return memberRowsSchema.parse(rows);
}

/**
 * Puts a member in another household. Invitations they sent from the old one end, as do any to
 * return to it, and it is deleted if it is now empty. Call it inside a transaction.
 */
export function moveMember(
  database: Database,
  { id, household_id: old_household_id, email }: MemberInHousehold,
  { household_id, now_ms }: { household_id: string; now_ms: number },
): void {
  database.run(
    'DELETE FROM invitations WHERE household_id = ? AND (invited_by_member_id = ? OR email = ?)',
    ...[old_household_id, id, email],
  );
  database.run(
    'UPDATE members SET household_id = ?, joined_at_ms = ? WHERE id = ?',
    ...[household_id, now_ms, id],
  );
  deleteHouseholdIfEmpty(database, old_household_id);
}

/** Answers 409 to a member who left the household, or whose account went, during a wait. */
export class LeftHouseholdError extends ReplyError {
  constructor() {
    super(409, 'You left the household before this was saved. Try again.');
  }
}

/**
 * Answers 409 if the member has left the household, or their account is gone. For a write that
 * follows a wait: call it in the same transaction.
 */
export function checkStillInHousehold(database: Database, member: MemberInHousehold): void {
  const { id, household_id } = member;
  const row = database.get(
    'SELECT id FROM members WHERE id = ? AND household_id = ?',
    ...[id, household_id],
  );
  if (!row) throw new LeftHouseholdError();
}

/** Deletes a household nobody can reach any more. What it recorded cascades. */
export function deleteHouseholdIfEmpty(database: Database, household_id: string): void {
  database.run(
    `DELETE FROM households WHERE id = ?
     AND NOT EXISTS (SELECT 1 FROM members WHERE household_id = households.id)`,
    household_id,
  );
}
