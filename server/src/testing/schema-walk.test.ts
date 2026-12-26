import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate } from '../migrations.ts';
import type { Database } from '../ports/index.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';
import { tablesNotDeletedWithHousehold } from './schema-walk.ts';

interface AddedReference {
  table: string;
  /** A column the reference needs. It is added if the table has none by that name. */
  column: string;
  /** The columns referred to, where the table has no such key yet. */
  unique_key?: string;
  reference: string;
}

/** Makes an empty table of the real schema again, with one more reference. */
function addReference(
  database: Database,
  { table, column, unique_key, reference }: AddedReference,
) {
  const sql = String(database.get('SELECT sql FROM sqlite_schema WHERE name = ?', table)?.sql);
  const added_column = sql.includes(` ${column} `) ? '' : `${column} TEXT,`;
  const added_key = unique_key === undefined ? '' : `, UNIQUE ${unique_key}`;
  const changed = sql
    .replace('(', `(${added_column}`)
    .replace(/\) STRICT$/, `${added_key}, FOREIGN KEY ${reference}) STRICT`);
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
    reference: `${MADE_FROM_COLUMNS} REFERENCES cookings (household_id, recipe_id, id)`,
  },
  'from what a version was made from that is checked at once': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (household_id, recipe_id, id) ON DELETE RESTRICT`,
  },
  'from what a version was made from to a different household column': {
    ...{ table: 'recipe_versions', column: 'shared_to_household_id' },
    unique_key: '(shared_to_household_id, recipe_id, id)',
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (shared_to_household_id, recipe_id, id)`,
  },
  'from what a version was made from to a different recipe column': {
    ...{ table: 'recipe_versions', column: 'shared_to_recipe_id' },
    unique_key: '(household_id, shared_to_recipe_id, id)',
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (household_id, shared_to_recipe_id, id)`,
  },
  'from a version to another by a different household column': {
    ...{ table: 'recipe_versions', column: 'from_household_id' },
    reference: `(from_household_id, recipe_id, made_from_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)`,
  },
  'from a version to another by a different recipe column': {
    ...{ table: 'recipe_versions', column: 'from_recipe_id' },
    reference: `(household_id, from_recipe_id, made_from_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)`,
  },
  'from a version to another by the same columns in another order': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `(recipe_id, household_id, made_from_version_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)`,
  },
  'from a version to another without the recipe': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `(household_id, made_from_version_id)
      REFERENCES recipe_versions (household_id, id)`,
  },
  'from a version to another without the household': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    unique_key: '(recipe_id, id)',
    reference: `(recipe_id, made_from_version_id)
      REFERENCES recipe_versions (recipe_id, id)`,
  },
  'from what a version was made from to the same columns in another order': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (recipe_id, household_id, id)`,
  },
  'from what a version was made from to a different last column': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (household_id, recipe_id, version_number)`,
  },
  'from a version to another by the same columns, the recipe last': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `(household_id, made_from_version_id, recipe_id)
      REFERENCES recipe_versions (household_id, recipe_id, id)`,
  },
  'from what a version was made from to the same columns, the recipe last': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (household_id, id, recipe_id)`,
  },
  'from what a version was made from that changes with what it refers to': {
    ...{ table: 'recipe_versions', column: 'made_from_version_id' },
    reference: `${MADE_FROM_COLUMNS}
      REFERENCES recipe_versions (household_id, recipe_id, id) ON UPDATE CASCADE`,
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

test('the schema walk reports a reference from what a version was made from with another match', () => {
  const database = openSqliteDatabase(':memory:');
  migrate(database);
  // SQLite reports NONE whatever a table says, so the report is changed on its way to the walk.
  const reporting_full: Database = {
    ...database,
    all: (sql, ...params) =>
      database.all(sql, ...params).map((row) => ('match' in row ? { ...row, match: 'FULL' } : row)),
  };

  assert.ok(tablesNotDeletedWithHousehold(reporting_full).includes('recipe_versions'));
});
