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

/**
 * `sources` belong to the site. The rest belongs to a household, whose id is part of every key, so
 * that an id made on one household's device means nothing in another. A recipe and its current
 * version refer to each other, so that reference is checked only at the end of a transaction.
 */
const RECIPE_BOX = `
  CREATE TABLE sources (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('youtube', 'web')),
    canonical_url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    creator_name TEXT,
    creator_url TEXT,
    content TEXT NOT NULL,
    is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    imported_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL
  ) STRICT;
  CREATE INDEX sources_by_member ON sources (imported_by_member_id);

  CREATE TABLE removal_requests (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    contact_email TEXT,
    requested_at_ms INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX removal_requests_by_source ON removal_requests (source_id);

  CREATE TABLE recipes (
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    source_id TEXT REFERENCES sources (id) ON DELETE SET NULL,
    current_version_id TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    added_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    PRIMARY KEY (household_id, id),
    UNIQUE (household_id, source_id),
    FOREIGN KEY (household_id, id, current_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)
      ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
  ) STRICT;
  CREATE INDEX recipes_by_time ON recipes (household_id, created_at_ms, id);
  CREATE INDEX recipes_by_source ON recipes (source_id);
  CREATE INDEX recipes_by_member ON recipes (added_by_member_id);

  CREATE TABLE recipe_versions (
    household_id TEXT NOT NULL,
    id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    content TEXT NOT NULL,
    change_summary TEXT,
    made_by TEXT NOT NULL CHECK (made_by IN ('import', 'member', 'ai')),
    created_at_ms INTEGER NOT NULL,
    made_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    PRIMARY KEY (household_id, id),
    UNIQUE (household_id, recipe_id, id),
    UNIQUE (household_id, recipe_id, version_number),
    FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX recipe_versions_by_member ON recipe_versions (made_by_member_id);

  CREATE TABLE cookings (
    household_id TEXT NOT NULL,
    id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    cooked_at_ms INTEGER NOT NULL,
    utc_offset_mins INTEGER NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('make_again', 'fine', 'never_again')),
    change_note TEXT,
    next_time_note TEXT,
    next_time_state TEXT NOT NULL CHECK (next_time_state IN ('none', 'open', 'done', 'dismissed')),
    new_version_id TEXT,
    logged_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    PRIMARY KEY (household_id, id),
    CHECK ((next_time_note IS NULL) = (next_time_state = 'none')),
    FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id) ON DELETE CASCADE,
    FOREIGN KEY (household_id, recipe_id, version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id) ON DELETE CASCADE,
    FOREIGN KEY (household_id, recipe_id, new_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX cookings_by_time ON cookings (household_id, recipe_id, cooked_at_ms, id);
  CREATE INDEX cookings_by_version ON cookings (household_id, recipe_id, version_id);
  CREATE INDEX cookings_by_new_version ON cookings (household_id, recipe_id, new_version_id);
  CREATE INDEX cookings_by_member ON cookings (logged_by_member_id);

  CREATE TABLE beta_testers (
    email TEXT PRIMARY KEY,
    added_at_ms INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE ai_uses (
    id TEXT PRIMARY KEY,
    member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    tier TEXT NOT NULL CHECK (tier IN ('admin', 'beta', 'free')),
    kind TEXT NOT NULL CHECK (kind IN ('link', 'text', 'cooking')),
    used_at_ms INTEGER NOT NULL,
    model_id TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER
  ) STRICT;
  CREATE INDEX ai_uses_by_member ON ai_uses (member_id, used_at_ms);
  CREATE INDEX ai_uses_by_time ON ai_uses (used_at_ms);
`;

/**
 * A version has one check at most, the latest. `ai_uses` is made again, as it was but for one more
 * kind, because the rule on a column cannot be changed in place.
 */
const VERSION_CHECKS = `
  CREATE TABLE version_checks (
    household_id TEXT NOT NULL,
    version_id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    findings TEXT NOT NULL,
    checked_at_ms INTEGER NOT NULL,
    PRIMARY KEY (household_id, version_id),
    FOREIGN KEY (household_id, recipe_id, version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE new_ai_uses (
    id TEXT PRIMARY KEY,
    member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    tier TEXT NOT NULL CHECK (tier IN ('admin', 'beta', 'free')),
    kind TEXT NOT NULL CHECK (kind IN ('link', 'text', 'cooking', 'check')),
    used_at_ms INTEGER NOT NULL,
    model_id TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER
  ) STRICT;
  INSERT INTO new_ai_uses
    SELECT id, member_id, tier, kind, used_at_ms, model_id, input_tokens, output_tokens
    FROM ai_uses;
  DROP TABLE ai_uses;
  ALTER TABLE new_ai_uses RENAME TO ai_uses;
  CREATE INDEX ai_uses_by_member ON ai_uses (member_id, used_at_ms);
  CREATE INDEX ai_uses_by_time ON ai_uses (used_at_ms);
`;

/**
 * `recipe_versions` is made again, as it was but for `made_from_version_id`, because a column cannot
 * be added together with a reference of several columns. That reference has no action on delete: a
 * recipe's versions all go in one statement, and SQLite follows a chain of cascades only 1000 deep.
 */
const VERSIONS_MADE_FROM = `
  CREATE TABLE new_recipe_versions (
    household_id TEXT NOT NULL,
    id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    content TEXT NOT NULL,
    change_summary TEXT,
    made_by TEXT NOT NULL CHECK (made_by IN ('import', 'member', 'ai')),
    created_at_ms INTEGER NOT NULL,
    made_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    made_from_version_id TEXT,
    PRIMARY KEY (household_id, id),
    UNIQUE (household_id, recipe_id, id),
    UNIQUE (household_id, recipe_id, version_number),
    FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id) ON DELETE CASCADE,
    FOREIGN KEY (household_id, recipe_id, made_from_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)
  ) STRICT;
  INSERT INTO new_recipe_versions (household_id, id, recipe_id, version_number, content,
      change_summary, made_by, created_at_ms, made_by_member_id)
    SELECT household_id, id, recipe_id, version_number, content,
      change_summary, made_by, created_at_ms, made_by_member_id
    FROM recipe_versions;
  DROP TABLE recipe_versions;
  ALTER TABLE new_recipe_versions RENAME TO recipe_versions;
  CREATE INDEX recipe_versions_by_member ON recipe_versions (made_by_member_id);
  CREATE INDEX recipe_versions_by_made_from
    ON recipe_versions (household_id, recipe_id, made_from_version_id);
`;

/**
 * What a member chose to put in their Kroger cart, kept while the browser is at Kroger. It is the
 * member's own and not the household's, so it goes with the member. `recipe_id` is only where to
 * come back to, so a recipe deleted meanwhile does not matter.
 */
const KROGER_TRIPS = `
  CREATE TABLE kroger_trips (
    state_hash TEXT PRIMARY KEY,
    member_id TEXT NOT NULL UNIQUE REFERENCES members (id) ON DELETE CASCADE,
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    code_verifier TEXT NOT NULL,
    items TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    returns_to TEXT NOT NULL CHECK (returns_to IN ('website', 'app')),
    expires_at_ms INTEGER NOT NULL
  ) STRICT;
`;

/**
 * A household's report that a source was read wrong, one for each mistake, kept with its recipe.
 * `mistake_key` is the same for two reports of the same mistake. `ai_uses` is made again for one more
 * kind, and to say which uses count for the site and not for the member who asked.
 */
const MISTAKE_REPORTS = `
  CREATE TABLE mistake_reports (
    household_id TEXT NOT NULL,
    id TEXT NOT NULL,
    recipe_id TEXT NOT NULL,
    mistake_key TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('confirmed', 'not_confirmed', 'not_read')),
    reported_at_ms INTEGER NOT NULL,
    reported_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    PRIMARY KEY (household_id, id),
    UNIQUE (household_id, recipe_id, mistake_key),
    FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX mistake_reports_by_mistake ON mistake_reports (mistake_key);
  CREATE INDEX mistake_reports_by_member ON mistake_reports (reported_by_member_id);

  CREATE TABLE new_ai_uses (
    id TEXT PRIMARY KEY,
    member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    tier TEXT NOT NULL CHECK (tier IN ('admin', 'beta', 'free')),
    kind TEXT NOT NULL CHECK (kind IN ('link', 'text', 'cooking', 'check', 'report')),
    used_at_ms INTEGER NOT NULL,
    model_id TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    is_site_only INTEGER NOT NULL DEFAULT 0 CHECK (is_site_only IN (0, 1))
  ) STRICT;
  INSERT INTO new_ai_uses (id, member_id, tier, kind, used_at_ms, model_id, input_tokens,
      output_tokens)
    SELECT id, member_id, tier, kind, used_at_ms, model_id, input_tokens, output_tokens
    FROM ai_uses;
  DROP TABLE ai_uses;
  ALTER TABLE new_ai_uses RENAME TO ai_uses;
  CREATE INDEX ai_uses_by_member ON ai_uses (member_id, used_at_ms);
  CREATE INDEX ai_uses_by_time ON ai_uses (used_at_ms);
`;

/** Add to the end. A migration that has reached the live site is never edited or moved. */
export const MIGRATIONS = [
  ACCOUNTS_AND_HOUSEHOLDS,
  GOOGLE_IDENTITIES,
  RECIPE_BOX,
  VERSION_CHECKS,
  VERSIONS_MADE_FROM,
  KROGER_TRIPS,
  MISTAKE_REPORTS,
];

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
