import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { migrate, MIGRATIONS } from './migrations.ts';
import type { Database } from './ports/index.ts';
import { openSqliteDatabase } from './ports/sqlite-database.ts';
import { tablesNotDeletedWithHousehold } from './testing/schema-walk.ts';

function migratedDatabase() {
  const database = openSqliteDatabase(':memory:');
  migrate(database);
  return database;
}

test('migrating twice changes nothing and keeps the rows', () => {
  const database = migratedDatabase();
  database.run("INSERT INTO households (id, created_at_ms) VALUES ('h', 1)");
  migrate(database);
  assert.equal(database.all('SELECT id FROM households').length, 1);
});

const REBUILD_HOUSEHOLDS = `
  CREATE TABLE new_households (
    id TEXT PRIMARY KEY,
    created_at_ms INTEGER NOT NULL
  ) STRICT;
  INSERT INTO new_households SELECT id, created_at_ms FROM households;
  DROP TABLE households;
  ALTER TABLE new_households RENAME TO households;`;

function databaseWithMember() {
  const database = migratedDatabase();
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);`);
  return database;
}

test('a migration that rebuilds a table keeps the rows that refer to it', () => {
  const database = databaseWithMember();

  migrate(database, [...MIGRATIONS, REBUILD_HOUSEHOLDS]);

  assert.equal(database.all('SELECT id FROM members').length, 1);
  database.run('DELETE FROM households');
  assert.equal(database.all('SELECT id FROM members').length, 0);
});

test('a migration that leaves a row referring to nothing is undone, and the rules stay on', () => {
  const database = databaseWithMember();

  assert.throws(
    () => migrate(database, [...MIGRATIONS, 'DELETE FROM households']),
    /leaves rows in members/,
  );

  assert.equal(database.all('SELECT id FROM households').length, 1);
  assert.equal(database.get('PRAGMA user_version')?.user_version, MIGRATIONS.length);
  assert.throws(
    () => database.run("INSERT INTO members VALUES ('d', 'none', 'b@example.test', 'hash', 1)"),
    /FOREIGN KEY/,
  );
});

test('a migration another process has just made is not made again', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'forkthisrecipe-database-'));
  const path = join(folder, 'test.db');
  const [first, second] = [openSqliteDatabase(path), openSqliteDatabase(path)];
  t.after(async () => {
    first.close();
    second.close();
    await rm(folder, { recursive: true });
  });
  const migratedMeanwhile: Database = {
    ...second,
    transaction(work) {
      migrate(first);
      return second.transaction(work);
    },
  };

  migrate(migratedMeanwhile);

  assert.equal(second.get('PRAGMA user_version')?.user_version, MIGRATIONS.length);
});

/** Every row the tables of an earlier schema can hold for one household, and a sign-up. */
const ROWS_BEFORE_GOOGLE = `
  INSERT INTO households VALUES ('h', 1);
  INSERT INTO members VALUES ('c', 'h', 'ada@example.com', 'hash', 1);
  INSERT INTO members VALUES ('d', 'h', 'bob@example.com', 'hash', 2);
  INSERT INTO sign_ups VALUES ('t1', 'eve@example.com', 'hash', 9);
  INSERT INTO sessions VALUES ('t2', 'c', 9);
  INSERT INTO password_resets VALUES ('t3', 'c', 9);
  INSERT INTO invitations VALUES ('t4', 'h', 'c', 'eve@example.com', 9);`;
const MIGRATIONS_BEFORE_GOOGLE = 1;

test('adding Google identities to a database in use keeps every row as it was', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'forkthisrecipe-database-'));
  const path = join(folder, 'test.db');
  const everyRow = (database: Database) =>
    database
      .all("SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .filter(({ name }) => name !== 'google_identities')
      .map(({ name, sql }) => ({ sql, rows: database.all(`SELECT * FROM ${String(name)}`) }));
  const earlier = openSqliteDatabase(path);
  migrate(earlier, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_GOOGLE));
  earlier.exec(ROWS_BEFORE_GOOGLE);
  const before = everyRow(earlier);
  assert.ok(before.every(({ rows }) => rows.length > 0));
  earlier.close();

  const database = openSqliteDatabase(path);
  t.after(async () => {
    database.close();
    await rm(folder, { recursive: true });
  });
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_GOOGLE + 1));

  assert.deepEqual(everyRow(database), before);
  database.run("INSERT INTO google_identities VALUES ('g', 'c')");
  database.run("DELETE FROM members WHERE id = 'c'");
  assert.deepEqual(database.all('SELECT * FROM google_identities'), []);
});

test('a Google account belongs to one member, and a member has one at most', () => {
  const database = databaseWithMember();
  database.run("INSERT INTO members VALUES ('d', 'h', 'bob@example.test', 'hash', 1)");
  const add = (google_account_id: string, member_id: string) =>
    database.run('INSERT INTO google_identities VALUES (?, ?)', google_account_id, member_id);

  add('g', 'c');

  assert.throws(() => add('g', 'd'), /UNIQUE/);
  assert.throws(() => add('another', 'c'), /UNIQUE/);
  assert.throws(() => add('another', 'nobody'), /FOREIGN KEY/);
});

/** One row in each table of the recipe box, in the household of members `c` and `d`. */
const RECIPE_BOX_ROWS = `
  INSERT INTO members VALUES ('d', 'h', 'bob@example.test', 'hash', 2);
  INSERT INTO sources VALUES ('s', 'web', 'https://example.com/', 'T', NULL, NULL, '{}', 0, 1, 'c');
  INSERT INTO removal_requests VALUES ('q', 's', 'mine', NULL, 1);
  INSERT INTO beta_testers VALUES ('ada@example.test', 1);
  INSERT INTO ai_uses VALUES ('u', 'c', 'beta', 'link', 1, 'model', 1, 1, 0, 0, 0);
  BEGIN;
  INSERT INTO recipes VALUES ('h', 'r', 's', 'v', 1, 'c', 0, NULL, NULL);
  INSERT INTO recipe_versions VALUES ('h', 'v', 'r', 1, '{}', NULL, 'import', 1, 'c', NULL);
  INSERT INTO cookings VALUES ('h', 'k', 'r', 'v', 1, 0, 'fine', 'a', 'b', 'open', 'v', 'c');
  INSERT INTO version_checks VALUES ('h', 'v', 'r', '{}', 1);
  INSERT INTO mistake_reports VALUES ('h', 'm', 'r', 'k', 'not_read', 1, 'c');
  COMMIT;`;

test("deleting a member keeps the household's recipes and the site's rows, without the name", () => {
  const database = databaseWithMember();
  database.exec(RECIPE_BOX_ROWS);

  database.run("DELETE FROM members WHERE id = 'c'");

  for (const [table, column] of [
    ['sources', 'imported_by_member_id'],
    ['ai_uses', 'member_id'],
    ['recipes', 'added_by_member_id'],
    ['recipe_versions', 'made_by_member_id'],
    ['cookings', 'logged_by_member_id'],
    ['mistake_reports', 'reported_by_member_id'],
  ]) {
    assert.deepEqual(database.all(`SELECT ${column} AS member FROM ${table}`), [
      Object.assign(Object.create(null), { member: null }),
    ]);
  }
});

test("deleting a household deletes its recipes, and the site's rows stay", () => {
  const database = databaseWithMember();
  database.exec(RECIPE_BOX_ROWS);

  database.run('DELETE FROM households');

  const rowCount = (table: string) => database.all(`SELECT 1 FROM ${table}`).length;
  const box_tables = ['recipes', 'recipe_versions', 'cookings', 'version_checks'];
  assert.deepEqual(box_tables.map(rowCount), [0, 0, 0, 0]);
  assert.equal(rowCount('mistake_reports'), 0);
  const site_tables = ['sources', 'removal_requests', 'beta_testers', 'ai_uses'];
  assert.deepEqual(site_tables.map(rowCount), [1, 1, 1, 1]);
});

const MIGRATIONS_BEFORE_CHECKS = 3;

test('adding checks keeps every use of the AI, its rules and its indexes', () => {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_CHECKS));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    INSERT INTO ai_uses VALUES ('u', 'c', 'beta', 'link', 1, 'model', 2, 3);
    INSERT INTO ai_uses VALUES ('w', NULL, 'free', 'cooking', 4, NULL, NULL, NULL);`);
  const uses = () => database.all('SELECT * FROM ai_uses ORDER BY id');
  const indexes = () =>
    database.all("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name LIKE 'ai_%'");
  const [uses_before, indexes_before] = [uses(), indexes()];
  const add = (id: string, kind: string) => () =>
    database.run("INSERT INTO ai_uses VALUES (?, 'c', 'free', ?, 5, NULL, NULL, NULL)", id, kind);
  assert.throws(add('x', 'check'), /CHECK/);

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_CHECKS + 1));

  assert.deepEqual(uses(), uses_before);
  assert.equal(indexes_before.length, 2);
  assert.deepEqual(indexes(), indexes_before);
  add('x', 'check')();
  assert.throws(add('y', 'taste'), /CHECK/);
  database.run("DELETE FROM members WHERE id = 'c'");
  assert.ok(uses().every(({ member_id }) => member_id === null));
});

const MIGRATIONS_BEFORE_MADE_FROM = 4;

test('recording what a version was made from keeps every row, rule and index', () => {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_MADE_FROM));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    BEGIN;
    INSERT INTO recipes VALUES ('h', 'r', NULL, 'w', 1, 'c');
    INSERT INTO recipe_versions VALUES ('h', 'v', 'r', 1, '{"a":1}', NULL, 'import', 1, 'c');
    INSERT INTO recipe_versions VALUES ('h', 'w', 'r', 2, '{"a":2}', 'Less', 'ai', 2, NULL);
    INSERT INTO cookings VALUES ('h', 'k', 'r', 'v', 1, 0, 'fine', 'a', 'b', 'open', 'w', 'c');
    INSERT INTO version_checks VALUES ('h', 'v', 'r', '{}', 1);
    COMMIT;`);
  const box = () =>
    ['recipes', 'cookings', 'version_checks'].map((table) =>
      database.all(`SELECT * FROM ${table}`),
    );
  const versions = () => database.all('SELECT * FROM recipe_versions ORDER BY id');
  const [box_before, versions_before] = [box(), versions()];

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_MADE_FROM + 1));

  assert.deepEqual(box(), box_before);
  const unrecorded = { made_from_version_id: null };
  assert.deepEqual(
    versions().map((row) => ({ ...row })),
    versions_before.map((row) => ({ ...row, ...unrecorded })),
  );
  const indexes = database.all(
    "SELECT name FROM sqlite_schema WHERE type = 'index' AND name LIKE 'recipe_versions_by_%'",
  );
  assert.deepEqual(indexes.map(({ name }) => name).sort(), [
    'recipe_versions_by_made_from',
    'recipe_versions_by_member',
  ]);
  assert.throws(() => database.run("UPDATE recipe_versions SET made_by = 'x'"), /CHECK/);
  assert.throws(() => database.run('UPDATE recipe_versions SET version_number = 1'), /UNIQUE/);
  database.run("DELETE FROM members WHERE id = 'c'");
  assert.ok(versions().every(({ made_by_member_id }) => made_by_member_id === null));
  database.run('DELETE FROM recipes');
  assert.deepEqual([...box(), versions()], [[], [], [], []]);
});

test('a version is made from one of its own recipe and household', () => {
  const database = databaseWithMember();
  database.exec(RECIPE_BOX_ROWS);
  database.exec(`
    INSERT INTO households VALUES ('i', 1);
    BEGIN;
    INSERT INTO recipes VALUES ('h', 'other', NULL, 'x', 1, NULL, 0, NULL, NULL);
    INSERT INTO recipe_versions VALUES ('h', 'x', 'other', 1, '{}', NULL, 'member', 1, NULL, NULL);
    INSERT INTO recipes VALUES ('i', 'r', NULL, 'y', 1, NULL, 0, NULL, NULL);
    INSERT INTO recipe_versions VALUES ('i', 'y', 'r', 1, '{}', NULL, 'member', 1, NULL, NULL);
    COMMIT;`);
  const add = (made_from_version_id: string) =>
    database.run(
      "INSERT INTO recipe_versions VALUES ('h', 'w', 'r', 2, '{}', 'a', 'member', 1, NULL, ?)",
      made_from_version_id,
    );

  for (const version_id of ['x', 'y', 'none']) assert.throws(() => add(version_id), /FOREIGN KEY/);
  add('v');
});

for (const [name, sql] of [
  ['recipe', 'DELETE FROM recipes'],
  ['household', 'DELETE FROM households'],
] as const) {
  // SQLite follows a chain of cascades only 1000 rows deep.
  test(`a ${name} is deleted with a long line of versions, each made from the last`, () => {
    const database = databaseWithMember();
    database.exec(RECIPE_BOX_ROWS);
    database.exec(`
      WITH RECURSIVE numbers (n) AS (SELECT 2 UNION ALL SELECT n + 1 FROM numbers WHERE n < 1500)
      INSERT INTO recipe_versions
      SELECT 'h', 'v' || n, 'r', n, '{}', 'a', 'member', 1, 'c', iif(n = 2, 'v', 'v' || (n - 1))
      FROM numbers;`);

    database.run(sql);

    assert.deepEqual(database.all('SELECT id FROM recipe_versions'), []);
  });
}

test('a recipe always has a current version, and it is one of its own', () => {
  const database = databaseWithMember();
  database.exec(RECIPE_BOX_ROWS);
  const change = (sql: string) => () => database.transaction(() => database.run(sql));

  assert.throws(
    change("INSERT INTO recipes VALUES ('h', 'x', NULL, 'v', 1, NULL, 0, NULL, NULL)"),
    /FOREIGN KEY/,
  );
  assert.throws(change("UPDATE recipes SET current_version_id = 'none'"), /FOREIGN KEY/);
});

test('every table holding household data is deleted with its household', () => {
  assert.deepEqual(tablesNotDeletedWithHousehold(migratedDatabase()), []);
});

const BAD_TABLES = {
  'has no reference': 'household_id TEXT NOT NULL',
  'does not cascade': 'household_id TEXT NOT NULL REFERENCES households (id)',
  'may have no household': 'household_id TEXT REFERENCES households (id) ON DELETE CASCADE',
  'blocks the deletion of a member': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    member_id TEXT REFERENCES members (id)`,
  'refers to its own rows without naming the household': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    id TEXT PRIMARY KEY,
    earlier_id TEXT REFERENCES bad (id)`,
  'stops the deletion of its own rows at once': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    earlier_id TEXT,
    PRIMARY KEY (household_id, id),
    FOREIGN KEY (household_id, earlier_id) REFERENCES bad (household_id, id) ON DELETE RESTRICT`,
  'keeps a member from being deleted before another': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    invited_by_id TEXT,
    PRIMARY KEY (household_id, id),
    FOREIGN KEY (household_id, invited_by_id) REFERENCES bad (household_id, id)`,
  'keeps a recipe from being deleted before its copy': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    copied_from_id TEXT,
    added_by_member_id TEXT REFERENCES members (id) ON DELETE SET NULL,
    PRIMARY KEY (household_id, id),
    FOREIGN KEY (household_id, copied_from_id) REFERENCES bad (household_id, id)`,
  'keeps a row of another table from being deleted': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    recipe_id TEXT,
    FOREIGN KEY (household_id, recipe_id) REFERENCES recipes (household_id, id)`,
  'needs a member it would lose': `
    household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members (id) ON DELETE SET NULL`,
};

for (const [reason, columns] of Object.entries(BAD_TABLES)) {
  test(`the schema walk reports a table that ${reason}`, () => {
    const database = migratedDatabase();
    database.exec(`CREATE TABLE bad (${columns}) STRICT`);
    assert.deepEqual(tablesNotDeletedWithHousehold(database), ['bad']);
  });
}

test('the schema walk accepts a table that reaches the household through another', () => {
  const database = migratedDatabase();
  database.exec(`
    CREATE TABLE shelves (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
      member_id TEXT REFERENCES members (id) ON DELETE SET NULL
    ) STRICT;
    CREATE TABLE jars (shelf_id TEXT NOT NULL REFERENCES shelves (id) ON DELETE CASCADE) STRICT;`);
  assert.deepEqual(tablesNotDeletedWithHousehold(database), []);
});

const MIGRATIONS_BEFORE_MODALITY = 6;

test('a trip to Kroger open during the change keeps its row, and says no pickup or delivery', () => {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_MODALITY));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    INSERT INTO kroger_trips VALUES ('s', 'c', 'h', 'v', '[]', 'r', 'app', 1);`);
  const trips = () => database.all('SELECT * FROM kroger_trips').map((row) => ({ ...row }));
  const before = trips();

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_MODALITY + 1));

  assert.deepEqual(trips(), [{ ...before[0], modality: null }]);
  database.run("UPDATE kroger_trips SET modality = 'DELIVERY'");
  assert.throws(() => database.run("UPDATE kroger_trips SET modality = 'SHIP'"), /CHECK/);
});
