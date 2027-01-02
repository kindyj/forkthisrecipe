import { AsyncLocalStorage } from 'node:async_hooks';
import type { DatabaseSync } from 'node:sqlite';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { Database, Transaction } from './postgres/database.ts';
import {
  allRows,
  changeRows,
  execStatements,
  getRow,
  isInTransaction,
  readOnly,
} from './sqlite-statements.ts';

interface OpenTransaction {
  /** Why it keeps nothing, from the moment that is so. Its work may still be going on. */
  failure?: Error;
}

/**
 * The interface of the PostgreSQL layer on a SQLite connection that the sync port uses as well.
 *
 * A connection has one transaction at a time, and every statement on it is part of that one. So each
 * transaction begins in a turn of the event loop of its own and ends in it: SQLite answers at once,
 * and nothing else of the server runs before the turn is over. A transaction whose work waits for
 * anything but the database is rolled back at the end of its turn.
 *
 * `sendSync` is for the sync port: each of its statements goes through it.
 */
export function sqliteAsyncDatabase(connection: DatabaseSync) {
  let open: OpenTransaction | undefined;
  const running = new AsyncLocalStorage<OpenTransaction>();

  function giveUp(transaction: OpenTransaction, failure: Error) {
    transaction.failure ??= failure;
    open = undefined;
    // SQLite ends one by itself after some errors, such as a full disk.
    if (isInTransaction(connection)) connection.exec('ROLLBACK');
  }

  /** Runs a statement as a part of `own`, which is open. One that fails ends it, as on PostgreSQL. */
  function sendInside<T>(own: OpenTransaction, statement: () => T): T {
    try {
      const answer = statement();
      if (isInTransaction(connection)) return answer;
    } catch (error) {
      own.failure = asError(error);
      throw error;
    }
    const failure = new Error('The work ended its own transaction, so it is not kept as a whole.');
    giveUp(own, failure);
    throw failure;
  }

  function refuseAfterFailure(own: OpenTransaction | undefined) {
    if (!own?.failure) return;
    throw new Error('This transaction has ended and keeps nothing.', { cause: own.failure });
  }

  /**
   * A caller inside a transaction takes part in it. Any other caller cannot wait for its end, so the
   * transaction that let it go on is the one that fails.
   */
  function sendSync<T>(statement: () => T): T {
    const own = running.getStore();
    refuseAfterFailure(own);
    if (open && open === own) return sendInside(open, statement);
    if (open) giveUp(open, new Error('The work of this transaction let another caller go on.'));
    return statement();
  }

  function refuseInsideTransaction() {
    const own = running.getStore();
    if (own && (own === open || own.failure)) {
      throw new Error('Inside a transaction, use the transaction and not the database.');
    }
  }

  function writerOn(own: OpenTransaction): Transaction {
    const send = <T>(statement: () => T): T => {
      refuseAfterFailure(own);
      if (open !== own) throw new Error('This transaction has ended. Is an `await` missing?');
      return sendInside(own, statement);
    };
    return {
      get: async (sql, ...values) => send(() => getRow(connection, sql, values)),
      all: async (sql, ...values) => send(() => allRows(connection, sql, values)),
      run: async (sql, ...values) => send(() => changeRows(connection, sql, values)),
      exec: async (sql) => send(() => execStatements(connection, sql)),
    };
  }

  async function failAtEndOfTurn(own: OpenTransaction): Promise<never> {
    // Node runs a tick once no promise is left to go on, and before anything else of the server.
    await new Promise<void>((resolve) => process.nextTick(resolve));
    if (open === own) giveUp(own, new Error('A transaction waits only for the database.'));
    throw own.failure;
  }

  async function transaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    refuseInsideTransaction();
    await nextTurn();
    connection.exec('BEGIN IMMEDIATE');
    const own: OpenTransaction = {};
    open = own;
    try {
      const returned = await Promise.race([
        failAtEndOfTurn(own),
        running.run(own, async () => await work(writerOn(own))),
      ]);
      if (own.failure) {
        throw new Error('Nothing was kept: a statement failed, and the work went on without it.', {
          cause: own.failure,
        });
      }
      connection.exec('COMMIT');
      open = undefined;
      return returned;
    } catch (error) {
      // Ended early, so that later statements were refused: the first reason says why.
      if (open !== own) throw own.failure;
      giveUp(own, asError(error));
      throw error;
    }
  }

  async function read<T>(statement: () => T): Promise<T> {
    refuseInsideTransaction();
    await nextTurn();
    return readOnly(connection, statement);
  }

  const async_database: Database = {
    get: (sql, ...values) => read(() => getRow(connection, sql, values)),
    all: (sql, ...values) => read(() => allRows(connection, sql, values)),
    run: (sql, ...values) => transaction((writer) => writer.run(sql, ...values)),
    exec: (sql) => transaction((writer) => writer.exec(sql)),
    transaction,
    async close() {
      await nextTurn();
      connection.close();
    },
  };
  return { async_database, sendSync };
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('The work threw.', { cause: error });
}
