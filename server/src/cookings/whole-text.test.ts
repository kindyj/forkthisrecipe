import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cookingSchema } from '@forkthisrecipe/shared';

import { cookingsOf, start } from '../testing/cooking-server.ts';
import { cook, readRecipe } from '../testing/recipes.ts';

const CHANGE_NOTE = 'Half\u0000 the "salt"\u0007, sauté\u001b';
const NEXT_TIME_NOTE = 'More\u0000 crème\nfraîche\u0001';

/** The bytes the database holds, as SQLite writes them in hexadecimal. */
const hexOf = (text: string) => Buffer.from(text).toString('hex').toUpperCase();

test('notes with control characters are read whole, and an edit of another field keeps them', async (t) => {
  const { server, ada, recipe } = await start(t);
  const notes = { change_note: CHANGE_NOTE, next_time_note: NEXT_TIME_NOTE };

  const { cooking } = await cook(ada, recipe, notes);

  assert.deepEqual([cooking.change_note, cooking.next_time_note], [CHANGE_NOTE, NEXT_TIME_NOTE]);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'rewrite', about: CHANGE_NOTE }]);
  const [listed] = (await cookingsOf(ada, recipe)).cookings;
  assert.deepEqual([listed?.change_note, listed?.next_time_note], [CHANGE_NOTE, NEXT_TIME_NOTE]);
  const { open_next_time_notes } = await readRecipe(ada, recipe);
  assert.equal(open_next_time_notes[0]?.next_time_note, NEXT_TIME_NOTE);

  const edited = await ada.api('PATCH', `/cookings/${cooking.id}`, { verdict: 'fine' });
  const done = await ada.api('PUT', `/cookings/${cooking.id}/next-time-state`, { state: 'done' });

  for (const response of [edited, done]) {
    const reply = cookingSchema.parse(await response.json());
    assert.deepEqual([reply.change_note, reply.next_time_note], [CHANGE_NOTE, NEXT_TIME_NOTE]);
  }
  const stored = server.database.get(
    'SELECT hex(change_note) AS change_hex, hex(next_time_note) AS next_hex FROM cookings',
  );
  assert.deepEqual(
    [stored?.change_hex, stored?.next_hex],
    [hexOf(CHANGE_NOTE), hexOf(NEXT_TIME_NOTE)],
  );
});

test('a cooking without notes still answers null for both', async (t) => {
  const { ada, recipe } = await start(t);

  await cook(ada, recipe);

  const [listed] = (await cookingsOf(ada, recipe)).cookings;
  assert.deepEqual([listed?.change_note, listed?.next_time_note], [null, null]);
});
