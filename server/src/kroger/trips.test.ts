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
import { addMember } from '../testing/members.ts';
import { refusalOf } from '../testing/recipes.ts';

const NOBODYS = { outcome: 'expired', items_count: null, recipe_id: null };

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

test('the same product chosen for two ingredients is one item of two', async (t) => {
  const { kroger, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id, { items: [ADAS_ITEM, ADAS_ITEM] });
  await finishTrip(ada, { state, code });
  assert.deepEqual(kroger.added[0]?.items, [{ ...ADAS_ITEM, quantity: 2 }]);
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
