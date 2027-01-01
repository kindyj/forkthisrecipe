import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { recreationListSchema } from '@forkthisrecipe/shared';

import { PAGE_SIZE } from '../pages.ts';
import type { Database } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { refusalOf } from '../testing/recipes.ts';
import { recreate } from '../testing/recreations.ts';
import { startTestServer, TEST_ADMIN_EMAIL, type TestServer } from '../testing/test-server.ts';
import { listRecreations } from './recreations.ts';

const PATH = '/admin/recreations';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  return { server, admin: addMember(server, TEST_ADMIN_EMAIL) };
}

/** Puts a recreation on the site as it would stand there had it been written at that time. */
function keep({ database }: TestServer, created_at_ms: number, id: string = randomUUID()) {
  database.run(
    `INSERT INTO recreations (id, maker_name, dish_name, content, created_at_ms)
     VALUES (?, 'Example Burger', 'Big One', '{}', ?)`,
    ...[id, created_at_ms],
  );
  return id;
}

async function pageAt(admin: TestMember, cursor?: string | null) {
  const query = cursor ? `?cursor=${cursor}` : '';
  const response = await admin.api('GET', `${PATH}${query}`);
  assert.equal(response.status, 200);
  const { recreations, next_cursor } = recreationListSchema.parse(await response.json());
  return { ids: recreations.map(({ recreation_id }) => recreation_id), next_cursor };
}

test('an admin is given each recreation’s dish, maker and date, and nothing of who asked', async (t) => {
  const { server, admin } = await start(t);
  const ada = addMember(server, 'ada@example.test');
  const made_at_ms = server.clock.now().getTime();
  const omelette = await recreate(ada, 'Omelette');
  const big_one = keep(server, made_at_ms + 1000);

  const response = await admin.api('GET', PATH);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    recreations: [
      {
        ...{ recreation_id: big_one, dish_name: 'Big One', maker_name: 'Example Burger' },
        created_at_ms: made_at_ms + 1000,
      },
      {
        ...{ recreation_id: omelette, dish_name: 'Omelette', maker_name: null },
        created_at_ms: made_at_ms,
      },
    ],
    next_cursor: null,
  });
});

test('a member who is not an admin is refused, whatever the cursor', async (t) => {
  const { server } = await start(t);
  const ada = addMember(server, 'ada@example.test');
  keep(server, 1);
  for (const query of ['', '?cursor=x']) {
    const refusal = await refusalOf(ada.api('GET', `${PATH}${query}`), 403);
    assert.equal(refusal, 'Only an admin can do that.');
  }
});

test('a signed-out request is refused, whatever the cursor', async (t) => {
  const { server } = await start(t);
  keep(server, 1);
  for (const query of ['', '?cursor=x']) {
    assert.equal((await server.api('GET', `${PATH}${query}`)).status, 401);
  }
});

test('the newest comes first, whatever order they were kept in', async (t) => {
  const { server, admin } = await start(t);
  const [second, first, third] = [keep(server, 2000), keep(server, 3000), keep(server, 1000)];
  assert.deepEqual((await pageAt(admin)).ids, [first, second, third]);
});

test('a site with no recreations has an empty list', async (t) => {
  const { admin } = await start(t);
  assert.deepEqual(await pageAt(admin), { ids: [], next_cursor: null });
});

test('a full page has no page after it until there is one recreation more', async (t) => {
  const { server, admin } = await start(t);
  const kept = Array.from({ length: PAGE_SIZE }, (_, number) => keep(server, 1000 + number));
  const newest_first = kept.toReversed();
  assert.deepEqual(await pageAt(admin), { ids: newest_first, next_cursor: null });

  const oldest = keep(server, 1);
  const first = await pageAt(admin);
  assert.deepEqual(first.ids, newest_first);
  assert.deepEqual(await pageAt(admin, first.next_cursor), { ids: [oldest], next_cursor: null });
});

test('a page reads one recreation more than it shows, however many there are', async (t) => {
  const { server } = await start(t);
  for (let number = 0; number < PAGE_SIZE + 3; number += 1) keep(server, 1000 + number);
  const rows_read: number[] = [];
  const counting: Database = {
    ...server.database,
    all(...query) {
      const rows = server.database.all(...query);
      rows_read.push(rows.length);
      return rows;
    },
  };
  assert.equal(listRecreations(counting, undefined).recreations.length, PAGE_SIZE);
  assert.deepEqual(rows_read, [PAGE_SIZE + 1]);
});

test('pages lose and repeat none that were kept in the same moment', async (t) => {
  const { server, admin } = await start(t);
  const kept = Array.from({ length: PAGE_SIZE + 3 }, () => keep(server, 1000));
  const first = await pageAt(admin);
  const second = await pageAt(admin, first.next_cursor);
  assert.deepEqual([first.ids.length, second.ids.length], [PAGE_SIZE, 3]);
  assert.deepEqual([...first.ids, ...second.ids].sort(), kept.toSorted());
});

test('the next page stays the same when the last one shown is removed and a new one is kept', async (t) => {
  const { server, admin } = await start(t);
  const kept = Array.from({ length: PAGE_SIZE + 2 }, (_, number) => keep(server, 1000 + number));
  const first = await pageAt(admin);
  const last_shown = first.ids.at(-1) ?? assert.fail();
  assert.equal((await admin.api('DELETE', `${PATH}/${last_shown}`)).status, 204);
  keep(server, 9000);
  const second = await pageAt(admin, first.next_cursor);
  assert.deepEqual(second.ids, [kept[1], kept[0]]);
});

test('a removed recreation leaves the list', async (t) => {
  const { server, admin } = await start(t);
  const [removed, left] = [keep(server, 2000), keep(server, 1000)];
  assert.equal((await admin.api('DELETE', `${PATH}/${removed}`)).status, 204);
  assert.deepEqual((await pageAt(admin)).ids, [left]);
});

test('a cursor that the list did not give is refused', async (t) => {
  const { admin } = await start(t);
  for (const cursor of ['x', '', '1&cursor=2']) {
    assert.match(await refusalOf(admin.api('GET', `${PATH}?cursor=${cursor}`), 400), /^cursor: /);
  }
});
