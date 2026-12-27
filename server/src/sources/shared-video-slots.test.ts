import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { addMember } from '../testing/members.ts';
import { report, WRONG } from '../testing/mistake-reports.ts';
import { POST_URL, RECIPE, startWithPost } from '../testing/post-server.ts';
import { importLink } from '../testing/recipes.ts';
import { MAX_VIDEOS_AT_ONCE } from './video-slots.ts';

test('a reading for a report has no place among the videos beyond those of imports', async (t) => {
  const { server, ada } = await startWithPost(t);
  const recipe = await importLink(ada, POST_URL);
  const bob = addMember(server, 'bob@example.test');
  const reads: (() => void)[] = [];
  server.recipe_ai.read = () => new Promise((resolve) => reads.push(() => resolve(RECIPE)));
  const imports = Array.from({ length: MAX_VIDEOS_AT_ONCE }, (_, index) =>
    importLink(bob, `https://www.instagram.com/p/AbC-1234${index}`),
  );
  while (reads.length < MAX_VIDEOS_AT_ONCE) await wait(5);
  server.recipe_ai.read = async () => RECIPE;

  assert.equal((await report(ada, recipe, WRONG)).outcome, 'not_read');

  for (const letGo of reads) letGo();
  await Promise.all(imports);
});
