import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aiAllowanceSchema } from '@forkthisrecipe/shared';

import { AiNotSetUpError, AiSentError } from '../ports/index.ts';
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
import { slowDown, SPEND } from '../testing/recipe-ports.ts';
import { importLink, readRecipe, refusalOf } from '../testing/recipes.ts';
import { TEST_ADMIN_EMAIL } from '../testing/test-server.ts';

// "if the ai finds a mistake, the site, if no mistake is found, the members"

async function usesLeft(member: TestMember) {
  const response = await member.api('GET', '/ai-allowance');
  return aiAllowanceSchema.parse(await response.json()).uses_left;
}

test('a reading that finds the mistake counts for the site and not for the reporter', async (t) => {
  const { server, ada, recipe } = await startWithImport(t, { site_uses_per_day: 1 });
  const bob = addMember(server, 'bob@example.test');
  rereadAs(server, withLines(FLOUR, EGGS));
  assert.equal(await usesLeft(ada), 5);

  assert.equal((await report(ada, recipe, MISSED)).outcome, 'confirmed');

  assert.deepEqual(usesIn(server), [{ kind: 'report', tier: 'free', is_site_only: 1 }]);
  // The site's one use of the day is gone, for everybody.
  assert.equal(await usesLeft(bob), 0);
  const refused = send(ada, recipe, WRONG);
  assert.match(await refusalOf(refused, 429), /^Everybody together/);
  server.clock.advance(24 * 60 * 60 * 1000);
  assert.equal(await usesLeft(ada), 5);
});

test('a reading that finds no mistake is one use of the reporter’s, and of the site’s', async (t) => {
  const { server, ada, recipe } = await startWithImport(t, { site_uses_per_day: 1 });
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'not_confirmed');
  assert.deepEqual(usesIn(server), [{ kind: 'report', tier: 'free', is_site_only: 0 }]);
  assert.equal(await usesLeft(addMember(server, 'bob@example.test')), 0);
  server.clock.advance(24 * 60 * 60 * 1000);
  assert.equal(await usesLeft(ada), 4);
});

test('an original with no recipe in it any more bears nothing out', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  server.recipe_ai.read = async () => ({ kind: 'not_a_recipe', spend: SPEND });
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'not_confirmed');
  assert.equal(await usesLeft(ada), 4);
});

test('a reporter with no uses left files nothing, and nothing changes', async (t) => {
  const { server, ada, recipe } = await startWithImport(t, { free_uses_per_month: 1 });
  await report(ada, recipe, MISSED);
  const before = await readRecipe(ada, recipe);
  rereadAs(server, withLines(line('300 g', 'flour')));

  assert.match(await refusalOf(send(ada, recipe, WRONG), 429), /You have used your 1 AI uses/);

  assert.deepEqual(await readRecipe(ada, recipe), before);
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(server.database.all('SELECT id FROM mistake_reports').length, 1);
});

test('reports sent together cannot pass the limit', async (t) => {
  const { server, ada, recipe } = await startWithImport(t, { free_uses_per_month: 1 });
  rereadAs(server, withLines(line('300 g', 'flour'), EGGS));
  slowDown(server.recipe_ai);
  const answers = await Promise.all([send(ada, recipe, MISSED), send(ada, recipe, WRONG)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 429]);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test("an admin's report is no use of the site's day, like all of an admin's", async (t) => {
  const { server } = await startWithImport(t, { site_uses_per_day: 1 });
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const recipe = await importLink(admin);
  rereadAs(server, withLines(FLOUR, EGGS));
  assert.equal((await report(admin, recipe, MISSED)).outcome, 'confirmed');
  assert.equal(await usesLeft(addMember(server, 'bob@example.test')), 5);
});

for (const { name, failure, uses } of [
  { name: 'is not set up', failure: new AiNotSetUpError(), uses: 0 },
  { name: 'did no work', failure: new Error('it answered 500'), uses: 0 },
  { name: 'may have been paid', failure: new AiSentError('it broke off', SPEND), uses: 1 },
]) {
  test(`an AI that ${name} leaves the own copy right, and can be asked again`, async (t) => {
    const { server, ada, recipe } = await startWithImport(t);
    server.recipe_ai.read = async () => {
      throw failure;
    };
    const first = await report(ada, recipe, MISSED);
    assert.equal(first.outcome, 'not_read');
    assert.match(first.message, /^Your own recipe is corrected\. .* could not be read again/);
    assert.deepEqual(first.recipe.current_version.content, withLines(FLOUR, SALT, EGGS));
    assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
    assert.equal(await usesLeft(ada), 5 - uses);

    rereadAs(server, withLines(EGGS));
    const again = await report(ada, recipe, MISSED);
    assert.equal(again.outcome, 'confirmed');
    assert.equal(again.recipe.versions.length, 2);
    assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, EGGS]);
    assert.equal(await usesLeft(ada), 5 - uses);
  });
}
