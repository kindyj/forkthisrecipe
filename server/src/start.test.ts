import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';

import { createMember } from './auth/index.ts';
import { startTrip } from './kroger/trips.ts';
import { migrate } from './migrations.ts';
import { openSqliteDatabase } from './ports/sqlite-database.ts';
import { ADAS_ITEM } from './testing/kroger.ts';

const API_KEY = 're_not_a_key';

test('the server does not start with a mail key and no usable sender', async (t) => {
  const DATA_DIR = await mkdtemp(join(tmpdir(), 'forkthisrecipe-start-'));
  t.after(() => rm(DATA_DIR, { recursive: true }));

  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--import', 'tsx', join(import.meta.dirname, 'index.ts')],
    {
      env: { ...process.env, DATA_DIR, PORT: '0', RESEND_API_KEY: API_KEY, MAIL_FROM: 'nobody' },
      encoding: 'utf8',
      timeout: 60_000,
    },
  );

  assert.equal(status, 1);
  assert.match(stderr, /MAIL_FROM must be an email address/);
  assert.ok(!`${stdout}${stderr}`.includes(API_KEY));
  assert.deepEqual(await readdir(DATA_DIR), []);
});

/**
 * Starts the server, stops it once it listens, and gives the lines it wrote. Where the website has not
 * been built it stops by itself before it listens, after everything these tests look at.
 */
async function linesOfAStart(settings: Record<string, string>) {
  const server = spawn(
    process.execPath,
    ['--import', 'tsx', join(import.meta.dirname, 'index.ts')],
    { env: { ...process.env, PORT: '0', ...settings }, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const has_ended = new Promise((resolve) => server.once('exit', resolve));
  const lines: string[] = [];
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      lines.push(line);
      if (line.includes('is listening')) break;
    }
  } finally {
    server.kill();
    await has_ended;
  }
  return lines;
}

async function dataFolder(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'forkthisrecipe-start-'));
  t.after(() => rm(folder, { recursive: true }));
  return folder;
}

const KROGER_CLIENT_SECRET = 'not-a-kroger-client-secret';

test('the server says once that the Kroger feature is hidden while one setting is missing', async (t) => {
  const DATA_DIR = await dataFolder(t);
  const lines = await linesOfAStart({ DATA_DIR, KROGER_CLIENT_SECRET });
  assert.deepEqual(
    lines.filter((line) => line.includes('Kroger')),
    ['Adding to a Kroger cart is hidden: KROGER_CLIENT_ID is not set.'],
  );
  assert.ok(!lines.join().includes(KROGER_CLIENT_SECRET));
});

test('the server deletes the expired trips to Kroger as it starts', async (t) => {
  const DATA_DIR = await dataFolder(t);
  const path = join(DATA_DIR, 'forkthisrecipe.db');
  const before = openSqliteDatabase(path);
  migrate(before);
  const { id: member_id, household_id } = createMember(before, {
    ...{ email: 'ada@example.test', password_hash: 'unusable', now_ms: 1 },
  });
  startTrip(before, {
    ...{ member_id, household_id, items: [ADAS_ITEM], returns_to: 'website', now_ms: 1 },
    recipe_id: '00000000-0000-4000-8000-000000000001',
  });
  assert.equal(before.all('SELECT * FROM kroger_trips').length, 1);
  before.close();

  await linesOfAStart({ DATA_DIR });

  const after = openSqliteDatabase(path);
  const trips = after.all('SELECT * FROM kroger_trips');
  after.close();
  assert.deepEqual(trips, []);
});
