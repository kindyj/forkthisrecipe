import type { Database } from '../ports/index.ts';

/**
 * The tables that hold nothing of a household's. A sign-up is a stranger until it is confirmed. The
 * others belong to the site, and forget a member whose account is deleted.
 */
const TABLES_OUTSIDE_HOUSEHOLDS = [
  'sign_ups',
  'sources',
  'removal_requests',
  'beta_testers',
  'ai_uses',
  'recreations',
  'recreation_names',
  'recreation_writings',
  'kroger_saved_terms',
];

/**
 * The one reference with no action on delete that a table of a household's may have. It is checked
 * once the statement ends, and nothing deletes a version except deleting its recipe, which deletes
 * all the recipe's versions in that statement.
 */
const VERSION_MADE_FROM =
  'recipe_versions (household_id, recipe_id, made_from_version_id) ' +
  'to recipe_versions (household_id, recipe_id, id), ' +
  'ON DELETE NO ACTION, ON UPDATE NO ACTION, MATCH NONE';

interface Reference {
  to: string;
  on_delete: string;
  is_required: boolean;
  /** Both tables, the columns, the actions and the match, written as `VERSION_MADE_FROM` is. */
  described: string;
}

export function householdTables(database: Database): string[] {
  return database
    .all("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .map(({ name }) => String(name))
    .filter((name) => !TABLES_OUTSIDE_HOUSEHOLDS.includes(name));
}

/**
 * The tables whose rows would outlive their household or keep it from being deleted. A table passes
 * when a required column cascades from a table that passes, and no other reference blocks a delete.
 * `VERSION_MADE_FROM` blocks none.
 */
export function tablesNotDeletedWithHousehold(database: Database): string[] {
  const deleted = new Set(['households']);
  let waiting = householdTables(database).filter((table) => table !== 'households');

  for (;;) {
    const reached = waiting.filter((table) => {
      const references = referencesOf(database, table).filter(
        ({ described }) => described !== VERSION_MADE_FROM,
      );
      return (
        references.every(
          ({ on_delete, is_required }) =>
            on_delete === 'CASCADE' || (on_delete === 'SET NULL' && !is_required),
        ) &&
        references.some(
          ({ to, on_delete, is_required }) =>
            on_delete === 'CASCADE' && is_required && deleted.has(to),
        )
      );
    });
    if (reached.length === 0) return waiting;
    for (const table of reached) deleted.add(table);
    waiting = waiting.filter((table) => !deleted.has(table));
  }
}

function referencesOf(database: Database, table: string): Reference[] {
  const required_columns = database
    .all('SELECT name FROM pragma_table_info(?) WHERE "notnull" = 1', table)
    .map(({ name }) => name);
  const rows = database.all('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq', table);
  // A reference of several columns has a row for each, under one id.
  const columnsOf = (id: unknown, side: 'from' | 'to') =>
    rows
      .filter((row) => row.id === id)
      .map((row) => row[side])
      .join(', ');
  return rows.map((row) => ({
    to: String(row.table),
    on_delete: String(row.on_delete),
    is_required: required_columns.includes(row.from),
    described:
      `${table} (${columnsOf(row.id, 'from')}) ` +
      `to ${row.table} (${columnsOf(row.id, 'to')}), ` +
      `ON DELETE ${row.on_delete}, ON UPDATE ${row.on_update}, MATCH ${row.match}`,
  }));
}
