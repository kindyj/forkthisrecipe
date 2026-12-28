import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { recipeSchema } from '@forkthisrecipe/shared';

import { PageError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import {
  EGGS,
  FLOUR,
  line,
  MISSED,
  report,
  rereadAs,
  SALT,
  send,
  sharedLines,
  startWithImport,
  usesIn,
  WRONG,
  withLines,
} from '../testing/mistake-reports.ts';
import { NO_RECIPE, POST_URL, RECIPE, startWithPost } from '../testing/post-server.ts';
import { slowDown } from '../testing/recipe-ports.ts';
import { importLink, readRecipe, refusalOf, VIDEO_URL } from '../testing/recipes.ts';

// What may have changed while the AI read, and which reports wait for one reading.

const OTHER_URL = 'https://www.youtube.com/watch?v=anothervide';
const NOT_TAKEN = /bears this out, but the shared recipe could not take the correction\.$/;

async function importAs(member: TestMember, id: string, url: string) {
  const response = await member.api('POST', '/recipes/import', { id, url });
  assert.equal(response.status, 201);
  return recipeSchema.parse(await response.json());
}

test("the source's limits are checked again when a correction is written", async (t) => {
  const { server, ada } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const herbs = Array.from({ length: 199 }, (_, index) => line('', `herb ${index}`));
  rereadAs(server, withLines(...herbs));
  const [adas, bobs] = [await importLink(ada, OTHER_URL), await importLink(bob, OTHER_URL)];
  const milk = line('1 cup', 'milk');
  rereadAs(server, withLines(EGGS, milk));
  slowDown(server.recipe_ai);

  const reported = await Promise.all([
    report(ada, adas, MISSED),
    report(bob, bobs, { ...MISSED, ingredient_name: 'milk', quantity_text: '1 cup' }),
  ]);

  assert.deepEqual(reported.map(({ outcome }) => outcome).sort(), ['confirmed', 'not_read']);
  assert.match(reported.find(({ outcome }) => outcome === 'not_read')?.message ?? '', NOT_TAKEN);
  assert.equal((await sharedLines(server, adas)).length, 200);
  await importLink(addMember(server, 'eve@example.test'), OTHER_URL);
});

test('a source that says something else by now is not corrected, nor said to be', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const [bob, eve] = [addMember(server, 'bob@example.test'), addMember(server, 'eve@example.test')];
  const [bobs, eves] = [await importLink(bob), await importLink(eve)];
  const other = { ...WRONG, quantity_text: '250 g' };
  assert.equal((await report(bob, bobs, other)).outcome, 'not_confirmed');
  server.database.run('DELETE FROM ai_uses');
  rereadAs(server, withLines(line('300 g', 'flour')));
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    assert.equal((await report(eve, eves, other)).outcome, 'confirmed');
    return read();
  };

  const reported = await report(ada, recipe, WRONG);

  assert.equal(reported.outcome, 'not_read');
  assert.match(reported.message, NOT_TAKEN);
  assert.deepEqual(await sharedLines(server, recipe), [line('250 g', 'flour'), SALT]);
  // The reading found the mistake, so it is the site's use all the same.
  assert.deepEqual(usesIn(server), [{ kind: 'report', tier: 'free', is_site_only: 1 }]);
  assert.match(await refusalOf(send(ada, recipe, WRONG), 409), /does not say that any more/);
});

test('a source taken off the site while the AI reads is not corrected, nor said to be', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const contents = () =>
    server.database.all('SELECT content FROM sources').map((row) => ({ ...row }));
  const before = contents();
  rereadAs(server, withLines(FLOUR, EGGS));
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    const body = { address: VIDEO_URL, reason: 'Mine.' };
    assert.equal((await server.api('POST', '/removal-requests', { body })).status, 204);
    return read();
  };

  const reported = await report(ada, recipe, MISSED);

  assert.equal(reported.outcome, 'not_read');
  assert.match(reported.message, NOT_TAKEN);
  assert.deepEqual(contents(), before);
});

test('a post whose video could not be watched is read when the report is sent again', async (t) => {
  const { server, ada } = await startWithPost(t, [RECIPE, NO_RECIPE, NO_RECIPE, RECIPE]);
  const recipe = await importLink(ada, POST_URL);
  const { open } = server.video_files;
  server.video_files.open = async () => {
    throw new PageError('it answered 403');
  };

  const unwatched = await report(ada, recipe, MISSED);
  assert.equal(unwatched.outcome, 'not_read');
  assert.match(unwatched.message, /could not be read again just now/);
  const [, use] = usesIn(server);
  assert.deepEqual(use, { kind: 'report', tier: 'free', is_site_only: 0 });

  server.video_files.open = open;
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'not_confirmed');
  assert.equal(server.recipe_ai.asked.length, 4);
});

test('reports in two households are two, also where their recipes have one id', async (t) => {
  const { server, ada } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const id = randomUUID();
  const adas = await importAs(ada, id, OTHER_URL);
  const bobs = await importAs(bob, id, VIDEO_URL);
  server.recipe_ai.asked.length = 0;
  slowDown(server.recipe_ai);
  await Promise.all([report(ada, adas, MISSED), report(bob, bobs, MISSED)]);
  assert.equal(server.recipe_ai.asked.length, 2);
  for (const member of [ada, bob]) {
    const { current_version } = await readRecipe(member, { id });
    assert.deepEqual(current_version.content, withLines(FLOUR, SALT, EGGS));
  }
});

test('a report borne out in one household confirms none of another recipe with its id', async (t) => {
  const { server, ada } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const id = randomUUID();
  const adas = await importAs(ada, id, OTHER_URL);
  const bobs = await importAs(bob, id, VIDEO_URL);
  assert.equal((await report(ada, adas, MISSED)).outcome, 'not_confirmed');
  rereadAs(server, withLines(FLOUR, EGGS));

  assert.equal((await report(bob, bobs, MISSED)).outcome, 'confirmed');

  const outcomeIn = (household_id: string) =>
    server.database.get('SELECT outcome FROM mistake_reports WHERE household_id = ?', household_id)
      ?.outcome;
  assert.equal(outcomeIn(ada.household_id), 'not_confirmed');
  assert.equal(outcomeIn(bob.household_id), 'confirmed');
});

test('the same mistake in two recipes of a household is two reports', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const other = await importLink(ada, OTHER_URL);
  server.recipe_ai.asked.length = 0;
  slowDown(server.recipe_ai);
  const id = randomUUID();
  await Promise.all([report(ada, recipe, MISSED, id), report(ada, other, MISSED)]);
  assert.equal(server.recipe_ai.asked.length, 2);
  for (const reported of [recipe, other]) {
    const { current_version } = await readRecipe(ada, reported);
    assert.deepEqual(current_version.content, withLines(FLOUR, SALT, EGGS));
  }
  const again = send(ada, other, MISSED, id);
  assert.equal(await refusalOf(again, 409), 'That id belongs to another report.');
});

test('an unexpected failure is not taken for an original that could not be read', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  server.database.interrupt(/^UPDATE ai_uses SET model_id/, () => {
    throw new Error('the disk is full');
  });
  assert.equal((await send(ada, recipe, MISSED)).status, 500);
  assert.match(String(server.logged_errors[0]), /the disk is full/);
});
