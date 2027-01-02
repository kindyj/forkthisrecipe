import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openSqliteDatabases } from '../ports/sqlite-database.ts';
import { interruptibleDatabases } from './interruptible-database.ts';

const ADD = 'INSERT INTO jars VALUES (1)';
const READ = 'SELECT n FROM jars';
const stop = new Error('stop');

function jars() {
  const ports = interruptibleDatabases(openSqliteDatabases(':memory:'));
  ports.database.exec('CREATE TABLE jars (n INTEGER) STRICT');
  const count = () => ports.database.all(READ).length;
  const fail = () => {
    throw stop;
  };
  return { ...ports, count, fail };
}

test('a write through either port can be made to fail, once', async () => {
  const { database, async_database, count, fail } = jars();
  database.interrupt(/^INSERT/, fail);
  assert.throws(() => database.run(ADD), stop);
  database.interrupt(/^INSERT/, fail);
  await assert.rejects(async_database.run(ADD), stop);
  assert.equal(count(), 0);
  await async_database.run(ADD);
  assert.equal(count(), 1);
});

test('a write in a transaction of the async port can be made to fail', async () => {
  const { database, async_database, count, fail } = jars();
  const addTwo = () =>
    async_database.transaction(async (transaction) => {
      await transaction.run(ADD);
      await transaction.run('INSERT INTO jars VALUES (2)');
    });
  database.interrupt(/VALUES \(2\)/, fail);
  await assert.rejects(addTwo(), stop);
  assert.equal(count(), 0);
  await addTwo();
  assert.equal(count(), 2);
});

test('something can happen just after a read through either port', async () => {
  const { database, async_database, count } = jars();
  const add = () => void database.run(ADD);
  database.interrupt(/^SELECT n/, add);
  assert.equal(database.get(READ), undefined);
  assert.equal(count(), 1);
  database.exec('DELETE FROM jars');
  database.interrupt(/^SELECT n/, add);
  assert.equal(await async_database.get(READ), undefined);
  assert.equal(count(), 1);
  await async_database.transaction(async (transaction) => {
    database.interrupt(/^SELECT n/, add);
    await transaction.get(READ);
  });
  assert.equal(count(), 2);
});
