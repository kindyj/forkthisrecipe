import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { migrate, MIGRATIONS } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';

const MIGRATIONS_BEFORE_REPORTS = 10;
/** Of the migrations before this one, as they were on `main` when it was added after them. */
const EARLIER_SHA256 = '62ad2840141db6d1f8f8107e870a7108992998902fe72f55447982a220c42670';

const KINDS_BEFORE = ['link', 'text', 'pictures', 'recreation', 'cooking', 'check'];
/** Whether a use was free, and whether it was given back. */
const MARKS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const;

/** A database in use before there were reports, with a use of every kind and every mark. */
function databaseInUse() {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_REPORTS));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);
    INSERT INTO ai_uses (id, member_id, tier, kind, used_at_ms)
      VALUES ('unpaid', NULL, 'admin', 'cooking', 4);`);
  for (const [index, kind] of KINDS_BEFORE.entries()) {
    for (const [is_free, is_given_back] of MARKS) {
      database.run(
        `INSERT INTO ai_uses (id, member_id, tier, kind, used_at_ms, model_id, input_tokens,
           output_tokens, is_free, is_given_back)
         VALUES (?, 'c', 'beta', ?, ?, 'model', ?, ?, ?, ?)`,
        ...[`${kind} ${is_free} ${is_given_back}`, kind, 100 + index, 200 + index, 300 + index],
        ...[is_free, is_given_back],
      );
    }
  }
  return database;
}

test('the migrations before mistake reports are the ones that were there', () => {
  const earlier = JSON.stringify(MIGRATIONS.slice(0, MIGRATIONS_BEFORE_REPORTS));
  assert.equal(createHash('sha256').update(earlier).digest('hex'), EARLIER_SHA256);
  assert.match(MIGRATIONS[MIGRATIONS_BEFORE_REPORTS] ?? '', /CREATE TABLE mistake_reports/);
});

test('adding mistake reports keeps every use of the AI, its marks, rules and indexes', () => {
  const database = databaseInUse();
  const uses = () => database.all('SELECT * FROM ai_uses ORDER BY id').map((row) => ({ ...row }));
  const indexes = () =>
    database.all("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name LIKE 'ai_%'");
  const columns = () =>
    database.all("SELECT * FROM pragma_table_info('ai_uses')").map((row) => ({ ...row }));
  const [uses_before, indexes_before, columns_before] = [uses(), indexes(), columns()];
  assert.equal(uses_before.length, KINDS_BEFORE.length * MARKS.length + 1);

  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_REPORTS + 1));

  assert.deepEqual(
    uses(),
    uses_before.map((use) => ({ ...use, is_site_only: 0 })),
  );
  assert.equal(indexes_before.length, 2);
  assert.deepEqual(indexes(), indexes_before);
  assert.deepEqual(columns().slice(0, -1), columns_before);

  database.run("UPDATE ai_uses SET kind = 'report', is_site_only = 1 WHERE id = 'unpaid'");
  for (const wrong of [
    "kind = 'taste'",
    "tier = 'gold'",
    ...['is_free = 2', 'is_given_back = 2', 'is_site_only = 2'],
  ]) {
    assert.throws(() => database.run(`UPDATE ai_uses SET ${wrong}`), /CHECK/, wrong);
  }
  database.run("DELETE FROM members WHERE id = 'c'");
  assert.ok(uses().every(({ member_id }) => member_id === null));
});
