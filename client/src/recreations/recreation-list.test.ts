import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { SettingsScreen } from '../settings/index.ts';
import {
  BIG_ONE,
  holdAnswers,
  memoryStorage,
  OPENED_AT_MS,
  openScreen,
  refusal,
  smallServer,
} from '../testing/index.ts';
import { RecreationListScreen } from './index.ts';

const DAY_MS = 24 * 60 * 60_000;
const OMELETTE = {
  ...BIG_ONE,
  recreation_id: 'cccccccc-0000-4000-8000-000000000002',
  ...{ dish_name: 'Omelette', maker_name: null, created_at_ms: OPENED_AT_MS - DAY_MS },
};
const REMOVE_BIG_ONE = 'Remove from the site: Big One by Example Burger';
const CONFIRM_BIG_ONE = 'Remove it from the site: Big One by Example Burger';

/** A server with an omelette and, a day newer, a Big One. */
function serverFor(tier: 'admin' | 'free') {
  const server = smallServer();
  server.box.recreations.push(OMELETTE, BIG_ONE);
  if (tier === 'admin') {
    Object.assign(server.box.allowance, { tier, uses_allowed: null, uses_left: null });
  }
  return server;
}

async function openList(server: ReturnType<typeof smallServer>) {
  const opening = { token: 'token-1', server, storage: memoryStorage() };
  return openScreen(createElement(RecreationListScreen), opening);
}

const listReads = ({ requests }: ReturnType<typeof smallServer>) =>
  requests.filter(({ url }) => new URL(url).pathname === '/api/admin/recreations');

test('an admin sees each recreation’s dish, maker and date, the newest first', async () => {
  const { text, links } = await openList(serverFor('admin'));
  for (const words of ['Big One', 'by Example Burger', 'Omelette', 'Nobody’s own dish']) {
    assert.ok(text().includes(words), words);
  }
  assert.match(text(), /Big One.*January 2, 2026.*Omelette.*January 1, 2026/);
  const pages = links().filter(({ href }) => href?.startsWith('/recreations/'));
  assert.deepEqual(
    pages.map(({ href }) => href),
    [`/recreations/${BIG_ONE.recreation_id}`, `/recreations/${OMELETTE.recreation_id}`],
  );
});

test('a member who is not an admin sees no list, and none is asked for', async () => {
  const server = serverFor('free');
  const { text } = await openList(server);
  assert.ok(text().includes('Only an admin can see this list.'));
  assert.ok(!text().includes('Big One'));
  assert.deepEqual(listReads(server), []);
});

test('an admin removes one from its row, once they have said so twice', async () => {
  const server = serverFor('admin');
  const { text, press, hasButton } = await openList(server);
  await press(REMOVE_BIG_ONE);
  assert.ok(text().includes('Households that saved it keep their own copy.'));
  assert.deepEqual(server.writes(), []);
  await press('Keep it');
  await press(REMOVE_BIG_ONE);
  await press(CONFIRM_BIG_ONE);

  const [sent, ...others] = server.writes();
  assert.deepEqual(others, []);
  const path = `/api/admin/recreations/${BIG_ONE.recreation_id}`;
  assert.deepEqual([sent?.method, new URL(sent?.url ?? '').pathname], ['DELETE', path]);
  assert.ok(!text().includes('Big One') && text().includes('Omelette'));
  assert.ok(hasButton('Remove from the site: Omelette'));
});

test('a removal that is refused says so, and the row stays', async () => {
  const server = serverFor('admin');
  const { text, press, isDisabled } = await openList(server);
  await press(REMOVE_BIG_ONE);
  server.failure = () => refusal(500, 'Something broke.');
  await press(CONFIRM_BIG_ONE);
  assert.ok(text().includes('Something broke.') && text().includes('by Example Burger'));
  assert.ok(!isDisabled(CONFIRM_BIG_ONE));
});

test('a removed row goes at once when the list cannot be read again', async () => {
  const server = serverFor('admin');
  const { send } = server;
  let is_list_failing = false;
  server.send = async (url, init) =>
    is_list_failing && init?.method === 'GET' && String(url).includes('/admin/')
      ? refusal(500, 'Something broke.')
      : send(url, init);
  const { text, press, hasButton } = await openList(server);
  await press(REMOVE_BIG_ONE);
  is_list_failing = true;
  await press(CONFIRM_BIG_ONE);
  assert.equal(server.writes().length, 1);
  assert.ok(text().includes('Something broke.') && text().includes('Omelette'));
  assert.ok(!text().includes('Big One') && !hasButton(CONFIRM_BIG_ONE));
});

test('one removal is sent, however often it is pressed', async () => {
  const server = serverFor('admin');
  const held = holdAnswers(server, 'DELETE');
  const { press, isDisabled, catchUp } = await openList(server);
  await press(REMOVE_BIG_ONE);
  await press(CONFIRM_BIG_ONE);
  assert.ok(isDisabled(CONFIRM_BIG_ONE));
  await press(CONFIRM_BIG_ONE);
  held.letGo();
  await catchUp();
  assert.equal(server.writes().length, 1);
});

test('the list comes a page at a time', async () => {
  const server = serverFor('admin');
  server.box.recreations = Array.from({ length: 51 }, (_, number) => ({
    ...BIG_ONE,
    recreation_id: `cccccccc-0000-4000-8000-${String(number).padStart(12, '0')}`,
    dish_name: `Dish ${number}.`,
  }));
  const { text, press, hasButton } = await openList(server);
  assert.ok(text().includes('Dish 50.') && text().includes('Dish 1.'));
  assert.ok(!text().includes('Dish 0.'));
  await press('Show more');
  assert.ok(text().includes('Dish 50.') && text().includes('Dish 0.'));
  assert.ok(!hasButton('Show more'));
});

test('a site with no recreations says so', async () => {
  const server = serverFor('admin');
  server.box.recreations = [];
  const { text } = await openList(server);
  assert.ok(text().includes('There are none yet.'));
});

test('a list that could not be read says why, and can be read again', async () => {
  const server = serverFor('admin');
  const { send } = server;
  let is_list_failing = true;
  server.send = async (url, init) =>
    is_list_failing && String(url).includes('/admin/')
      ? refusal(500, 'Something broke.')
      : send(url, init);
  const { text, press } = await openList(server);
  assert.ok(text().includes('Something broke.') && !text().includes('There are none yet.'));
  is_list_failing = false;
  await press('Try again');
  assert.ok(text().includes('Big One') && !text().includes('Something broke.'));
});

test('settings lead an admin to the list, and nobody else', async () => {
  for (const [tier, is_led] of [
    ['admin', true],
    ['free', false],
  ] as const) {
    const opening = { token: 'token-1', server: serverFor(tier) };
    const { links } = await openScreen(createElement(SettingsScreen), opening);
    assert.equal(
      links().some(({ href }) => href === '/recreations'),
      is_led,
      tier,
    );
  }
});
