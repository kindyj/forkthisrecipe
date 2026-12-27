import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate, MIGRATIONS } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';

const MIGRATIONS_BEFORE_REPORTS = 6;

test('adding mistake reports keeps every use of the AI as the member’s own', () => {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_REPORTS));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    INSERT INTO ai_uses VALUES ('u', 'c', 'beta', 'check', 1, 'model', 2, 3);
    INSERT INTO ai_uses VALUES ('w', NULL, 'free', 'cooking', 4, NULL, NULL, NULL);`);
  const uses = () => database.all('SELECT * FROM ai_uses ORDER BY id').map((row) => ({ ...row }));
  const indexes = () =>
    database.all("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name LIKE 'ai_%'");
  const [uses_before, indexes_before] = [uses(), indexes()];

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_REPORTS + 1));

  assert.deepEqual(
    uses(),
    uses_before.map((use) => ({ ...use, is_site_only: 0 })),
  );
  assert.equal(indexes_before.length, 2);
  assert.deepEqual(indexes(), indexes_before);
  const add = (id: string, kind: string, is_site_only: number) => () =>
    database.run(
      "INSERT INTO ai_uses VALUES (?, 'c', 'free', ?, 5, NULL, NULL, NULL, ?)",
      ...[id, kind, is_site_only],
    );
  add('x', 'report', 1)();
  assert.throws(add('y', 'taste', 0), /CHECK/);
  assert.throws(add('y', 'report', 2), /CHECK/);
  database.run("DELETE FROM members WHERE id = 'c'");
  assert.ok(uses().every(({ member_id }) => member_id === null));
});
