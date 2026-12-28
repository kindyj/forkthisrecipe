import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addMember } from '../testing/members.ts';
import {
  EGGS,
  FLOUR,
  line,
  MISSED,
  report,
  rereadAs,
  SALT,
  sharedLines,
  startWithImport,
  usesIn,
  WRONG,
  withLines,
} from '../testing/mistake-reports.ts';
import { importLink, readRecipe } from '../testing/recipes.ts';

// A source is also put right when a second member reports the same mistake independently.

test('a second member who reports the same mistake has the source changed, unasked', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  await report(ada, recipe, MISSED);
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);

  const second = await report(bob, bobs, { ...MISSED, ingredient_name: 'Eggs' });

  assert.equal(second.outcome, 'confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, line('2', 'Eggs')]);
  assert.equal((await readRecipe(bob, bobs)).versions.length, 2);
  // The second report needs no reading, so it is nobody's use.
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(server).length, 1);
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'confirmed');
});

test('a second member with no uses left can still report what somebody else has', async (t) => {
  const { server, ada, recipe } = await startWithImport(t, { free_uses_per_month: 1 });
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  await report(ada, recipe, WRONG);
  server.database.run(
    `INSERT INTO ai_uses (id, member_id, tier, kind, used_at_ms) VALUES ('u', ?, 'free', 'text', ?)`,
    ...[bob.id, server.clock.now().getTime()],
  );
  assert.equal((await report(bob, bobs, WRONG)).outcome, 'confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [line('300 g', 'flour'), SALT]);
});

test('a second report of another mistake is a report of its own', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  await report(ada, recipe, MISSED);
  for (const other of [WRONG, { ...MISSED, quantity_text: '3' }]) {
    assert.equal((await report(bob, bobs, other)).outcome, 'not_confirmed');
  }
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
  assert.equal(server.recipe_ai.asked.length, 3);
});

test('the same mistake in another source does not count', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob, 'https://www.youtube.com/watch?v=anothervide');
  await report(ada, recipe, MISSED);
  assert.equal((await report(bob, bobs, MISSED)).outcome, 'not_confirmed');
  assert.deepEqual(await sharedLines(server, bobs), [FLOUR, SALT]);

  // Nor does putting one source right close the reports on another.
  const eve = addMember(server, 'eve@example.test');
  assert.equal((await report(eve, await importLink(eve), MISSED)).outcome, 'confirmed');
  assert.deepEqual(await sharedLines(server, bobs), [FLOUR, SALT]);
  const eves = await importLink(eve, 'https://www.youtube.com/watch?v=anothervide');
  assert.equal((await report(eve, eves, MISSED)).outcome, 'confirmed');
  assert.deepEqual(await sharedLines(server, bobs), [FLOUR, SALT, EGGS]);
});

test('somebody of the same household is no second member', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    throw new Error('it answered 500');
  };
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'not_read');
  server.recipe_ai.read = read;
  assert.equal((await report(cam, recipe, MISSED)).outcome, 'not_confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
});

test('the same member in another household is no second member', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  await report(cam, recipe, MISSED);
  assert.equal((await cam.api('POST', '/household/leave')).status, 200);
  const cams = await importLink(cam);
  assert.equal((await report(cam, cams, MISSED)).outcome, 'not_confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
});

test('the report of a deleted account stays with the household and counts for nobody', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  await report(cam, recipe, MISSED);
  await cam.api('DELETE', '/account');
  const kept = server.database.all('SELECT reported_by_member_id AS member FROM mistake_reports');
  assert.deepEqual(
    kept.map(({ member }) => member),
    [null],
  );
  const bob = addMember(server, 'bob@example.test');
  assert.equal((await report(bob, await importLink(bob), MISSED)).outcome, 'not_confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
});

test('a report that was confirmed does not count towards a later change', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const [bob, eve] = [addMember(server, 'bob@example.test'), addMember(server, 'eve@example.test')];
  const bobs = await importLink(bob);
  const eves = await importLink(eve);
  rereadAs(server, withLines(line('300 g', 'flour')));
  assert.equal((await report(ada, recipe, WRONG)).outcome, 'confirmed');
  rereadAs(server, withLines(FLOUR));
  const back = { ...WRONG, read_quantity_text: '300 g', quantity_text: '200 g' };
  assert.equal((await report(bob, bobs, back)).outcome, 'confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);

  assert.equal((await report(eve, eves, WRONG)).outcome, 'not_confirmed');
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
});

test('a second report while the AI reads for the first settles both', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    assert.equal((await report(bob, bobs, MISSED)).outcome, 'confirmed');
    return read();
  };
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'confirmed');
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, EGGS]);
});
