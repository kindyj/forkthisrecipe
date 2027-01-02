import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Database } from './database.ts';
import type { Database as AsyncDatabase } from './postgres/database.ts';
import { sqliteAsyncDatabase } from './sqlite-async-database.ts';

const IN_MEMORY = ':memory:';
/** How long a statement waits for another process to finish writing, before it fails. */
const BUSY_TIMEOUT_MS = 5000;

/** Opens the database file, creating it and its folder. `:memory:` gives a test its own empty one. */
export function openSqliteDatabase(path: string): Database {
  return openSqliteDatabases(path).database;
}

/** Both ports on one connection, so that the features can move to the async one by one. */
export function openSqliteDatabases(path: string): {
  database: Database;
  async_database: AsyncDatabase;
} {
  if (path !== IN_MEMORY) mkdirSync(dirname(path), { recursive: true });
  const connection = new DatabaseSync(path);
  connection.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  connection.exec('PRAGMA foreign_keys = ON');

  const { async_database, sendSync } = sqliteAsyncDatabase(connection);
  const database: Database = {
    get: (sql, ...values) => sendSync(() => connection.prepare(sql).get(...values)),
    all: (sql, ...values) => sendSync(() => connection.prepare(sql).all(...values)),
    run: (sql, ...values) => ({
      changed_rows: Number(sendSync(() => connection.prepare(sql).run(...values)).changes),
    }),
    exec: (sql) => sendSync(() => connection.exec(sql)),
    transaction(work) {
      sendSync(() => connection.exec('BEGIN IMMEDIATE'));
      try {
        const returned = work();
        if (returned instanceof Promise) throw new Error('A transaction must be synchronous.');
        connection.exec('COMMIT');
        return returned;
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => connection.close(),
  };
  return { database, async_database };
}
