import type { Database } from './ports/index.ts';

/** Does by hand what SQLite does while foreign keys are on. */
export function checkReferences(database: Database, version: number): void {
  const tables = new Set(database.all('PRAGMA foreign_key_check').map(({ table }) => table));
  if (tables.size === 0) return;
  const names = [...tables].join(', ');
  throw new Error(`Migration ${version} leaves rows in ${names} that refer to nothing.`);
}
