import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { sessionReplySchema } from '@forkthisrecipe/shared';

import { migrate, MIGRATIONS } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';
import { signInWithGoogle, standInGoogle } from '../testing/google.ts';
import { addMember } from '../testing/members.ts';
import { startTestServer, TEST_NOW, type TestServer } from '../testing/test-server.ts';
import { recordUse, startSession } from './sessions.ts';
import { hashToken } from './tokens.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW_MS = new Date(TEST_NOW).getTime();

/** A member with a new session, and what a test does with it as the days pass. */
async function start(t: TestContext) {
  const server = await startTestServer({ google: standInGoogle() });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  return { server, ada, ...sessionOn(server, ada.token) };
}

function sessionOn(server: TestServer, token: string) {
  const started_at_ms = server.clock.now().getTime();
  const passTo = (day: number) =>
    server.clock.advance(started_at_ms + Math.round(day * DAY_MS) - server.clock.now().getTime());
  return {
    started_at_ms,
    passTo,
    /** The status a request gets that many days after the session began. */
    async useOnDay(day: number) {
      passTo(day);
      return (await server.api('GET', '/household', { token })).status;
    },
    stored: () =>
      server.database.get('SELECT * FROM sessions WHERE token_hash = ?', hashToken(token)),
  };
}

test('a session used on day 29 and again on day 58 still works', async (t) => {
  const { useOnDay } = await start(t);
  assert.equal(await useOnDay(29), 200);
  assert.equal(await useOnDay(58), 200);
});

test('a session ends when it has not been used for 30 days', async (t) => {
  const { useOnDay } = await start(t);
  assert.equal(await useOnDay(30 - 1 / DAY_MS), 200);
  assert.equal(await useOnDay(60 - 1 / DAY_MS), 401);
});

test('a session unused for 31 days has ended, and stays so', async (t) => {
  const { useOnDay } = await start(t);
  assert.equal(await useOnDay(31), 401);
  assert.equal(await useOnDay(31), 401);
});

test('a session ends 180 days after it began, however recently it was used', async (t) => {
  const { useOnDay, stored } = await start(t);
  const { expires_at_ms } = stored() ?? {};
  for (let day = 20; day < 180; day += 20) assert.equal(await useOnDay(day), 200);
  assert.equal(await useOnDay(180 - 1 / DAY_MS), 200);
  assert.equal(stored()?.expires_at_ms, expires_at_ms);

  assert.equal(await useOnDay(180), 401);
  assert.equal(await useOnDay(181), 401);
});

test('a session started through Google has the same limits', async (t) => {
  const { server } = await start(t);
  const signIn = async () => {
    const { token } = sessionReplySchema.parse(await (await signInWithGoogle(server)).json());
    return sessionOn(server, token);
  };
  const [unused, used] = [await signIn(), await signIn()];

  for (let day = 29; day < 180; day += 29) assert.equal(await used.useOnDay(day), 200);
  assert.equal(await unused.useOnDay(179), 401);
  assert.equal(await used.useOnDay(179), 200);
  assert.equal(await used.useOnDay(180), 401);
});

test('a session that has ended is refused just as an unknown token is', async (t) => {
  const { server, ada, passTo } = await start(t);
  const answer = async (token: string) => {
    const response = await server.api('GET', '/household', { token });
    const headers = [...response.headers].filter(([name]) => name !== 'date');
    return { status: response.status, headers, body: await response.json() };
  };
  const unknown = await answer('unknown');
  assert.equal(unknown.status, 401);

  passTo(31);
  assert.deepEqual(await answer(ada.token), unknown);
  passTo(181);
  assert.deepEqual(await answer(ada.token), unknown);
});

test('a use is written once a day at most', async (t) => {
  const { server, useOnDay, stored, started_at_ms } = await start(t);
  const at_start = stored();
  assert.equal(at_start?.last_used_at_ms, started_at_ms);

  // Not even a statement that would change nothing: it would still wait for the write lock.
  let writes_count = 0;
  const countNextWrite = () =>
    server.database.interrupt(/^\s*UPDATE sessions/, () => (writes_count += 1));
  countNextWrite();
  for (const day of [0, 0.5, 1 - 1 / DAY_MS]) assert.equal(await useOnDay(day), 200);
  assert.deepEqual(stored(), at_start);
  assert.equal(writes_count, 0);

  assert.equal(await useOnDay(1), 200);
  assert.equal(writes_count, 1);
  assert.equal(stored()?.last_used_at_ms, started_at_ms + DAY_MS);
  countNextWrite();
  assert.equal(await useOnDay(1.5), 200);
  assert.equal(writes_count, 1);
  assert.equal(stored()?.last_used_at_ms, started_at_ms + DAY_MS);
});

test('a use of one session moves no other', async (t) => {
  const { server, ada, useOnDay } = await start(t);
  const now_ms = server.clock.now().getTime();
  const laptop = sessionOn(
    server,
    startSession(server.database, { member_id: ada.id, now_ms }).token,
  );
  const before = laptop.stored();

  assert.equal(await useOnDay(2), 200);

  assert.deepEqual(laptop.stored(), before);
});

test('recording a use never moves a limit back, whatever order the uses arrive in', async (t) => {
  const { server, ada, stored, started_at_ms } = await start(t);
  const recordOnDay = (day: number) => {
    const now_ms = started_at_ms + day * DAY_MS;
    recordUse(server.database, { token_hash: hashToken(ada.token), now_ms });
    return (Number(stored()?.last_used_at_ms) - started_at_ms) / DAY_MS;
  };

  assert.equal(recordOnDay(10), 10);
  assert.equal(recordOnDay(5), 10);
  assert.equal(recordOnDay(10.5), 10);
  assert.equal(recordOnDay(11), 11);
});

test('recording a use does not bring back a session that has ended', async (t) => {
  const { server, ada, useOnDay, stored, started_at_ms } = await start(t);
  const before = stored();

  for (const day of [30, 31, 100]) {
    const now_ms = started_at_ms + day * DAY_MS;
    recordUse(server.database, { token_hash: hashToken(ada.token), now_ms });
    assert.deepEqual(stored(), before);
  }

  assert.equal(await useOnDay(31), 401);
});

test('recording a use writes nothing from 180 days after the session began', async (t) => {
  const { server, ada, stored, started_at_ms } = await start(t);
  const recordOnDay = (day: number) => {
    const now_ms = started_at_ms + Math.round(day * DAY_MS);
    recordUse(server.database, { token_hash: hashToken(ada.token), now_ms });
  };
  // Used often enough that only the 180-day limit is left to end it.
  for (let day = 20; day < 178; day += 20) recordOnDay(day);
  recordOnDay(178);
  const before = stored();
  assert.equal(before?.last_used_at_ms, started_at_ms + 178 * DAY_MS);

  for (const day of [180, 181]) {
    recordOnDay(day);
    assert.deepEqual(stored(), before);
  }

  recordOnDay(180 - 1 / DAY_MS);
  assert.equal(stored()?.last_used_at_ms, started_at_ms + 180 * DAY_MS - 1);
});

test('the next sign-in, by anybody, removes the sessions that have ended and no other', async (t) => {
  const { server, ada, useOnDay, passTo } = await start(t);
  const { token: unused_token } = startSession(server.database, {
    member_id: ada.id,
    now_ms: server.clock.now().getTime(),
  });
  const kept = () =>
    server.database.all('SELECT token_hash FROM sessions').map(({ token_hash }) => token_hash);
  assert.equal(await useOnDay(20), 200);

  passTo(31);
  assert.ok(kept().includes(hashToken(unused_token)));
  const bob = addMember(server, 'bob@example.test');
  assert.deepEqual(kept().sort(), [ada.token, bob.token].map(hashToken).sort());

  for (let day = 40; day < 180; day += 20) assert.equal(await useOnDay(day), 200);
  passTo(180);
  const eve = addMember(server, 'eve@example.test');
  assert.deepEqual(kept(), [hashToken(eve.token)]);
});

const MIGRATIONS_BEFORE_LAST_USED = 12;

/**
 * A server on a database that held a session before its last use was kept, begun that long ago, and
 * what the row and a use of it are then.
 */
async function startWithEarlierSession(t: TestContext, age_ms: number) {
  const database = openSqliteDatabase(':memory:');
  migrate(database, MIGRATIONS.slice(0, MIGRATIONS_BEFORE_LAST_USED));
  database.exec(`
    INSERT INTO households VALUES ('h', 1);
    INSERT INTO members VALUES ('c', 'h', 'ada@example.test', 'hash', 1);`);
  const token_hash = hashToken('earlier');
  const row = { token_hash, member_id: 'c', expires_at_ms: NOW_MS - age_ms + 180 * DAY_MS };
  database.run("INSERT INTO sessions VALUES (?, 'c', ?)", token_hash, row.expires_at_ms);
  migrate(database);
  const server = await startTestServer({ database });
  t.after(async () => {
    await server.stop();
    database.close();
  });
  const stored = () => {
    const found = database.get('SELECT * FROM sessions WHERE token_hash = ?', token_hash);
    return found && { ...found };
  };
  return { ...sessionOn(server, 'earlier'), database, token_hash, row, stored };
}

test('a session from before last use was kept has its row as it was, and goes with its member', async (t) => {
  const { database, row, stored } = await startWithEarlierSession(t, 20 * DAY_MS);

  assert.deepEqual(stored(), { ...row, last_used_at_ms: null });
  database.run('DELETE FROM members');
  assert.equal(stored(), undefined);
});

test('an earlier session begun under 30 days ago still works, and its first use is recorded', async (t) => {
  const { useOnDay, stored } = await startWithEarlierSession(t, 30 * DAY_MS - 1);

  assert.equal(await useOnDay(0), 200);
  assert.equal(stored()?.last_used_at_ms, NOW_MS);
  assert.equal(await useOnDay(29), 200);
  assert.equal(await useOnDay(59), 401);
});

test('an earlier session unused for 30 days after it began has ended, and stays so', async (t) => {
  const { useOnDay, database, token_hash, row, stored } = await startWithEarlierSession(
    t,
    30 * DAY_MS,
  );

  assert.equal(await useOnDay(0), 401);
  recordUse(database, { token_hash, now_ms: NOW_MS });
  assert.deepEqual(stored(), { ...row, last_used_at_ms: null });
  assert.equal(await useOnDay(0), 401);
});

test('an earlier session is removed at a sign-in once it has ended, and not before', async (t) => {
  const { database, stored } = await startWithEarlierSession(t, 30 * DAY_MS - 1);

  startSession(database, { member_id: 'c', now_ms: NOW_MS });
  assert.equal(stored()?.last_used_at_ms, null);
  startSession(database, { member_id: 'c', now_ms: NOW_MS + 1 });
  assert.equal(stored(), undefined);
});
