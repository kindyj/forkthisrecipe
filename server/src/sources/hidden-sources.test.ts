import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { hiddenSourceListSchema, MAX_SHOWN_REMOVAL_REQUESTS } from '@forkthisrecipe/shared';

import { PAGE_SIZE } from '../pages.ts';
import type { Database } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { importLink, PAGE_URL, readRecipe, refusalOf, VIDEO_URL } from '../testing/recipes.ts';
import { startTestServer, TEST_ADMIN_EMAIL, type TestServer } from '../testing/test-server.ts';
import { listHiddenSources } from './hidden-sources.ts';

const PATH = '/admin/hidden-sources';
const restorePath = (source_id: string) => `${PATH}/${source_id}/restore`;

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  return { server, admin, ada: addMember(server, 'ada@example.test') };
}

/** Puts a source on the site, which is hidden if it says when its removal was asked for. */
function keep({ database }: TestServer, requested_at_ms?: number) {
  const id = randomUUID();
  database.run(
    `INSERT INTO sources (id, kind, canonical_url, title, content, is_hidden, created_at_ms)
     VALUES (?, 'web', ?, 'Pancakes', ?, ?, 1)`,
    ...[id, `https://blog.example.com/${id}`, JSON.stringify(PANCAKES)],
    requested_at_ms === undefined ? 0 : 1,
  );
  if (requested_at_ms !== undefined) askAgain({ database }, id, requested_at_ms);
  return id;
}

function askAgain(
  { database }: Pick<TestServer, 'database'>,
  source_id: string,
  requested_at_ms: number,
  reason = 'Mine.',
) {
  database.run(
    `INSERT INTO removal_requests (id, source_id, reason, contact_email, requested_at_ms)
     VALUES (?, ?, ?, 'cook@example.test', ?)`,
    ...[randomUUID(), source_id, reason, requested_at_ms],
  );
}

async function pageAt(admin: TestMember, cursor?: string | null) {
  const response = await admin.api('GET', `${PATH}${cursor ? `?cursor=${cursor}` : ''}`);
  assert.equal(response.status, 200);
  const { hidden_sources, next_cursor } = hiddenSourceListSchema.parse(await response.json());
  return { ids: hidden_sources.map(({ source_id }) => source_id), next_cursor };
}

async function importAndHide(ada: TestMember, url: string) {
  const recipe = await importLink(ada, url);
  const body = { address: url, reason: 'It is mine.', contact_email: 'cook@example.test' };
  assert.equal((await ada.api('POST', '/removal-requests', body)).status, 204);
  return { recipe, source_id: recipe.source?.source_id ?? assert.fail() };
}

test('an admin is given a hidden source and its request, and no address of who asked', async (t) => {
  const { server, admin, ada } = await start(t);
  const { source_id } = await importAndHide(ada, VIDEO_URL);

  const response = await admin.api('GET', PATH);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    hidden_sources: [
      {
        ...{ source_id, kind: 'youtube', url: VIDEO_URL, title: 'Pancakes in five minutes' },
        creator_name: 'Video Cook',
        creator_url: 'https://www.youtube.com/@videocook',
        removal_requests: [
          { reason: 'It is mine.', requested_at_ms: server.clock.now().getTime() },
        ],
        removal_request_count: 1,
      },
    ],
    next_cursor: null,
  });
});

test('a member who is not an admin can neither list nor restore', async (t) => {
  const { server, ada } = await start(t);
  const source_id = keep(server, 1);
  for (const [method, path] of [
    ['GET', PATH],
    ['GET', `${PATH}?cursor=x`],
    ['POST', restorePath(source_id)],
    ['POST', restorePath('unknown')],
  ] as const) {
    assert.equal(await refusalOf(ada.api(method, path), 403), 'Only an admin can do that.');
  }
  await refusalOf(server.api('GET', `/sources/${source_id}`), 404);
});

test('a signed-out request can neither list nor restore', async (t) => {
  const { server } = await start(t);
  const source_id = keep(server, 1);
  assert.equal((await server.api('GET', PATH)).status, 401);
  assert.equal((await server.api('POST', restorePath(source_id))).status, 401);
  await refusalOf(server.api('GET', `/sources/${source_id}`), 404);
});

test('the one asked about last comes first, and one that is not hidden is left out', async (t) => {
  const { server, admin } = await start(t);
  const [second, first, third] = [keep(server, 2000), keep(server, 1000), keep(server, 1500)];
  askAgain(server, first, 3000);
  keep(server);
  assert.deepEqual(await pageAt(admin), { ids: [first, second, third], next_cursor: null });
});

test('one hidden without a request is listed last, on a page of its own if need be', async (t) => {
  const { server, admin } = await start(t);
  const unasked = keep(server);
  server.database.run('UPDATE sources SET is_hidden = 1 WHERE id = ?', unasked);
  for (let number = 0; number < PAGE_SIZE; number += 1) keep(server, 1000 + number);
  const { next_cursor } = await pageAt(admin);
  assert.deepEqual(await pageAt(admin, next_cursor), { ids: [unasked], next_cursor: null });
});

test('of many requests the newest few are shown, and all are counted', async (t) => {
  const { server, admin } = await start(t);
  const other = keep(server, 1);
  const source_id = keep(server, 1000);
  const last = MAX_SHOWN_REMOVAL_REQUESTS + 1;
  for (let number = 1; number <= last; number += 1) {
    askAgain(server, source_id, 1000 + number, `Reason ${number}`);
  }
  const response = await admin.api('GET', PATH);
  const { hidden_sources } = hiddenSourceListSchema.parse(await response.json());
  const [asked_often, asked_once] = hidden_sources;
  assert.deepEqual(
    asked_often?.removal_requests.map(({ reason }) => reason),
    Array.from({ length: MAX_SHOWN_REMOVAL_REQUESTS }, (_, place) => `Reason ${last - place}`),
  );
  assert.equal(asked_often?.removal_request_count, last + 1);
  assert.deepEqual([asked_once?.source_id, asked_once?.removal_request_count], [other, 1]);
});

test('what a stranger wrote is given whole, also after a NUL', async (t) => {
  const { server, admin } = await start(t);
  askAgain(server, keep(server, 1), 2, 'Mine.\0And more.');
  const response = await admin.api('GET', PATH);
  const { hidden_sources } = hiddenSourceListSchema.parse(await response.json());
  assert.equal(hidden_sources[0]?.removal_requests[0]?.reason, 'Mine.\0And more.');
});

test('a site with nothing hidden has an empty list', async (t) => {
  const { server, admin } = await start(t);
  keep(server);
  assert.deepEqual(await pageAt(admin), { ids: [], next_cursor: null });
});

test('a full page has no page after it until one more is hidden', async (t) => {
  const { server, admin } = await start(t);
  const kept = Array.from({ length: PAGE_SIZE }, (_, number) => keep(server, 1000 + number));
  const newest_first = kept.toReversed();
  assert.deepEqual(await pageAt(admin), { ids: newest_first, next_cursor: null });

  const oldest = keep(server, 1);
  const first = await pageAt(admin);
  assert.deepEqual(first.ids, newest_first);
  assert.deepEqual(await pageAt(admin, first.next_cursor), { ids: [oldest], next_cursor: null });
});

test('pages lose and repeat none that were hidden in the same moment', async (t) => {
  const { server, admin } = await start(t);
  const kept = Array.from({ length: PAGE_SIZE + 3 }, () => keep(server, 1000));
  const first = await pageAt(admin);
  const second = await pageAt(admin, first.next_cursor);
  assert.deepEqual([first.ids.length, second.ids.length], [PAGE_SIZE, 3]);
  assert.deepEqual([...first.ids, ...second.ids].sort(), kept.toSorted());
});

test('a page reads one source more than it shows, and a few requests of each', async (t) => {
  const { server } = await start(t);
  for (let number = 0; number < PAGE_SIZE + 3; number += 1) {
    const source_id = keep(server, 1000 + number);
    for (let more = 0; more < MAX_SHOWN_REMOVAL_REQUESTS; more += 1) askAgain(server, source_id, 1);
  }
  const rows_read: number[] = [];
  const counting: Database = {
    ...server.database,
    all(...query) {
      const rows = server.database.all(...query);
      rows_read.push(rows.length);
      return rows;
    },
  };
  assert.equal(listHiddenSources(counting, undefined).hidden_sources.length, PAGE_SIZE);
  assert.deepEqual(rows_read, [PAGE_SIZE + 1, PAGE_SIZE * MAX_SHOWN_REMOVAL_REQUESTS]);
});

test('a cursor that the list did not give is refused', async (t) => {
  const { admin } = await start(t);
  for (const cursor of ['x', '', '1&cursor=2']) {
    assert.match(await refusalOf(admin.api('GET', `${PATH}?cursor=${cursor}`), 400), /^cursor: /);
  }
});

test('a restored source is public and can be imported again, and only that one', async (t) => {
  const { server, admin, ada } = await start(t);
  const { recipe, source_id } = await importAndHide(ada, VIDEO_URL);
  const other = await importAndHide(ada, PAGE_URL);
  const requests = () => server.database.all('SELECT * FROM removal_requests ORDER BY id');
  const requests_before = requests();
  const eve = addMember(server, 'eve@example.test');
  const sendAs = (url: string) => eve.api('POST', '/recipes/import', { id: randomUUID(), url });
  await refusalOf(sendAs(VIDEO_URL), 410);

  assert.equal((await admin.api('POST', restorePath(source_id))).status, 204);

  const page = await server.api('GET', `/sources/${source_id}`);
  assert.equal(page.status, 200);
  assert.deepEqual(((await page.json()) as { content: unknown }).content, PANCAKES);
  assert.equal((await sendAs(VIDEO_URL)).status, 201);
  // Ada's copy is as it was before the page was hidden.
  assert.deepEqual(await readRecipe(ada, recipe), recipe);
  assert.deepEqual((await pageAt(admin)).ids, [other.source_id]);
  await refusalOf(server.api('GET', `/sources/${other.source_id}`), 404);
  await refusalOf(sendAs(PAGE_URL), 410);
  assert.deepEqual(requests(), requests_before);
});

test('restoring again, or what is not hidden or not known, is a 404 and changes nothing', async (t) => {
  const { server, admin } = await start(t);
  const [restored, never_hidden] = [keep(server, 1), keep(server)];
  const hidden = keep(server, 2);
  assert.equal((await admin.api('POST', restorePath(restored))).status, 204);
  const sources = () => server.database.all('SELECT * FROM sources ORDER BY id');
  const before = sources();
  for (const source_id of [restored, never_hidden, randomUUID(), 'nonsense']) {
    const refusal = await refusalOf(admin.api('POST', restorePath(source_id)), 404);
    assert.equal(refusal, 'There is no such hidden page.');
  }
  assert.deepEqual(sources(), before);
  assert.deepEqual((await pageAt(admin)).ids, [hidden]);
});

test('a restored source can be hidden by a new request, and is listed with both', async (t) => {
  const { admin, ada } = await start(t);
  const { source_id } = await importAndHide(ada, VIDEO_URL);
  assert.equal((await admin.api('POST', restorePath(source_id))).status, 204);
  const body = { address: VIDEO_URL, reason: 'Mine, again.' };
  assert.equal((await ada.api('POST', '/removal-requests', body)).status, 204);
  const response = await admin.api('GET', PATH);
  const { hidden_sources } = hiddenSourceListSchema.parse(await response.json());
  assert.deepEqual(
    hidden_sources.map((hidden) => [hidden.source_id, hidden.removal_request_count]),
    [[source_id, 2]],
  );
});
