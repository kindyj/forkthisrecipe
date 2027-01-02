import type { AsyncDatabase, Database, Ports, Transaction } from '../ports/index.ts';

/** The two ports, in which a test makes something happen at one statement, such as a failure. */
export function interruptibleDatabases({
  database,
  async_database,
}: Pick<Ports, 'database' | 'async_database'>) {
  let interruption: { statement: RegExp; act: () => void } | undefined;

  function interruptAt(sql: string) {
    if (!interruption?.statement.test(sql)) return;
    const { act } = interruption;
    interruption = undefined;
    act();
  }

  function interruptible<T extends Transaction>(port: T) {
    return {
      ...port,
      async get(...query: Parameters<Transaction['get']>) {
        const row = await port.get(...query);
        interruptAt(query[0]);
        return row;
      },
      async run(...query: Parameters<Transaction['run']>) {
        interruptAt(query[0]);
        return await port.run(...query);
      },
    };
  }

  return {
    database: {
      ...database,
      /**
       * Calls `act` once, just after the next matching `get` or just before the next matching
       * `run`, through either port, and inside a transaction as well.
       */
      interrupt(statement: RegExp, act: () => void) {
        interruption = { statement, act };
      },
      get(...query: Parameters<Database['get']>) {
        const row = database.get(...query);
        interruptAt(query[0]);
        return row;
      },
      run(...query: Parameters<Database['run']>) {
        interruptAt(query[0]);
        return database.run(...query);
      },
    },
    async_database: {
      ...interruptible(async_database),
      transaction: (work) =>
        async_database.transaction((transaction) => work(interruptible(transaction))),
    } satisfies AsyncDatabase,
  };
}
