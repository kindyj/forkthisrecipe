import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate, MIGRATIONS } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';

const MIGRATIONS_BEFORE_RECREATIONS = 8;

/** A household with a recipe from pictures and one typed, before there were recreations. */
function databaseInUse() {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_RECREATIONS));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    INSERT INTO sources VALUES ('s', 'web', 'https://example.com/', 'T', NULL, NULL, '{}', 0, 1, 'c');
    INSERT INTO ai_uses VALUES ('u', 'c', 'beta', 'pictures', 1, 'model', 2, 3);
    BEGIN;
    INSERT INTO recipes VALUES ('h', 'r', NULL, 'v', 1, 'c', 1, 'A book');
    INSERT INTO recipes VALUES ('h', 'q', NULL, 'w', 1, 'c', 0, NULL);
    INSERT INTO recipe_versions VALUES ('h', 'v', 'r', 1, '{}', NULL, 'import', 1, 'c', NULL);
    INSERT INTO recipe_versions VALUES ('h', 'w', 'q', 1, '{}', NULL, 'member', 1, 'c', NULL);
    COMMIT;`);
  return database;
}

test('making room for recreations keeps every recipe and use, and their rules', () => {
  const database = databaseInUse();
  const rows = (table: string) => database.all(`SELECT * FROM ${table}`).map((row) => ({ ...row }));
  const indexes = () =>
    database.all("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name LIKE 'ai_%'");
  const [uses, recipes, indexes_before] = [rows('ai_uses'), rows('recipes'), indexes()];

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_RECREATIONS + 1));

  assert.deepEqual(
    rows('ai_uses'),
    uses.map((use) => ({ ...use, is_free: 0 })),
  );
  assert.equal(indexes_before.length, 2);
  assert.deepEqual(indexes(), indexes_before);
  assert.deepEqual(
    rows('recipes'),
    recipes.map((recipe) => ({ ...recipe, recreation_id: null })),
  );
  database.run("UPDATE ai_uses SET kind = 'recreation'");
  assert.throws(() => database.run("UPDATE ai_uses SET kind = 'taste'"), /CHECK/);
});

test('marking uses that are given back keeps every use, and marks none of them', () => {
  const database = databaseInUse();
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_RECREATIONS + 1));
  database.exec("INSERT INTO ai_uses VALUES ('f', 'c', 'beta', 'recreation', 1, 'model', 2, 3, 1)");
  const uses = () => database.all('SELECT * FROM ai_uses ORDER BY id').map((use) => ({ ...use }));
  const before = uses();
  assert.equal(before.length, 2);

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_RECREATIONS + 2));

  assert.deepEqual(
    uses(),
    before.map((use) => ({ ...use, is_given_back: 0 })),
  );
  database.run("UPDATE ai_uses SET is_given_back = 1 WHERE id = 'u'");
  for (const wrong of [2, -1]) {
    assert.throws(() => database.run('UPDATE ai_uses SET is_given_back = ?', wrong), /CHECK/);
  }
  assert.throws(() => database.run('UPDATE ai_uses SET is_given_back = NULL'), /NOT NULL/);
});

test('a recipe is from a recreation, a source or pictures, and never from two of them', () => {
  const database = databaseInUse();
  migrate(database);
  database.exec("INSERT INTO recreations VALUES ('n', NULL, 'Soup', '{}', 0, 1)");
  assert.throws(
    () => database.run("UPDATE recipes SET recreation_id = 'n' WHERE id = 'r'"),
    /CHECK/,
  );
  database.run("UPDATE recipes SET recreation_id = 'n' WHERE id = 'q'");
  assert.throws(() => database.run("UPDATE recipes SET source_id = 's' WHERE id = 'q'"), /CHECK/);
});

test('one name leads to one recreation', () => {
  const database = databaseInUse();
  migrate(database);
  database.exec(`INSERT INTO recreations VALUES ('n', NULL, 'Soup', '{}', 0, 1);
    INSERT INTO recreation_names VALUES ('soup', 'n', 1);`);
  assert.throws(
    () => database.exec("INSERT INTO recreation_names VALUES ('soup', 'n', 0)"),
    /UNIQUE/,
  );
});

test('a recreation has its recipe until it is removed, and none from then on', () => {
  const database = databaseInUse();
  migrate(database);
  database.exec("INSERT INTO recreations VALUES ('n', NULL, 'Soup', '{}', 0, 1)");
  assert.throws(() => database.run('UPDATE recreations SET is_removed = 1'), /CHECK/);
  assert.throws(() => database.run('UPDATE recreations SET content = NULL'), /CHECK/);
  database.run('UPDATE recreations SET is_removed = 1, content = NULL');
});

test('a household has one recipe from a recreation', () => {
  const database = databaseInUse();
  migrate(database);
  database.exec("INSERT INTO recreations VALUES ('n', NULL, 'Soup', '{}', 0, 1)");
  database.run('UPDATE recipes SET is_from_pictures = 0, where_from = NULL');
  database.run("UPDATE recipes SET recreation_id = 'n' WHERE id = 'q'");
  assert.throws(
    () => database.run("UPDATE recipes SET recreation_id = 'n' WHERE id = 'r'"),
    /UNIQUE/,
  );
});

for (const [index, query] of [
  [
    'recreation_writings_by_time',
    'SELECT id FROM recreation_writings WHERE asked_at_ms >= 1 AND asked_at_ms < 2',
  ],
  // What the database looks for as a member or a recreation is deleted.
  ['recreation_writings_by_member', "SELECT id FROM recreation_writings WHERE member_id = 'c'"],
  ['recipes_by_recreation', "SELECT id FROM recipes WHERE recreation_id = 'n'"],
] as const) {
  test(`there is an index to find rows by: ${index}`, () => {
    const database = databaseInUse();
    migrate(database);
    assert.match(JSON.stringify(database.all(`EXPLAIN QUERY PLAN ${query}`)), new RegExp(index));
  });
}
