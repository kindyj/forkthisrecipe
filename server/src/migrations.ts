import { z } from 'zod';

import type { Database } from './ports/index.ts';

const ACCOUNTS_AND_HOUSEHOLDS = `
  CREATE TABLE households (
    id TEXT PRIMARY KEY,
    created_at_ms INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE members (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    joined_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX members_by_household ON members (household_id);

  CREATE TABLE sign_ups (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sign_ups_by_email ON sign_ups (email);

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    expires_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_by_member ON sessions (member_id);

  CREATE TABLE password_resets (
    token_hash TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    expires_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX password_resets_by_member ON password_resets (member_id);

  CREATE TABLE invitations (
    token_hash TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    invited_by_member_id TEXT NOT NULL REFERENCES members (id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX invitations_by_household ON invitations (household_id);
  CREATE INDEX invitations_by_member ON invitations (invited_by_member_id);
  CREATE INDEX invitations_by_email ON invitations (email);
`;

/** A member's Google account, by the id Google gives it. Nothing else of it is kept but the address. */
const GOOGLE_IDENTITIES = `
  CREATE TABLE google_identities (
    google_account_id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL UNIQUE REFERENCES members (id) ON DELETE CASCADE
  ) STRICT;
`;

/** Add to the end. A migration that has reached the live site is never edited or moved. */
export const MIGRATIONS = [ACCOUNTS_AND_HOUSEHOLDS, GOOGLE_IDENTITIES];

const versionRowSchema = z.object({ user_version: z.int() });

/**
 * Brings the database to the newest schema. Its `user_version` counts the migrations it has had, and
 * is read inside the transaction, so that of two processes starting together only one migrates.
 */
export function migrate(database: Database, migrations = MIGRATIONS): void {
  // With foreign keys on, dropping a table to rebuild it would delete every row that cascades from
  // it. They cannot be turned off inside a transaction. https://sqlite.org/lang_altertable.html
  database.exec('PRAGMA foreign_keys = OFF');
  try {
    for (const [index, sql] of migrations.entries()) {
      database.transaction(() => {
        const { user_version } = versionRowSchema.parse(database.get('PRAGMA user_version'));
        if (index < user_version) return;
        database.exec(sql);
        checkReferences(database, index + 1);
        database.exec(`PRAGMA user_version = ${index + 1}`);
      });
    }
  } finally {
    database.exec('PRAGMA foreign_keys = ON');
  }
}

/** Does by hand what SQLite does while foreign keys are on. */
function checkReferences(database: Database, version: number): void {
  const tables = new Set(database.all('PRAGMA foreign_key_check').map(({ table }) => table));
  if (tables.size === 0) return;
  const names = [...tables].join(', ');
  throw new Error(`Migration ${version} leaves rows in ${names} that refer to nothing.`);
}
