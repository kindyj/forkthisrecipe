import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { openTestDatabase } from '../testing/test-database.ts';
import type { AsyncDatabase } from './index.ts';
import { openSqliteDatabases } from './sqlite-database.ts';

const JARS =
  'CREATE TABLE jars (n BIGINT NOT NULL PRIMARY KEY, label TEXT, weight DOUBLE PRECISION)';
const LIDS = `CREATE TABLE lids (jar BIGINT NOT NULL
  REFERENCES jars (n) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED)`;

/** The same cases on both, so that a feature may rely on no more than what the two share. */
const DATABASES: Record<string, () => Promise<AsyncDatabase>> = {
  async SQLite() {
    const { database, async_database } = openSqliteDatabases(':memory:');
    database.exec(`${JARS}; ${LIDS};`);
    return async_database;
  },
  PostgreSQL: () => openTestDatabase({ migrations: [JARS, LIDS] }),
};

interface Jars {
  database: AsyncDatabase;
  /** The numbers of the jars that were kept. */
  kept: () => Promise<unknown[]>;
}

function testOnBoth(name: string, check: (jars: Jars) => Promise<void>) {
  for (const [kind, open] of Object.entries(DATABASES)) {
    test(`${kind}: ${name}`, async (t: TestContext) => {
      const database = await open();
      t.after(database.close);
      const kept = async () =>
        (await database.all('SELECT n FROM jars ORDER BY n')).map(({ n }) => n);
      await check({ database, kept });
    });
  }
}

testOnBoth('values come back as they were given', async ({ database }) => {
  const label = "'; DROP TABLE jars; -- $1 é";
  await database.run('INSERT INTO jars VALUES ($1, $2, $3)', -5, label, 1.5);
  await database.run('INSERT INTO jars VALUES ($1, $2, $3)', 1767323045000, null, 2);
  assert.deepEqual(await database.all('SELECT * FROM jars ORDER BY n'), [
    { n: -5, label, weight: 1.5 },
    { n: 1767323045000, label: null, weight: 2 },
  ]);
  assert.deepEqual(await database.get('SELECT n FROM jars WHERE label = $1', label), { n: -5 });
});

testOnBoth('a value has its place by its number, and may be used twice', async ({ database }) => {
  await database.run('INSERT INTO jars (label, n) VALUES ($2, $1)', 1, 'plum');
  const sql = "SELECT '$3' AS text, n /* $4 */ FROM jars WHERE n = $1 OR n = $1 + $2 -- $5";
  assert.deepEqual(await database.get(sql, 1, 1), { text: '$3', n: 1 });
});

testOnBoth('no row is undefined for get and an empty list for all', async ({ database }) => {
  assert.equal(await database.get('SELECT n FROM jars WHERE n = $1', 3), undefined);
  assert.deepEqual(await database.all('SELECT n FROM jars WHERE n = $1', 3), []);
});

testOnBoth('an integer past the safe ones comes back as text', async ({ database }) => {
  await database.exec(`INSERT INTO jars (n) VALUES (9007199254740991);
    INSERT INTO jars (n) VALUES (9007199254740993); INSERT INTO jars (n) VALUES (-9007199254740993)`);
  const rows = await database.all('SELECT n FROM jars ORDER BY n');
  assert.deepEqual(rows, [
    { n: '-9007199254740993' },
    { n: 9007199254740991 },
    { n: '9007199254740993' },
  ]);
  assert.deepEqual(await database.get('SELECT count(*) AS count FROM jars'), { count: 3 });
});

testOnBoth('an integer is given as one, so a division leaves no fraction', async ({ database }) => {
  await database.run('INSERT INTO jars (n) VALUES (5)');
  assert.deepEqual(await database.get('SELECT n FROM jars WHERE n / $1 = 2', 2), { n: 5 });
});

testOnBoth('a flag is a number, 1 or 0', async ({ database }) => {
  await database.run('INSERT INTO jars (n) VALUES (1)');
  assert.deepEqual(await database.all('SELECT n FROM jars WHERE n = $1', 1), [{ n: 1 }]);
});

test('SQLite refuses a boolean', async () => {
  const { async_database } = openSqliteDatabases(':memory:');
  for (const flag of [true, false]) {
    await assert.rejects(async_database.get('SELECT $1 AS flag', flag), /give 1 or 0/);
  }
});

testOnBoth('changed_rows counts the rows a statement wrote', async ({ database }) => {
  const change = async (sql: string, ...values: number[]) =>
    (await database.run(sql, ...values)).changed_rows;
  assert.equal(await change('INSERT INTO jars (n) VALUES ($1), ($2)', 1, 2), 2);
  assert.equal(await change('CREATE TABLE shelves (n BIGINT)'), 0);
  assert.equal(await change('INSERT INTO jars (n) VALUES ($1), ($2) RETURNING n', 3, 4), 2);
  assert.equal(await change("UPDATE jars SET label = 'plum'"), 4);
  assert.equal(await change('UPDATE jars SET label = NULL WHERE n = $1', 9), 0);
  await change('INSERT INTO lids VALUES (1), (1)');
  assert.equal(await change('DELETE FROM jars WHERE n = $1', 1), 1);
});

testOnBoth('a value missing or one too many is refused', async ({ database, kept }) => {
  const statements: [string, ...(string | number)[]][] = [
    ['INSERT INTO jars (n, label) VALUES ($1, $2)', 1],
    ['INSERT INTO jars (n, label) VALUES ($1, $2)'],
    ['INSERT INTO jars (n, label) VALUES ($1, $2)', 1, 'plum', 'fig'],
    ['INSERT INTO jars (n, label) VALUES ($1, $3)', 1, 'plum'],
    ['INSERT INTO jars (n, label) VALUES ($1, $3)', 1, 'plum', 'fig'],
    ['INSERT INTO jars (n) VALUES (1)', 1],
    ['INSERT INTO jars (n) VALUES (?)', 1],
    ['INSERT INTO jars (n, label) VALUES ($1, ?)', 1],
  ];
  for (const [sql, ...values] of statements) {
    await assert.rejects(database.run(sql, ...values), /Error/, `${sql} ${values}`);
  }
  assert.deepEqual(await kept(), []);
  await assert.rejects(database.get('SELECT n FROM jars WHERE n = $1'));
  await assert.rejects(database.all('SELECT n FROM jars WHERE n = $1', 1, 2));
});

test('SQLite names the values a statement takes when it refuses others', async () => {
  const { async_database } = openSqliteDatabases(':memory:');
  await assert.rejects(async_database.get('SELECT $2 AS n', 1), /takes the values \$2,/);
});

testOnBoth('`exec` refuses the name of a value, and keeps nothing', async ({ database, kept }) => {
  const insert = 'INSERT INTO jars (n) VALUES (1)';
  const texts = [
    'INSERT INTO jars (n, label) VALUES (2, $1)',
    `${insert}; INSERT INTO jars (n, label) VALUES (2, $1)`,
    `${insert}; UPDATE jars SET label = $1; ${insert.replace('1', '3')}`,
  ];
  for (const sql of texts) {
    await assert.rejects(database.exec(sql), /Error/, sql);
    await assert.rejects(
      database.transaction((transaction) => transaction.exec(sql)),
      /Error/,
      sql,
    );
  }
  assert.deepEqual(await kept(), []);
});

test('SQLite refuses every spelling of a name in `exec`, and says which', async () => {
  const { async_database } = openSqliteDatabases(':memory:');
  for (const name of ['$1', '?', '?2', ':label', '@label', '#label']) {
    await assert.rejects(async_database.exec(`SELECT 1; SELECT ${name}`), {
      message: `\`exec\` takes no values, and this text names ${name}.`,
    });
  }
});

testOnBoth('`exec` leaves what only looks like a name alone', async ({ database }) => {
  await database.exec(`-- $1 ?
    CREATE TABLE "shelves $1?" ("at ?" TEXT); /* $2; ? */
    INSERT INTO "shelves $1?" VALUES ('$3; ?');;
    -- :four`);
  assert.deepEqual(await database.all('SELECT * FROM "shelves $1?"'), [{ 'at ?': '$3; ?' }]);
});

testOnBoth('`exec` takes a text that holds no statement', async ({ database }) => {
  for (const sql of ['', ' \n', ';', '-- nothing', '/* nothing */']) await database.exec(sql);
});

testOnBoth('`exec` finds the next statement after letters of any size', async ({ database }) => {
  await database.exec(`INSERT INTO jars (n, label) VALUES (1, 'crème 🫙');
    INSERT INTO jars (n) VALUES (7)`);
  assert.deepEqual(await database.all('SELECT n, label FROM jars ORDER BY n'), [
    { n: 1, label: 'crème 🫙' },
    { n: 7, label: null },
  ]);
});

test('SQLite: `exec` runs a statement that gives an integer past the safe ones', async () => {
  const { async_database } = openSqliteDatabases(':memory:');
  await async_database.exec('SELECT 9007199254740993');
});

test('SQLite: `exec` passes on what is wrong with a text, and keeps nothing', async () => {
  const { async_database } = openSqliteDatabases(':memory:');
  await async_database.exec('CREATE TABLE jars (n INTEGER)');
  await assert.rejects(async_database.exec('INSERT INTO jars VALUES (1); SELEC 1'), /syntax error/);
  assert.deepEqual(await async_database.all('SELECT n FROM jars'), []);
});

testOnBoth('a second statement in the text is refused, not left out', async ({ database }) => {
  await assert.rejects(database.run('DELETE FROM jars; DELETE FROM lids'));
  await assert.rejects(database.get('SELECT n FROM jars; SELECT 1'));
  await assert.rejects(database.all('SELECT n FROM jars; SELECT 1'));
  assert.deepEqual(await database.all('SELECT n FROM jars;\n'), []);
});

testOnBoth('a number that is none is refused, and not read as NULL', async ({ database }) => {
  await assert.rejects(database.get('SELECT n FROM jars WHERE n = $1', NaN));
});

testOnBoth('a transaction keeps its writes, and sees them', async ({ database, kept }) => {
  const returned = await database.transaction(async (transaction) => {
    await transaction.run('INSERT INTO jars (n) VALUES ($1)', 1);
    await transaction.exec('INSERT INTO jars (n) VALUES (2); INSERT INTO jars (n) VALUES (3);');
    const added = await transaction.get('INSERT INTO jars (n) VALUES ($1) RETURNING n', 4);
    return { added, seen: await transaction.all('SELECT n FROM jars WHERE n > 2 ORDER BY n') };
  });
  assert.deepEqual(returned, { added: { n: 4 }, seen: [{ n: 3 }, { n: 4 }] });
  assert.deepEqual(await kept(), [1, 2, 3, 4]);
});

testOnBoth('a transaction that throws keeps nothing', async ({ database, kept }) => {
  const stop = new Error('stop');
  const works = [
    async () => Promise.reject(stop),
    () => {
      throw stop;
    },
  ];
  for (const work of works) {
    const attempt = database.transaction(async (transaction) => {
      await transaction.run('INSERT INTO jars (n) VALUES (1)');
      return await work();
    });
    await assert.rejects(attempt, stop);
    await assert.rejects(database.transaction(work), stop);
  }
  await database.transaction((transaction) =>
    transaction.run('INSERT INTO jars (n) VALUES ($1)', 2),
  );
  assert.deepEqual(await kept(), [2]);
});

testOnBoth('a statement that fails ends its transaction', async ({ database, kept }) => {
  const went_on = database.transaction(async (transaction) => {
    await transaction.run('INSERT INTO jars (n) VALUES (1)');
    await transaction.run('INSERT INTO jars (n) VALUES (1)').catch(() => {});
    for (const call of [
      () => transaction.get('SELECT 1 AS one'),
      () => transaction.all('SELECT 1 AS one'),
      () => transaction.run('INSERT INTO jars (n) VALUES (2)'),
      () => transaction.exec('INSERT INTO jars (n) VALUES (3)'),
    ]) {
      await assert.rejects(call());
    }
  });
  await assert.rejects(went_on, /Nothing was kept/);
  assert.deepEqual(await kept(), []);
  await database.run('INSERT INTO jars (n) VALUES (4)');
  assert.deepEqual(await kept(), [4]);
});

testOnBoth('several statements are kept together or not at all', async ({ database, kept }) => {
  await assert.rejects(
    database.exec('INSERT INTO jars (n) VALUES (1); INSERT INTO jars (n) VALUES (1)'),
  );
  assert.deepEqual(await kept(), []);
});

testOnBoth('what is refused only at the end is not kept', async ({ database, kept }) => {
  const without_jar = database.transaction(async (transaction) => {
    await transaction.run('INSERT INTO jars (n) VALUES (1)');
    await transaction.run('INSERT INTO lids VALUES (2)');
  });
  await assert.rejects(without_jar, /foreign key/i);
  assert.deepEqual(await kept(), []);
  await database.run('INSERT INTO jars (n) VALUES (3)');
  assert.deepEqual(await kept(), [3]);
});

testOnBoth('a transaction whose work ends it is an error', async ({ database, kept }) => {
  for (const ending of ['COMMIT', 'ROLLBACK']) {
    await assert.rejects(
      database.transaction((transaction) => transaction.exec(ending)),
      /ended its own transaction/,
    );
  }
  await database.run('INSERT INTO jars (n) VALUES (1)');
  assert.deepEqual(await kept(), [1]);
});

testOnBoth('the database is refused inside its own transaction', async ({ database, kept }) => {
  const calls = [
    () => database.get('SELECT 1 AS one'),
    () => database.all('SELECT 1 AS one'),
    () => database.run('INSERT INTO jars (n) VALUES (1)'),
    () => database.exec('INSERT INTO jars (n) VALUES (1)'),
    () => database.transaction(async () => {}),
  ];
  for (const call of calls) {
    await assert.rejects(
      database.transaction<unknown>(call),
      /use the transaction and not the database/,
    );
  }
  assert.deepEqual(await kept(), []);
});

testOnBoth('a transaction cannot be used after it has ended', async ({ database, kept }) => {
  const ended = await database.transaction(async (transaction) => transaction);
  const calls = [
    () => ended.get('SELECT 1 AS one'),
    () => ended.all('SELECT 1 AS one'),
    () => ended.run('INSERT INTO jars (n) VALUES (1)'),
    () => ended.exec('INSERT INTO jars (n) VALUES (1)'),
  ];
  for (const call of calls) await assert.rejects(call(), /has ended/);
  // Nor does it reach into the transaction of somebody else.
  await database.transaction(async () => {
    for (const call of calls) await assert.rejects(call(), /has ended/);
  });
  assert.deepEqual(await kept(), []);
});

testOnBoth('outside a transaction, get and all refuse to write', async ({ database, kept }) => {
  await database.run('INSERT INTO jars (n) VALUES (1)');
  const writes = [
    'INSERT INTO jars (n) VALUES (2)',
    'INSERT INTO jars (n) VALUES (2) RETURNING n',
    '/* SELECT */ UPDATE jars SET n = 2 RETURNING n',
    'WITH two AS (SELECT 2 AS n) INSERT INTO jars (n) SELECT n FROM two RETURNING n',
    'DELETE FROM jars RETURNING n',
    'CREATE TABLE shelves (n BIGINT)',
    'DROP TABLE lids',
  ];
  for (const sql of writes) {
    await assert.rejects(database.get(sql), /read-?only/, sql);
    await assert.rejects(database.all(sql), /read-?only/, sql);
  }
  assert.deepEqual(await kept(), [1]);
  await database.run('INSERT INTO lids VALUES (1)');
  await database.exec('INSERT INTO jars (n) VALUES (3)');
  assert.deepEqual(await kept(), [1, 3]);
});

test('a closed database answers with an error, once it has done what came before', async () => {
  const { async_database } = openSqliteDatabases(':memory:');
  const earlier = async_database.get('SELECT 1 AS one');
  await async_database.close();
  assert.deepEqual(await earlier, { one: 1 });
  await assert.rejects(async_database.get('SELECT 1'));
  await assert.rejects(async_database.run('SELECT 1'));
});

test('a statement that ends the transaction as it fails gives its own error', async () => {
  const { database, async_database } = openSqliteDatabases(':memory:');
  database.exec(JARS);
  const failing = async_database.transaction(async (transaction) => {
    await transaction.run('INSERT INTO jars (n) VALUES (1)');
    await transaction.run('INSERT OR ROLLBACK INTO jars (n) VALUES (1)');
  });
  await assert.rejects(failing, /UNIQUE constraint failed/);
  assert.deepEqual(await async_database.all('SELECT n FROM jars'), []);
});

test('a read cannot leave a transaction open', async () => {
  const { database, async_database } = openSqliteDatabases(':memory:');
  for (const sql of ['BEGIN', 'SAVEPOINT here']) {
    await assert.rejects(async_database.get(sql), /Begin a transaction with/);
  }
  assert.equal(
    database.transaction(() => 'free'),
    'free',
  );
});
