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
];

interface Reference {
  to: string;
  on_delete: string;
  is_required: boolean;
  is_within_household: boolean;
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
 * A reference to a row of the same table and household blocks none: with no action on delete it is
 * checked once the statement ends, and by then the household's rows are all gone.
 */
export function tablesNotDeletedWithHousehold(database: Database): string[] {
  const deleted = new Set(['households']);
  let waiting = householdTables(database).filter((table) => table !== 'households');

  for (;;) {
    const reached = waiting.filter((table) => {
      const references = referencesOf(database, table).filter((each) => !each.is_within_household);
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
  const rows = database.all(
    'SELECT id, "from", "to", "table", on_delete FROM pragma_foreign_key_list(?)',
    table,
  );
  // A reference of several columns has a row for each, under one id.
  const ids_naming_household = rows
    .filter((row) => row.from === 'household_id' && row.to === 'household_id')
    .map(({ id }) => id);
  return rows.map((row) => ({
    to: String(row.table),
    on_delete: String(row.on_delete),
    is_required: required_columns.includes(row.from),
    is_within_household:
      row.table === table && row.on_delete === 'NO ACTION' && ids_naming_household.includes(row.id),
  }));
}
