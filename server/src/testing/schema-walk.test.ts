import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate } from '../migrations.ts';
import type { Database } from '../ports/index.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';
import { tablesNotDeletedWithHousehold } from './schema-walk.ts';

interface AddedReference {
  table: string;
  /** The last column of the reference. It is added if the table has none by that name. */
  column: string;
  reference: string;
}

/** Makes an empty table of the real schema again, with one more reference. */
function addReference(database: Database, { table, column, reference }: AddedReference) {
  const sql = String(database.get('SELECT sql FROM sqlite_schema WHERE name = ?', table)?.sql);
  const added_column = sql.includes(` ${column} `) ? '' : `${column} TEXT,`;
  const changed = sql
    .replace('(', `(${added_column}`)
    .replace(/\) STRICT$/, `, FOREIGN KEY ${reference}) STRICT`);
  database.exec(`PRAGMA foreign_keys = OFF; DROP TABLE ${table}; ${changed};`);
}

const MADE_FROM_COLUMNS = '(household_id, recipe_id, made_from_version_id)';

const BAD_REFERENCES: Record<string, AddedReference> = {
  'from a member to another': {
    ...{ table: 'members', column: 'invited_by_id' },
    reference: '(household_id, invited_by_id) REFERENCES members (household_id, id)',
  },
  'from a recipe to another': {
    ...{ table: 'recipes', column: 'copied_from_id' },
    reference: '(household_id, copied_from_id) REFERENCES recipes (household_id, id)',
  },
  'from a version to another by a different column': {
    ...{ table: 'recipe_versions', column: 'merged_version_id' },
    reference: `(household_id, recipe_id, merged_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)`,
  },
  'from what a version was made from to another table': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS} REFERENCES version_checks (household_id, recipe_id, version_id)`,
  },
  'from what a version was made from that is checked at once': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (household_id, recipe_id, id) ON DELETE RESTRICT`,
  },
  'from another table to a version by the same columns': {
    ...{ table: 'version_checks', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS} REFERENCES recipe_versions (household_id, recipe_id, id)`,
  },
};

for (const [name, added] of Object.entries(BAD_REFERENCES)) {
  test(`the schema walk reports a reference ${name}`, () => {
    const database = openSqliteDatabase(':memory:');
    migrate(database);
    assert.deepEqual(tablesNotDeletedWithHousehold(database), []);

    addReference(database, added);

    assert.ok(tablesNotDeletedWithHousehold(database).includes(added.table));
  });
}
