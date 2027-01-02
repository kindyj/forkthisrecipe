import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import type { Recipe } from '@forkthisrecipe/shared';

import { LeftHouseholdError } from '../households/index.ts';
import { videoSlots } from '../sources/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import {
  EGGS,
  FLOUR,
  MISSED,
  SALT,
  send,
  sharedLines,
  startWithImport,
  usesIn,
  withLines,
} from '../testing/mistake-reports.ts';
import { importLink, refusalOf } from '../testing/recipes.ts';
import { TEST_LIMITS, type TestServer } from '../testing/test-server.ts';
import { mistakeReporter } from './reporting.ts';

/** Makes a change after a report has been read about, and before its use is taken. */
async function changingBeforeTheUse(t: TestContext) {
  const started = await startWithImport(t);
  const { database } = started.server;
  const change = (sql: string, ...values: string[]) =>
    database.interrupt(/^SELECT 1 FROM mistake_reports/, () => {
      setImmediate(() => database.run(sql, ...values));
    });
  return { ...started, change };
}

test('an id that another report takes before the use is taken is refused', async (t) => {
  const { server, ada, recipe, change } = await changingBeforeTheUse(t);
  const id = randomUUID();
  change(
    `INSERT INTO mistake_reports (household_id, id, recipe_id, mistake_key, outcome,
       reported_at_ms) VALUES (?, ?, ?, 'another', 'not_read', 1)`,
    ...[ada.household_id, id, recipe.id],
  );

  const answer = send(ada, recipe, MISSED, id);

  assert.equal(await refusalOf(answer, 409), 'That id belongs to another report.');
  assert.equal(server.recipe_ai.asked.length, 0);
  assert.deepEqual(server.database.all('SELECT id FROM ai_uses'), []);
});

test('a recipe deleted before the use is taken is not found', async (t) => {
  const { server, ada, recipe, change } = await changingBeforeTheUse(t);
  change('DELETE FROM recipes WHERE id = ?', recipe.id);

  const answer = send(ada, recipe, MISSED);

  assert.match(await refusalOf(answer, 404), /recipe/);
  assert.equal(server.recipe_ai.asked.length, 0);
  assert.deepEqual(server.database.all('SELECT id FROM ai_uses'), []);
});

/** Takes reports without HTTP, so that several are certain to be sent in the same turn. */
function reporterOn(server: TestServer, free_uses_per_month = 5) {
  const reportMistake = mistakeReporter({
    ...server,
    allowance_limits: { ...TEST_LIMITS, free_uses_per_month },
    log_error: () => {},
    video_slots: videoSlots(),
  });
  return ({ id, email, household_id }: TestMember, recipe: Recipe) =>
    reportMistake(
      { id, email, household_id },
      { household_id, recipe_id: recipe.id },
      { id: randomUUID(), mistake: MISSED },
    );
}

/** Ada's household has the pancakes, and so does Bob's. */
async function startWithTwoHouseholds(t: TestContext) {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  return { server, ada, recipe, bob, bobs };
}

const reportsIn = ({ database }: TestServer, { household_id }: TestMember) =>
  database.all('SELECT id FROM mistake_reports WHERE household_id = ?', household_id).length;

test('a report sent while the first is being kept is one reported before', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  const sendNow = reporterOn(server);

  const [first, second] = await Promise.all([sendNow(ada, recipe), sendNow(cam, recipe)]);

  assert.deepEqual([first.is_new, second.is_new], [true, false]);
  assert.equal(second.reply.outcome, first.reply.outcome);
  assert.match(second.reply.message, /^Your household has reported this before\./);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test('a member with uses is not refused for one who sent it with none', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  server.database.run('INSERT INTO beta_testers VALUES (?, 1)', cam.email);
  const sendNow = reporterOn(server, 0);

  const [first, second] = await Promise.allSettled([sendNow(ada, recipe), sendNow(cam, recipe)]);

  assert.equal(first.status, 'rejected');
  assert.equal(second.status, 'fulfilled');
  assert.equal(second.value.is_new, true);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test("a second household's report sent together with the first is not read again", async (t) => {
  const { server, ada, recipe, bob, bobs } = await startWithTwoHouseholds(t);
  const sendNow = reporterOn(server);

  const reported = await Promise.all([sendNow(ada, recipe), sendNow(bob, bobs)]);

  for (const { reply, is_new } of reported) {
    assert.deepEqual([reply.outcome, is_new], ['confirmed', true]);
    assert.deepEqual(reply.recipe.current_version.content, withLines(FLOUR, SALT, EGGS));
  }
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, EGGS]);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(server).length, 1);
});

test('when the first of three reports cannot be kept, the third waits for the second', async (t) => {
  const { server, ada, recipe, bob, bobs } = await startWithTwoHouseholds(t);
  const eve = addMember(server, 'eve@example.test');
  const eves = await importLink(eve);
  server.database.run('INSERT INTO beta_testers VALUES (?, 1), (?, 1)', bob.email, eve.email);
  const sendNow = reporterOn(server, 0);

  const [first, second, third] = await Promise.allSettled([
    sendNow(ada, recipe),
    sendNow(bob, bobs),
    sendNow(eve, eves),
  ]);

  assert.equal(first.status, 'rejected');
  assert.ok(second.status === 'fulfilled' && third.status === 'fulfilled');
  const outcomes = [second.value, third.value].map(({ reply }) => reply.outcome);
  assert.deepEqual(outcomes, ['confirmed', 'confirmed']);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(server).length, 1);
});

test('a reading that ends leaves others waiting for the one that began meanwhile', async (t) => {
  const { server, ada: cam, recipe, bob, bobs } = await startWithTwoHouseholds(t);
  const sendNow = reporterOn(server);
  const asked = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    asked.resolve();
    await answered.promise;
    return read();
  };
  const first = sendNow(cam, recipe);
  await asked.promise;
  // Cam goes to Bob's household, where a report of Cam's own is no second one.
  const { household_id } = bob;
  server.database.run('UPDATE members SET household_id = ? WHERE id = ?', household_id, cam.id);

  answered.resolve();
  // A tick comes once the first reading has done all it can in this turn: its use is settled in the
  // next, just before the second report is kept.
  await new Promise<void>((resolve) => process.nextTick(resolve));
  const second = sendNow({ ...cam, household_id }, bobs);
  const third = first.catch(() => sendNow(bob, bobs));

  assert.equal((await second).is_new, true);
  assert.equal((await third).is_new, false);
});

for (const { name, household } of [
  { name: 'that others are still in', household: 'kept' },
  { name: 'that is gone with its last member', household: 'deleted' },
]) {
  test(`a member who left a household ${name} while waiting changes nothing`, async (t) => {
    const { server, ada, recipe, bob, bobs } = await startWithTwoHouseholds(t);
    const { database } = server;
    const sendNow = reporterOn(server);

    const first = sendNow(ada, recipe);
    const second = sendNow(bob, bobs);
    database.run('UPDATE members SET household_id = ? WHERE id = ?', ada.household_id, bob.id);
    if (household === 'deleted') {
      database.run('DELETE FROM households WHERE id = ?', bob.household_id);
    }

    await assert.rejects(second, LeftHouseholdError);
    await first;
    assert.equal(reportsIn(server, bob), 0);
    const versions = database.all(
      'SELECT id FROM recipe_versions WHERE household_id = ?',
      bob.household_id,
    );
    assert.equal(versions.length, household === 'deleted' ? 0 : 1);
    assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
  });
}
