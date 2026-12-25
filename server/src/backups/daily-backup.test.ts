import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { fileLastBackup } from '../ports/file-last-backup.ts';
import { fileSnapshots } from '../ports/file-snapshots.ts';
import { movableClock } from '../ports/fixed-clock.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';
import { backUpIfDue, startBackups, type BackupOptions } from './daily-backup.ts';

const HOUR_MS = 3_600_000;

/** A server's folder and database, with a store that keeps the names it was given. */
async function setUp(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'forkthisrecipe-backups-'));
  const database = openSqliteDatabase(join(folder, 'live.db'));
  t.after(async () => {
    database.close();
    await rm(folder, { recursive: true });
  });
  database.exec('CREATE TABLE numbers (n INTEGER) STRICT');

  const clock = movableClock('2026-01-02T22:30:00.000Z');
  const saved: string[] = [];
  const errors: unknown[] = [];
  const lines: string[] = [];
  const options: BackupOptions = {
    clock,
    backup_store: {
      async save(name, snapshot) {
        assert.equal(await snapshot.slice(0, 15).text(), 'SQLite format 3');
        saved.push(name);
      },
    },
    snapshots: fileSnapshots({ database, path: join(folder, 'snapshot.db') }),
    last_backup: fileLastBackup(join(folder, 'last-backup.txt')),
    log_line: (line) => lines.push(line),
    log_error: (error) => errors.push(error),
  };
  return { folder, clock, saved, errors, lines, options };
}

test('the first backup is made at once, named by the UTC time, and leaves no snapshot', async (t) => {
  const { options, saved, errors, lines, folder } = await setUp(t);
  await backUpIfDue(options);
  assert.deepEqual(saved, ['forkthisrecipe-2026-01-02T22-30-00-000Z.db']);
  assert.deepEqual(errors, []);
  assert.deepEqual(lines, [
    'The database was backed up as forkthisrecipe-2026-01-02T22-30-00-000Z.db.',
  ]);
  assert.deepEqual((await readdir(folder)).sort(), ['last-backup.txt', 'live.db']);
});

test('one backup is made in each UTC day, however often it is asked for', async (t) => {
  const { options, saved, clock } = await setUp(t);
  for (let hour = 0; hour < 4; hour += 1) {
    await backUpIfDue(options);
    clock.advance(HOUR_MS);
  }
  assert.deepEqual(saved, [
    'forkthisrecipe-2026-01-02T22-30-00-000Z.db',
    'forkthisrecipe-2026-01-03T00-30-00-000Z.db',
  ]);
});

test('a failed backup is logged, leaves no snapshot and is due again', async (t) => {
  const { options, saved, errors, clock, folder } = await setUp(t);
  const failure = new Error('the store is away');
  const save = () => Promise.reject(failure);

  await backUpIfDue({ ...options, backup_store: { save } });
  assert.deepEqual(errors, [failure]);
  assert.deepEqual(await readdir(folder), ['live.db']);

  clock.advance(HOUR_MS);
  await backUpIfDue(options);
  assert.deepEqual(saved, ['forkthisrecipe-2026-01-02T23-30-00-000Z.db']);
});

test('a database that cannot be read is logged, not thrown', async (t) => {
  const { options, errors } = await setUp(t);
  const take = () => Promise.reject(new Error('the disk is away'));
  await backUpIfDue({ ...options, snapshots: { ...options.snapshots, take } });
  assert.match(String(errors[0]), /the disk is away/);
});

test('a started server checks at once and then every hour', async (t) => {
  const { options, clock } = await setUp(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  let noteCheck = () => {};
  const nextCheck = () =>
    new Promise<void>((resolve) => {
      noteCheck = resolve;
    });
  const last_backup = {
    async read() {
      noteCheck();
      return clock.now();
    },
    write: options.last_backup.write,
  };

  const first_check = nextCheck();
  startBackups({ ...options, last_backup });
  await first_check;
  for (let hour = 0; hour < 2; hour += 1) {
    const check = nextCheck();
    t.mock.timers.tick(HOUR_MS);
    await check;
  }
});
