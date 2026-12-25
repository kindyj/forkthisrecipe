import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { fileLastBackup } from './file-last-backup.ts';

async function setUp(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'forkthisrecipe-last-backup-'));
  t.after(() => rm(folder, { recursive: true }));
  return join(folder, 'last-backup.txt');
}

test('there is no last backup until one is noted, and then it outlives the server', async (t) => {
  const path = join(await setUp(t), '..', 'new-folder', 'last-backup.txt');
  assert.equal(await fileLastBackup(path).read(), undefined);
  const made_at = new Date('2026-01-02T03:04:05.000Z');
  await fileLastBackup(path).write(made_at);
  assert.deepEqual(await fileLastBackup(path).read(), made_at);
});

test('a note that is not a time counts as none, so that a backup is made', async (t) => {
  const path = await setUp(t);
  await writeFile(path, 'not a time');
  assert.equal(await fileLastBackup(path).read(), undefined);
});

test('a note that cannot be read is an error, not a missing one', async (t) => {
  const path = await setUp(t);
  await assert.rejects(fileLastBackup(join(path, '..')).read());
});
