import assert from 'node:assert/strict';
import { test } from 'node:test';

import { line, sharedLines, startWithImport, withLines } from '../testing/mistake-reports.ts';
import { correctSource } from './sources.ts';

test('what is kept for a source can always be read back', async (t) => {
  const { server, recipe } = await startWithImport(t);
  const before = await sharedLines(server, recipe);
  const source_id = recipe.source?.source_id ?? '';
  const many = Array.from({ length: 201 }, (_, index) => line('', `herb ${index}`));
  for (const content of [withLines(...many), withLines(), withLines(line('1', ''))]) {
    assert.throws(() => correctSource(server.database, source_id, content));
    assert.deepEqual(await sharedLines(server, recipe), before);
  }
});
