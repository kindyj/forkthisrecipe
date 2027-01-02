import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { videoSlots } from '../sources/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { MISSED, send, startWithImport } from '../testing/mistake-reports.ts';
import { refusalOf } from '../testing/recipes.ts';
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

/** Reports the mistake for two members at the same moment, which two requests cannot be made to do. */
function reportTogether(
  server: TestServer,
  { first, second, recipe_id }: { first: TestMember; second: TestMember; recipe_id: string },
  free_uses_per_month: number,
) {
  const reportMistake = mistakeReporter({
    ...server,
    allowance_limits: { ...TEST_LIMITS, free_uses_per_month },
    log_error: () => {},
    video_slots: videoSlots(),
  });
  const key = { household_id: first.household_id, recipe_id };
  const sending = (member: TestMember) =>
    reportMistake(member, key, { id: randomUUID(), mistake: MISSED });
  return Promise.allSettled([sending(first), sending(second)]);
}

test('a report sent while the first is being kept is one reported before', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);

  const answers = await reportTogether(
    server,
    { first: ada, second: cam, recipe_id: recipe.id },
    5,
  );

  const [first, second] = answers.map((answer) => {
    assert.equal(answer.status, 'fulfilled');
    return answer.value;
  });
  assert.deepEqual([first?.is_new, second?.is_new], [true, false]);
  assert.equal(second?.reply.outcome, first?.reply.outcome);
  assert.match(String(second?.reply.message), /^Your household has reported this before\./);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test('a member with uses is not refused for one who sent it with none', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  server.database.run('INSERT INTO beta_testers VALUES (?, 1)', cam.email);

  const [first, second] = await reportTogether(
    server,
    { first: ada, second: cam, recipe_id: recipe.id },
    0,
  );

  assert.equal(first.status, 'rejected');
  assert.equal(second.status, 'fulfilled');
  assert.equal(second.value.is_new, true);
  assert.equal(server.recipe_ai.asked.length, 1);
});
