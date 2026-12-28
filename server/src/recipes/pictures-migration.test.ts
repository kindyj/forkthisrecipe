import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate, MIGRATIONS } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';

const MIGRATIONS_BEFORE_PICTURES = 7;

/** A household with a recipe from a link, in a database that has had so many migrations. */
function databaseWithRecipe(migrations_count: number) {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, migrations_count));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    INSERT INTO sources VALUES ('s', 'web', 'https://example.com/', 'T', NULL, NULL, '{}', 0, 1, 'c');
    INSERT INTO ai_uses VALUES ('u', 'c', 'beta', 'check', 1, 'model', 2, 3);
    BEGIN;
    INSERT INTO recipes VALUES ('h', 'r', 's', 'v', 1, 'c');
    INSERT INTO recipe_versions VALUES ('h', 'v', 'r', 1, '{}', NULL, 'import', 1, 'c', NULL);
    COMMIT;`);
  return database;
}

test('recording what was read from pictures keeps every recipe and use, and their rules', () => {
  const database = databaseWithRecipe(MIGRATIONS_BEFORE_PICTURES);
  const rows = (table: string) => database.all(`SELECT * FROM ${table}`).map((row) => ({ ...row }));
  const indexes = () =>
    database.all("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name LIKE 'ai_%'");
  const [uses, recipes, indexes_before] = [rows('ai_uses'), rows('recipes'), indexes()];

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_PICTURES + 1));

  assert.deepEqual(rows('ai_uses'), uses);
  assert.equal(indexes_before.length, 2);
  assert.deepEqual(indexes(), indexes_before);
  assert.deepEqual(rows('recipes'), [{ ...recipes[0], is_from_pictures: 0, where_from: null }]);
  database.run("UPDATE ai_uses SET kind = 'pictures'");
  assert.throws(() => database.run("UPDATE ai_uses SET kind = 'taste'"), /CHECK/);
});

test('a recipe read from pictures can have no source, and only it says where it is from', () => {
  const database = databaseWithRecipe(MIGRATIONS_BEFORE_PICTURES);
  migrate(database);
  assert.throws(() => database.run('UPDATE recipes SET is_from_pictures = 1'), /CHECK/);
  assert.throws(() => database.run("UPDATE recipes SET where_from = 'A book'"), /CHECK/);

  database.run("UPDATE recipes SET source_id = NULL, is_from_pictures = 1, where_from = 'A book'");

  assert.throws(() => database.run("UPDATE recipes SET source_id = 's'"), /CHECK/);
});
