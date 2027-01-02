import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { ADAS_ITEM } from '../testing/kroger.ts';
import {
  askForTrip,
  finishTrip,
  KROGER_CODE as code,
  leaveForKroger,
  startWithKroger,
  TEN_MINUTES_MS,
  tripsIn,
} from '../testing/kroger-trips.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { refusalOf } from '../testing/recipes.ts';
import { clearExpiredRows, snapshotsWithoutExpiredRows } from './expired-rows.ts';
import { startTrip } from './trips.ts';

const HOUR_MS = 60 * 60 * 1000;
const NOBODYS = { outcome: 'expired', items_count: null, modality: null, recipe_id: null };

test('only the hash of the state is kept, for ten minutes', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id);
  assert.match(state, /^[\w-]{43}$/);
  const [trip] = tripsIn(server);
  assert.ok(trip && !JSON.stringify(trip).includes(state));
  assert.equal(trip.state_hash, createHash('sha256').update(state).digest('hex'));
  assert.deepEqual([trip.member_id, trip.household_id], [ada.id, ada.household_id]);
  assert.equal(trip.expires_at_ms, server.clock.now().getTime() + TEN_MINUTES_MS);
});

test('pickup or delivery goes with the trip to the cart, and is gone with the trip', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  for (const modality of ['DELIVERY', 'PICKUP'] as const) {
    const { state } = await leaveForKroger(ada, recipe_id, { modality });
    assert.equal(tripsIn(server)[0]?.modality, modality);
    await finishTrip(ada, { state, code });
    assert.equal(kroger.added.at(-1)?.modality, modality);
    assert.deepEqual(tripsIn(server), []);
  }
  assert.equal((await askForTrip(ada, recipe_id, { modality: 'delivery' })).status, 400);
});

test('a trip has no store in it, also when a page sends one', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  await leaveForKroger(ada, recipe_id, { store_id: '01400943' });
  assert.ok(!JSON.stringify(tripsIn(server)).includes('01400943'));
});

test('the same product chosen for two ingredients is one item of two', async (t) => {
  const { kroger, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id, { items: [ADAS_ITEM, ADAS_ITEM] });
  await finishTrip(ada, { state, code });
  assert.deepEqual(kroger.added[0]?.items, [{ ...ADAS_ITEM, quantity: 2 }]);
});

test('a product chosen more often than one trip can add is refused as the trip starts', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const most = { ...ADAS_ITEM, quantity: 40 };
  assert.equal((await askForTrip(ada, recipe_id, { items: [most, ADAS_ITEM] })).status, 400);
  assert.deepEqual(tripsIn(server), []);

  const items = [{ ...most, quantity: 39 }, ADAS_ITEM];
  const { state } = await leaveForKroger(ada, recipe_id, { items });
  assert.equal((await finishTrip(ada, { state, code })).outcome, 'added');
  assert.deepEqual(kroger.added[0]?.items, [most]);
});

test('a trip serves once, also when it is finished twice at the same moment', async (t) => {
  const { kroger, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id);
  const ends = await Promise.all([
    finishTrip(ada, { state, code }),
    finishTrip(ada, { state, code }),
  ]);
  assert.deepEqual(ends.map(({ outcome }) => outcome).sort(), ['added', 'expired']);
  assert.equal(kroger.grants.length, 1);
  assert.equal(kroger.added.length, 1);
});

test('a trip that took ten minutes adds nothing, and is cleared', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id);
  server.clock.advance(TEN_MINUTES_MS);
  assert.deepEqual(await finishTrip(ada, { state, code }), { ...NOBODYS, recipe_id });
  assert.deepEqual([kroger.grants, tripsIn(server)], [[], []]);
});

test('an expired trip is cleared by whoever comes next, and one still open is not', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  await leaveForKroger(ada, recipe_id);
  server.clock.advance(TEN_MINUTES_MS);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await leaveForKroger(bob, recipe_id);
  const members = () => tripsIn(server).map(({ member_id }) => member_id);
  assert.deepEqual(members(), [bob.id]);
  await finishTrip(ada, { state: 'nobody-knows-this' });
  assert.deepEqual(members(), [bob.id]);
});

test('another trip of the same member ends the one before', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const first = await leaveForKroger(ada, recipe_id);
  const second = await leaveForKroger(ada, recipe_id);
  assert.equal(tripsIn(server).length, 1);
  assert.deepEqual(await finishTrip(ada, { state: first.state, code }), NOBODYS);
  assert.equal(kroger.added.length, 0);
  await finishTrip(ada, { state: second.state, code });
  assert.equal(kroger.added.length, 1);
});

test('a trip is finished by the signed-in member who started it', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const eve = addMember(server, 'eve@example.test');
  const { state } = await leaveForKroger(ada, recipe_id);
  const before = tripsIn(server);

  const unsigned = await server.api('POST', '/kroger/trips/finish', { body: { state, code } });
  assert.equal(unsigned.status, 401);
  for (const other of [bob, eve]) {
    assert.deepEqual(await finishTrip(other, { state, code }), NOBODYS);
  }
  assert.deepEqual([kroger.grants, kroger.added], [[], []]);
  assert.deepEqual(tripsIn(server), before);

  assert.equal((await finishTrip(ada, { state, code })).outcome, 'added');
});

test('a trip is finished in the household it was started in', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  addMember(server, 'bob@example.test', ada.household_id);
  const { state } = await leaveForKroger(ada, recipe_id);
  assert.equal((await ada.api('POST', '/household/leave')).status, 200);
  assert.deepEqual(await finishTrip(ada, { state, code }), NOBODYS);
  assert.deepEqual([kroger.grants, kroger.added], [[], []]);
});

test('a member starts ten trips an hour, and the last stays open', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  for (let count = 0; count < 10; count += 1) await leaveForKroger(ada, recipe_id);
  const before = tripsIn(server);

  const refused = await askForTrip(ada, recipe_id);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '3600');
  assert.deepEqual(await refused.json(), {
    error: 'Too many attempts. Wait a while and try again.',
  });
  assert.deepEqual(tripsIn(server), before);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await leaveForKroger(bob, recipe_id);

  server.clock.advance(HOUR_MS);
  await leaveForKroger(ada, recipe_id);
});

test('a state that matches no trip of the member uses up none of their finishes', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const bobs = await leaveForKroger(bob, recipe_id);
  for (let count = 0; count < 15; count += 1) {
    await finishTrip(ada, { state: 'made-up', code });
    await finishTrip(ada, { state: bobs.state, code });
  }
  const { state } = await leaveForKroger(ada, recipe_id);
  assert.equal((await finishTrip(ada, { state, code })).outcome, 'added');
});

test('a member finishes twenty of their trips an hour, and the last stays open', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const { async_database, clock } = server;
  // Not through the route, which lets a member start fewer than this.
  const leave = async ({ id: member_id, household_id }: TestMember) => {
    const now_ms = clock.now().getTime();
    const chosen = { recipe_id, items: [ADAS_ITEM], returns_to: 'website' as const };
    const { state } = await async_database.transaction((transaction) =>
      startTrip(transaction, { ...chosen, member_id, household_id, now_ms }),
    );
    return state;
  };
  for (let count = 0; count < 20; count += 1) {
    assert.equal((await finishTrip(ada, { state: await leave(ada), code })).outcome, 'added');
  }
  const finish = ada.api('POST', '/kroger/trips/finish', { state: await leave(ada), code });
  assert.equal(await refusalOf(finish, 429), 'Too many attempts. Wait a while and try again.');
  assert.equal(kroger.grants.length, 20);
  assert.deepEqual(
    tripsIn(server).map(({ member_id }) => member_id),
    [ada.id],
  );
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  assert.equal((await finishTrip(bob, { state: await leave(bob), code })).outcome, 'added');

  clock.advance(HOUR_MS);
  assert.equal((await finishTrip(ada, { state: await leave(ada), code })).outcome, 'added');
});

test('clearing deletes the expired trips only', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  const { async_database, clock } = server;
  await leaveForKroger(ada, recipe_id);
  clock.advance(TEN_MINUTES_MS - 2000);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await leaveForKroger(bob, recipe_id);
  await clearExpiredRows({ async_database, clock, log_error: () => assert.fail() });
  assert.equal(tripsIn(server).length, 2);
  clock.advance(1000);
  await clearExpiredRows({ async_database, clock, log_error: () => assert.fail() });
  assert.deepEqual(
    tripsIn(server).map(({ member_id }) => member_id),
    [bob.id],
  );
});

test('a snapshot is taken after the expired trips are deleted', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  await leaveForKroger(ada, recipe_id);
  server.clock.advance(TEN_MINUTES_MS);
  let trips_when_taken: unknown;
  const snapshots = snapshotsWithoutExpiredRows(
    {
      async take() {
        trips_when_taken = tripsIn(server);
        return { size_bytes: 0, read: () => new ReadableStream() };
      },
      remove: async () => {},
    },
    { ...server, log_error: () => assert.fail() },
  );
  await snapshots.take();
  assert.deepEqual(trips_when_taken, []);
});

test('a snapshot is taken also when the expired trips cannot be deleted', async (t) => {
  const { server } = await startWithKroger(t);
  const failure = new Error('the disk is full');
  server.database.interrupt(/^DELETE FROM kroger_trips/, () => {
    throw failure;
  });
  const errors: unknown[] = [];
  const snapshot = { size_bytes: 7, read: () => new ReadableStream() };
  const snapshots = snapshotsWithoutExpiredRows(
    { take: async () => snapshot, remove: async () => {} },
    { ...server, log_error: (error) => errors.push(error) },
  );
  assert.equal(await snapshots.take(), snapshot);
  assert.deepEqual(errors, [failure]);
});

test('a trip needs a recipe of the household and at least one product', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  assert.equal(
    await refusalOf(askForTrip(ada, randomUUID()), 404),
    'That recipe is not in your recipe box.',
  );
  for (const fields of [
    { items: [] },
    { items: Array(41).fill(ADAS_ITEM) },
    { items: [{ ...ADAS_ITEM, quantity: 0 }] },
    { items: [{ ...ADAS_ITEM, upc: 'flour' }] },
    { returns_to: 'https://evil.example' },
  ]) {
    assert.equal((await askForTrip(ada, recipe_id, fields)).status, 400, JSON.stringify(fields));
  }
  assert.deepEqual(tripsIn(server), []);
});

test("deleting an account ends the member's trip", async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  addMember(server, 'bob@example.test', ada.household_id);
  await leaveForKroger(ada, recipe_id);
  assert.equal((await ada.api('DELETE', '/account')).status, 204);
  assert.deepEqual(tripsIn(server), []);
});
