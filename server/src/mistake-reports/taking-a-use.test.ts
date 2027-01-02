import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { MISSED, send, startWithImport } from '../testing/mistake-reports.ts';
import { refusalOf } from '../testing/recipes.ts';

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
