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
  migrate(database);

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
