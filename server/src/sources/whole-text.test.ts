import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sourceSchema } from '@forkthisrecipe/shared';

import { addMember } from '../testing/members.ts';
import { importLink, readRecipe } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

test("a source's title and creator name are read whole, signed in or not", async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const title = 'Crêpes\u0000 flambées\u0007';
  const creator_name = '\u0000Chef\u0000 Zoë\u001b';
  server.video_facts.readFacts = async () => ({ title, creator_name, creator_url: null });

  const imported = await importLink(ada);

  const { source } = await readRecipe(ada, imported);
  assert.deepEqual([source?.title, source?.creator_name], [title, creator_name]);
  const response = await server.api('GET', `/sources/${source?.source_id}`);
  const page = sourceSchema.parse(await response.json());
  assert.deepEqual([page.title, page.creator_name], [title, creator_name]);
});
