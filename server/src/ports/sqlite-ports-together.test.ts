import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate as nextTurn, setTimeout as wait } from 'node:timers/promises';

import type { AsyncDatabase, Transaction } from './index.ts';
import { openSqliteDatabases } from './sqlite-database.ts';

function jarsOnBothPorts(path = ':memory:') {
  const { database, async_database } = openSqliteDatabases(path);
  database.exec('CREATE TABLE IF NOT EXISTS jars (n INTEGER PRIMARY KEY, label TEXT) STRICT');
  const fill = (n: number) => database.run('INSERT INTO jars (n) VALUES (?)', n);
  const fillIn = (to: Transaction, n: number) => to.run('INSERT INTO jars (n) VALUES ($1)', n);
  const kept = () => database.all('SELECT n FROM jars ORDER BY n').map(({ n }) => n);
  /** Whether both ports can write, which neither could if a transaction had been left open. */
  async function isUsable() {
    database.transaction(() => fill(100));
    await async_database.transaction((transaction) => fillIn(transaction, 101));
    return kept().includes(100) && kept().includes(101);
  }
  return { database, async_database, fill, fillIn, kept, isUsable };
}

test('among many callers of both ports, no statement is inside the transaction of another', async () => {
  const { database, async_database } = jarsOnBothPorts();
  // Every transaction writes its name 4 times, and the order of the rows is that of the writes.
  database.exec('CREATE TABLE steps (at INTEGER PRIMARY KEY, caller INTEGER NOT NULL) STRICT');
  const unfinished_reads: unknown[] = [];
  const noteRead = (row?: Record<string, unknown>) => {
    if (Number(row?.count) % 4 !== 0) unfinished_reads.push(row?.count);
  };
  const ADD = 'INSERT INTO steps (caller) VALUES';
  const COUNT = 'SELECT count(*) AS count FROM steps';
  const stop = new Error('stop');

  const callers: ((caller: number) => Promise<void> | void)[] = [
    (caller) =>
      async_database.transaction(async (transaction) => {
        for (let step = 0; step < 4; step++) {
          await transaction.run(`${ADD} ($1)`, caller);
          await transaction.get(COUNT);
        }
      }),
    (caller) =>
      database.transaction(() => {
        for (let step = 0; step < 4; step++) database.run(`${ADD} (?)`, caller);
      }),
    async (caller) => {
      const failing = async_database.transaction(async (transaction) => {
        await transaction.run(`${ADD} ($1)`, caller);
        throw stop;
      });
      await assert.rejects(failing, stop);
    },
    async () => noteRead(await async_database.get(COUNT)),
    () => noteRead(database.get(COUNT)),
    async (caller) => {
      await async_database.run(`${ADD} ($1), ($1), ($1), ($1)`, caller);
      noteRead(database.get(COUNT));
    },
    async (caller) => {
      const overstaying = async_database.transaction(async (transaction) => {
        await transaction.run(`${ADD} ($1)`, caller);
        await wait(1);
      });
      await assert.rejects(overstaying, /waits only for the database/);
    },
  ];
  const starts = [() => Promise.resolve(), () => nextTurn(), () => wait(1), () => wait(3)];
  await Promise.all(
    Array.from({ length: 210 }, async (_, caller) => {
      await starts[caller % starts.length]?.();
      await callers[caller % callers.length]?.(caller);
    }),
  );

  const names = database.all('SELECT caller FROM steps ORDER BY at').map(({ caller }) => caller);
  assert.equal(names.length, 3 * 30 * 4);
  for (let first = 0; first < names.length; first += 4) {
    assert.deepEqual(names.slice(first, first + 4), Array(4).fill(names[first]));
  }
  assert.deepEqual(unfinished_reads, []);
});

const WAITS: Record<string, () => Promise<unknown>> = {
  'a timer': () => wait(1),
  'the next turn': () => nextTurn(),
  'a promise that nothing keeps': () => new Promise(() => {}),
};

for (const [name, waitForIt] of Object.entries(WAITS)) {
  test(`a transaction that waits for ${name} is rolled back, and says so`, async () => {
    const { async_database, fillIn, kept, isUsable } = jarsOnBothPorts();
    const overstaying = async_database.transaction(async (transaction) => {
      await fillIn(transaction, 1);
      await waitForIt();
    });
    await assert.rejects(overstaying, /waits only for the database/);
    assert.deepEqual(kept(), []);
    assert.ok(await isUsable());
  });
}

test('nothing else runs while a transaction that waits is still open', async () => {
  const { async_database, fill, fillIn, kept } = jarsOnBothPorts();
  const overstaying = async_database.transaction(async (transaction) => {
    await fillIn(transaction, 1);
    await wait(5);
  });
  const others = Promise.all([
    nextTurn().then(() => fill(2)),
    wait(1).then(() => fill(3)),
    async_database.transaction((transaction) => fillIn(transaction, 4)),
  ]);
  await assert.rejects(overstaying, /waits only for the database/);
  await others;
  assert.deepEqual(kept(), [2, 3, 4]);
});

test('work that goes on after its transaction was rolled back writes nothing', async () => {
  const { database, async_database, fill, fillIn, kept, isUsable } = jarsOnBothPorts();
  const refused: string[] = [];
  const has_gone_on = Promise.withResolvers<void>();
  const overstaying = async_database.transaction(async (transaction) => {
    await wait(1);
    const calls = [
      () => fillIn(transaction, 1),
      async () => fill(2),
      async () => database.transaction(() => fill(3)),
      () => fillIn(async_database, 4),
      () => async_database.get('SELECT 1'),
    ];
    for (const call of calls) await call().catch((error: Error) => refused.push(error.message));
    has_gone_on.resolve();
  });
  await assert.rejects(overstaying, /waits only for the database/);
  await has_gone_on.promise;
  const ENDED = 'This transaction has ended and keeps nothing.';
  const INSIDE = 'Inside a transaction, use the transaction and not the database.';
  assert.deepEqual(refused, [ENDED, ENDED, ENDED, INSIDE, INSIDE]);
  assert.deepEqual(kept(), []);
  assert.ok(await isUsable());
});

test('a part of the work that goes on after another part threw writes nothing', async () => {
  const { async_database, fill, fillIn, kept } = jarsOnBothPorts();
  const stop = new Error('stop');
  const refused: string[] = [];
  const note = (error: Error) => refused.push(error.message);
  const has_gone_on = Promise.withResolvers<void>();
  const goOn = async (transaction: Transaction) => {
    // The other part's error reaches the transaction within these steps, all in the same turn.
    for (let step = 0; step < 20; step++) await Promise.resolve();
    await fillIn(transaction, 1).catch(note);
    await (async () => fill(2))().catch(note);
    has_gone_on.resolve();
  };
  const failing = async_database.transaction((transaction) =>
    Promise.all([Promise.reject(stop), goOn(transaction)]),
  );
  await assert.rejects(failing, stop);
  await has_gone_on.promise;
  assert.deepEqual(refused, Array(2).fill('This transaction has ended and keeps nothing.'));
  assert.deepEqual(kept(), []);
});

test('a helper on the sync port takes part in the transaction that calls it', async () => {
  const { async_database, fill, fillIn, kept, isUsable } = jarsOnBothPorts();
  await async_database.transaction(async (transaction) => {
    await fillIn(transaction, 1);
    fill(2);
    assert.deepEqual(await transaction.all('SELECT n FROM jars'), [{ n: 1 }, { n: 2 }]);
  });
  const stop = new Error('stop');
  const failing = async_database.transaction(async () => {
    fill(3);
    throw stop;
  });
  await assert.rejects(failing, stop);
  assert.deepEqual(kept(), [1, 2]);
  assert.ok(await isUsable());
});

test('a helper on the sync port that fails ends the transaction that calls it', async () => {
  const { database, async_database, fill, kept, isUsable } = jarsOnBothPorts();
  const failures = [() => fill(1), () => database.transaction(() => fill(2))];
  for (const fail of failures) {
    const went_on = async_database.transaction(async () => {
      fill(1);
      assert.throws(fail);
      assert.throws(() => fill(3), /has ended and keeps nothing/);
    });
    await assert.rejects(went_on, /Nothing was kept/);
  }
  assert.deepEqual(kept(), []);
  assert.ok(await isUsable());
});

/** A caller that waits for a promise which `work` keeps while its transaction is open. */
async function letAnotherGoOn(
  async_database: AsyncDatabase,
  work: (transaction: Transaction) => Promise<unknown>,
  other: () => unknown,
) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const other_caller = promise.then(other);
  const transaction = async_database.transaction(async (own) => {
    await work(own);
    resolve();
    for (let step = 0; step < 10; step++) await own.get('SELECT 1');
  });
  const [ended] = await Promise.allSettled([transaction, other_caller]);
  return { ended, other_answer: await other_caller };
}

test('a transaction that lets a caller of the sync port go on fails, and that caller does not', async () => {
  const { database, async_database, fill, fillIn, kept, isUsable } = jarsOnBothPorts();
  const others: [() => unknown, unknown][] = [
    [() => database.get('SELECT n FROM jars'), undefined],
    [() => database.all('SELECT n FROM jars'), []],
    [() => fill(2), { changed_rows: 1 }],
    [() => database.transaction(() => fill(3)), { changed_rows: 1 }],
    [() => database.exec('INSERT INTO jars (n) VALUES (4)'), undefined],
  ];
  for (const [other, answer] of others) {
    const filling = (own: Transaction) => fillIn(own, 1);
    const { ended, other_answer } = await letAnotherGoOn(async_database, filling, other);
    assert.match(String(ended.status === 'rejected' && ended.reason), /let another caller go on/);
    assert.deepEqual(other_answer, answer);
  }
  assert.deepEqual(kept(), [2, 3, 4]);
  assert.ok(await isUsable());
});

test('a caller of the async port that is let go on waits for the end of the transaction', async () => {
  const { async_database, fillIn, kept } = jarsOnBothPorts();
  const { ended, other_answer } = await letAnotherGoOn(
    async_database,
    (own) => fillIn(own, 1),
    () => async_database.all('SELECT n FROM jars'),
  );
  assert.equal(ended.status, 'fulfilled');
  assert.deepEqual(other_answer, [{ n: 1 }]);
  assert.deepEqual(kept(), [1]);
});

test('no other process writes while a transaction is open, from its first statement on', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'jars-'));
  const [own, other] = [
    jarsOnBothPorts(join(folder, 'jars.db')),
    jarsOnBothPorts(join(folder, 'jars.db')),
  ];
  t.after(() => {
    own.database.close();
    other.database.close();
    rmSync(folder, { recursive: true });
  });
  other.database.exec('PRAGMA busy_timeout = 0');
  await own.async_database.transaction(async () => {
    assert.throws(() => other.fill(1), /database is locked/);
  });
  other.fill(2);
  assert.deepEqual(own.kept(), [2]);
});
