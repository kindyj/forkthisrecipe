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
import type { Database } from './ports/index.ts';
import { openSqliteDatabases } from './ports/sqlite-database.ts';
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
 * Starts the server, stops it once it listens, and gives what it wrote. Where the website has not
 * been built it stops by itself before it listens, after everything these tests look at.
 */
async function outputOfAStart(settings: Record<string, string>) {
  const server = spawn(
    process.execPath,
    ['--import', 'tsx', join(import.meta.dirname, 'index.ts')],
    { env: { ...process.env, PORT: '0', ...settings }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const has_ended = new Promise((resolve) => server.once('close', resolve));
  const lines: string[] = [];
  let error_text = '';
  server.stderr.setEncoding('utf8').on('data', (text: string) => (error_text += text));
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      lines.push(line);
      if (line.includes('is listening')) break;
    }
  } finally {
    server.kill();
    await has_ended;
  }
  return { lines, error_text };
}

async function dataFolder(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'forkthisrecipe-start-'));
  t.after(() => rm(folder, { recursive: true }));
  return folder;
}

const KROGER_CLIENT_SECRET = 'not-a-kroger-client-secret';

test('the server says once that the Kroger feature is hidden while one setting is missing', async (t) => {
  const DATA_DIR = await dataFolder(t);
  const { lines } = await outputOfAStart({ DATA_DIR, KROGER_CLIENT_SECRET });
  assert.deepEqual(
    lines.filter((line) => line.includes('Kroger')),
    ['Adding to a Kroger cart is hidden: KROGER_CLIENT_ID is not set.'],
  );
  assert.ok(!lines.join().includes(KROGER_CLIENT_SECRET));
});

/** Has the server write its errors where it writes the rest, which shows their order. */
const IN_ONE_STREAM = {
  NODE_OPTIONS: '--import=data:text/javascript,console.error=console.log',
};

/** A data folder whose database holds one trip to Kroger, which expired long ago. */
async function folderWithExpiredTrip(t: TestContext) {
  const DATA_DIR = await dataFolder(t);
  const path = join(DATA_DIR, 'forkthisrecipe.db');
  const { database, async_database } = openSqliteDatabases(path);
  migrate(database);
  const { id: member_id, household_id } = createMember(database, {
    ...{ email: 'ada@example.test', password_hash: 'unusable', now_ms: 1 },
  });
  await async_database.transaction((transaction) =>
    startTrip(transaction, {
      ...{ member_id, household_id, items: [ADAS_ITEM], returns_to: 'website', now_ms: 1 },
      recipe_id: '00000000-0000-4000-8000-000000000001',
    }),
  );
  database.close();

  /** Opens the database for one step, since an open file cannot be deleted on Windows. */
  const use = <Outcome>(step: (opened: Database) => Outcome): Outcome => {
    const { database: opened } = openSqliteDatabases(path);
    try {
      return step(opened);
    } finally {
      opened.close();
    }
  };
  const countTrips = () => use((opened) => opened.all('SELECT * FROM kroger_trips').length);
  assert.equal(countTrips(), 1);
  return { DATA_DIR, use, countTrips };
}

test('the server deletes the expired trips to Kroger as it starts', async (t) => {
  const { DATA_DIR, countTrips } = await folderWithExpiredTrip(t);
  await outputOfAStart({ DATA_DIR });
  assert.equal(countTrips(), 0);
});

test('the server starts also when the expired trips cannot be deleted, and logs why', async (t) => {
  const { DATA_DIR, use, countTrips } = await folderWithExpiredTrip(t);
  use((database) =>
    database.exec(`CREATE TRIGGER keep_trips BEFORE DELETE ON kroger_trips
      BEGIN SELECT RAISE(ABORT, 'this trip stays'); END`),
  );
  const { lines, error_text } = await outputOfAStart({ DATA_DIR });
  assert.match(error_text, /this trip stays/);
  // Said after the trips were looked at, on the way to listening.
  assert.ok(
    lines.some((line) => line.startsWith('No AI provider is configured.')),
    lines.join(),
  );
  assert.equal(countTrips(), 1);
});

test('the server goes on with its start only once the expired trips have been looked at', async (t) => {
  const { DATA_DIR, use } = await folderWithExpiredTrip(t);
  use((database) => database.exec('DROP TABLE kroger_trips'));
  const { lines } = await outputOfAStart({ DATA_DIR, ...IN_ONE_STREAM });
  const failed_at = lines.findIndex((line) => line.includes('no such table: kroger_trips'));
  const went_on_at = lines.findIndex((line) => line.startsWith('No AI provider is configured.'));
  assert.ok(failed_at >= 0 && failed_at < went_on_at, lines.join());
});
