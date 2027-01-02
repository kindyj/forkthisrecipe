import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { LeftHouseholdError } from '../households/index.ts';
import { AiSentError, type Transaction } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { addMember } from '../testing/members.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { startTestServer, TEST_LIMITS } from '../testing/test-server.ts';
import { OutOfAllowanceError, useAi } from './uses.ts';

const answer = async () => ({ spend: SPEND });

async function start(t: TestContext, limits: Partial<typeof TEST_LIMITS> = {}) {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const { database, async_database, clock } = server;
  const options = {
    ...{ database, async_database, clock, log_error: () => {} },
    allowance_limits: { ...TEST_LIMITS, ...limits },
  };
  const uses = () =>
    database
      .all('SELECT model_id, is_free FROM ai_uses ORDER BY is_free')
      .map((row) => ({ ...row }));
  const testers = () => database.all('SELECT email FROM beta_testers').length;
  return { server, ada, database, options, uses, testers };
}

const ADD_TESTER = "INSERT INTO beta_testers VALUES ('eve@example.test', 1)";

test('two requests at the same moment cannot both take the last use', async (t) => {
  const { ada, options, uses } = await start(t, { free_uses_per_month: 1 });
  const take = () => useAi(options, { member: ada, kind: 'text' }, answer);

  const [first, second] = await Promise.allSettled([take(), take()]);

  assert.equal(first.status, 'fulfilled');
  assert.ok(second.status === 'rejected' && second.reason instanceof OutOfAllowanceError);
  assert.equal(uses().length, 1);
});

test('the allowance is read as it is when the use is taken', async (t) => {
  const { ada, database, options, uses } = await start(t, { free_uses_per_month: 0 });

  const taking = useAi(options, { member: ada, kind: 'text' }, answer);
  database.run('INSERT INTO beta_testers VALUES (?, 1)', ada.email);

  await taking;
  assert.equal(uses().length, 1);
});

test('a member who left the household before the use is taken takes none', async (t) => {
  const { server, ada, database, options, uses } = await start(t);
  const other = addMember(server, 'bob@example.test');

  const taking = useAi(options, { member: ada, kind: 'text' }, answer);
  database.run('UPDATE members SET household_id = ? WHERE id = ?', other.household_id, ada.id);

  await assert.rejects(taking, LeftHouseholdError);
  assert.deepEqual(uses(), []);
});

test('what is written first is kept with the use', async (t) => {
  const { ada, options, uses, testers } = await start(t);
  const use = {
    ...{ member: ada, kind: 'text' as const },
    async writeFirst(transaction: Transaction) {
      await transaction.run(ADD_TESTER);
    },
  };

  await useAi(options, use, answer);

  assert.equal(testers(), 1);
  assert.equal(uses().length, 1);
});

test('neither the use nor what is written first is kept when the use cannot be', async (t) => {
  const { ada, database, options, uses, testers } = await start(t);
  database.interrupt(/^INSERT INTO ai_uses/, () => {
    throw new Error('the disk is full');
  });
  const use = {
    ...{ member: ada, kind: 'text' as const },
    writeFirst: () => void database.run(ADD_TESTER),
  };

  await assert.rejects(useAi(options, use, answer), /the disk is full/);

  assert.equal(testers(), 0);
  assert.deepEqual(uses(), []);
});

test('a refusal from what is written first, after a wait, takes no use', async (t) => {
  const { ada, options, uses, testers } = await start(t);
  let is_asked = false;
  const use = {
    ...{ member: ada, kind: 'text' as const },
    async writeFirst(transaction: Transaction) {
      await transaction.run(ADD_TESTER);
      throw new ReplyError(409, 'Not that.');
    },
  };
  const ask = async () => {
    is_asked = true;
    return answer();
  };

  await assert.rejects(useAi(options, use, ask), /Not that/);

  assert.equal(is_asked, false);
  assert.equal(testers(), 0);
  assert.deepEqual(uses(), []);
});

test('the AI is not asked inside a transaction', async (t) => {
  const { ada, database, options } = await start(t);

  await useAi(options, { member: ada, kind: 'text' }, async () => {
    await nextTurn();
    database.run(ADD_TESTER);
    return answer();
  });
});

test('a use that failed is given back or recorded before the failure is told', async (t) => {
  const { ada, options, uses } = await start(t);
  const failing = (error: Error) =>
    useAi(options, { member: ada, kind: 'text' }, () => Promise.reject(error));

  await assert.rejects(failing(new Error('unreachable')), /could not read that/);
  assert.deepEqual(uses(), []);

  await assert.rejects(failing(new AiSentError('unreadable', SPEND)), /could not read that/);
  assert.deepEqual(uses(), [{ model_id: SPEND.model_id, is_free: 0 }]);
});

test('two free answers at the same moment cannot both have the last free one', async (t) => {
  const { ada, options, uses } = await start(t, { free_uses_per_month: 10 });
  const free = () =>
    useAi(options, { member: ada, kind: 'text' }, async () => ({ spend: SPEND, is_free: true }));
  for (let made = 0; made < 4; made += 1) await free();

  await Promise.all([free(), free()]);

  assert.deepEqual(
    uses().map(({ is_free }) => is_free),
    [0, 1, 1, 1, 1, 1],
  );
});

test('what a use cost and how it counts are kept together or not at all', async (t) => {
  const { ada, database, options, uses } = await start(t);
  database.interrupt(/^UPDATE ai_uses SET is_free/, () => {
    throw new Error('the disk is full');
  });

  const taking = useAi(options, { member: ada, kind: 'text' }, async () => ({
    spend: SPEND,
    is_free: true,
  }));

  await assert.rejects(taking, /the disk is full/);
  assert.deepEqual(uses(), [{ model_id: null, is_free: 0 }]);
});
