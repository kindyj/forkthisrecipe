import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

import {
  askForTrip,
  finishTrip,
  KROGER_CODE as code,
  leaveForKroger,
  startWithKroger,
  tripsIn,
} from '../testing/kroger-trips.ts';
import { addMember } from '../testing/members.ts';
import { refusalOf } from '../testing/recipes.ts';
import type { TestServer } from '../testing/test-server.ts';
import { takeTrip } from './trips.ts';

/** The read that says who sent a request, which is its first. */
const WHO_ASKS = /FROM sessions JOIN members/;
const WHICH_RECIPE = /^SELECT id FROM recipes/;

/** Does `act` in the turn of the event loop that follows the next such read. */
function inTurnAfter({ database }: TestServer, statement: RegExp, act: () => void) {
  database.interrupt(statement, () => void setImmediate(act));
}

test('a member who has left the household before a trip is kept starts none', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const eve = addMember(server, 'eve@example.test');
  inTurnAfter(server, WHO_ASKS, () => {
    const move = 'UPDATE members SET household_id = ? WHERE id = ?';
    server.database.run(move, eve.household_id, ada.id);
  });
  assert.equal(
    await refusalOf(askForTrip(ada, recipe_id), 409),
    'You left the household before this was saved. Try again.',
  );
  assert.deepEqual([tripsIn(server), kroger.states], [[], []]);
});

test('a recipe removed before a trip is kept starts none', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  inTurnAfter(server, WHO_ASKS, () => {
    server.database.run('DELETE FROM recipes WHERE id = ?', recipe_id);
  });
  assert.equal(
    await refusalOf(askForTrip(ada, recipe_id), 404),
    'That recipe is not in your recipe box.',
  );
  assert.deepEqual([tripsIn(server), kroger.states], [[], []]);
});

test('nothing else is done between the look for the recipe and the keeping of the trip', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  let trips_count_next: number | undefined;
  inTurnAfter(server, WHICH_RECIPE, () => {
    trips_count_next = tripsIn(server).length;
  });
  await leaveForKroger(ada, recipe_id);
  await nextTurn();
  assert.equal(trips_count_next, 1);
});

test('of two trips started at once with one left in the hour, one starts and stays open', async (t) => {
  const { kroger, ada, recipe_id } = await startWithKroger(t);
  for (let count = 0; count < 9; count += 1) await leaveForKroger(ada, recipe_id);

  const answers = await Promise.all([askForTrip(ada, recipe_id), askForTrip(ada, recipe_id)]);

  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 429]);
  assert.equal(kroger.states.length, 10);
  const state = kroger.states.at(-1) ?? '';
  assert.equal((await finishTrip(ada, { state, code })).outcome, 'added');
});

test('of twenty-five trips started at once, ten start', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const asking = Array.from({ length: 25 }, () => askForTrip(ada, recipe_id));
  const statuses = (await Promise.all(asking)).map(({ status }) => status);
  assert.equal(statuses.filter((status) => status === 201).length, 10);
  assert.equal(statuses.filter((status) => status === 429).length, 15);
  assert.deepEqual([kroger.states.length, tripsIn(server).length], [10, 1]);
});

test('a trip taken twice in the same turn is given once, and counted once', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id);
  let finishes_count = 0;
  const take = () =>
    takeTrip(server.async_database, {
      ...{ state, member_id: ada.id, household_id: ada.household_id },
      now_ms: server.clock.now().getTime(),
      countFinish: () => (finishes_count += 1),
    });
  const taken = await Promise.all([take(), take()]);
  assert.equal(taken.filter((trip) => trip !== undefined).length, 1);
  assert.equal(finishes_count, 1);
});
