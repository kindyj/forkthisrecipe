import { deleteHouseholdIfEmpty } from '../households/index.ts';
import type { Database } from '../ports/index.ts';
import type { SignedInMember } from './sessions.ts';

/** Deletes a member, and with the last one the household and everything in it. */
export function deleteAccount(database: Database, member: SignedInMember): void {
  const { id, household_id, email } = member;
  database.transaction(() => {
    database.run('DELETE FROM members WHERE id = ?', id);
    deleteHouseholdIfEmpty(database, household_id);
    // These hold the address without belonging to the member.
    database.run('DELETE FROM invitations WHERE email = ?', email);
    database.run('DELETE FROM sign_ups WHERE email = ?', email);
    database.run('DELETE FROM beta_testers WHERE email = ?', email);
  });
}
