import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { SettingsScreen } from '../settings/index.ts';
import {
  holdAnswers,
  memoryStorage,
  OPENED_AT_MS,
  openScreen,
  refusal,
  smallServer,
  VIDEO,
} from '../testing/index.ts';
import { HiddenSourcesScreen } from './index.ts';

const DAY_MS = 24 * 60 * 60_000;
const idOf = (number: number) => `dddddddd-0000-4000-8000-${String(number).padStart(12, '0')}`;
const hiddenSource = (number: number, title: string) => ({
  ...{ ...VIDEO, source_id: idOf(number), url: `https://blog.example.test/${number}`, title },
  is_hidden: true,
});
const RESTORE_WAFFLES = 'Restore this page: Waffles';
const CONFIRM_WAFFLES = 'Make it public again: Waffles';

/** A server with two hidden sources, soup and then waffles, and one that is public. */
function serverFor(tier: 'admin' | 'free') {
  const server = smallServer();
  const soup = { ...hiddenSource(1, 'Soup'), creator_name: null };
  const waffles = { ...hiddenSource(2, 'Waffles'), creator_name: 'Cook Example' };
  const open_one = { ...hiddenSource(3, 'Omelette'), is_hidden: false };
  server.box.sources = [soup, waffles, open_one];
  const asked = (reason: string, requested_at_ms: number) => ({ reason, requested_at_ms });
  server.removal_requests
    .set(idOf(1), {
      removal_requests: [asked('Not yours.', OPENED_AT_MS - DAY_MS)],
      removal_request_count: 1,
    })
    .set(idOf(2), {
      removal_requests: [
        asked('Mine, again.', OPENED_AT_MS),
        asked('Mine.', OPENED_AT_MS - DAY_MS),
      ],
      removal_request_count: 7,
    });
  if (tier === 'admin') {
    Object.assign(server.box.allowance, { tier, uses_allowed: null, uses_left: null });
  }
  return server;
}

async function openList(server: ReturnType<typeof smallServer>) {
  const opening = { token: 'token-1', server, storage: memoryStorage() };
  return openScreen(createElement(HiddenSourcesScreen), opening);
}

const listReads = ({ requests }: ReturnType<typeof smallServer>) =>
  requests.filter(({ url }) => new URL(url).pathname === '/api/admin/hidden-sources');

test('an admin sees each hidden source with its requests, in the order the server gives', async () => {
  const { text } = await openList(serverFor('admin'));
  assert.match(
    text(),
    /Waffles.*by Cook Example.*blog\.example\.test\/2.*January 2, 2026: Mine, again\..*January 1, 2026: Mine\..*newest 2 of 7 requests.*Soup.*by whoever made the original.*January 1, 2026: Not yours\./,
  );
  assert.ok(!text().includes('of 1 requests') && !text().includes('Omelette'));
});

test('a source hidden without a request says so', async () => {
  const server = serverFor('admin');
  server.removal_requests.clear();
  const { text } = await openList(server);
  assert.ok(text().includes('No removal request is kept for it.'));
});

test('a member who is not an admin sees no list, and none is asked for', async () => {
  const server = serverFor('free');
  const { text } = await openList(server);
  assert.ok(text().includes('Only an admin can see this list.'));
  assert.ok(!text().includes('Waffles'));
  assert.deepEqual(listReads(server), []);
});

test('an admin restores one from its row, once they have said so twice', async () => {
  const server = serverFor('admin');
  const { text, press, hasButton } = await openList(server);
  await press(RESTORE_WAFFLES);
  assert.ok(text().includes('Everybody can open its page again'));
  assert.deepEqual(server.writes(), []);
  await press('Keep it hidden');
  await press(RESTORE_WAFFLES);
  await press(CONFIRM_WAFFLES);

  const [sent, ...others] = server.writes();
  assert.deepEqual(others, []);
  const path = `/api/admin/hidden-sources/${idOf(2)}/restore`;
  assert.deepEqual([sent?.method, new URL(sent?.url ?? '').pathname], ['POST', path]);
  assert.ok(!text().includes('Waffles') && text().includes('Soup'));
  assert.ok(hasButton('Restore this page: Soup'));
});

test('a restore that is refused says so, and the row stays', async () => {
  const server = serverFor('admin');
  const { text, press, isDisabled } = await openList(server);
  await press(RESTORE_WAFFLES);
  server.failure = () => refusal(500, 'Something broke.');
  await press(CONFIRM_WAFFLES);
  assert.ok(text().includes('Something broke.') && text().includes('by Cook Example'));
  assert.ok(!isDisabled(CONFIRM_WAFFLES));
});

test('a restored row goes at once when the list cannot be read again', async () => {
  const server = serverFor('admin');
  const { send } = server;
  let is_list_failing = false;
  server.send = async (url, init) =>
    is_list_failing && init?.method === 'GET' && String(url).includes('/admin/')
      ? refusal(500, 'Something broke.')
      : send(url, init);
  const { text, press, hasButton } = await openList(server);
  await press(RESTORE_WAFFLES);
  is_list_failing = true;
  await press(CONFIRM_WAFFLES);
  assert.equal(server.writes().length, 1);
  assert.ok(text().includes('Something broke.') && text().includes('Soup'));
  assert.ok(!text().includes('Waffles') && !hasButton(CONFIRM_WAFFLES));

  // Somebody asks for its removal again.
  const waffles = server.box.sources.find(({ source_id }) => source_id === idOf(2));
  Object.assign(waffles ?? assert.fail(), { is_hidden: true });
  Object.assign(server.removal_requests.get(idOf(2)) ?? assert.fail(), {
    removal_request_count: 8,
  });
  is_list_failing = false;
  await press('Try again');
  assert.ok(text().includes('Waffles') && hasButton(RESTORE_WAFFLES));
});

test('one restore is sent, however often it is pressed', async () => {
  const server = serverFor('admin');
  const held = holdAnswers(server, 'POST');
  const { press, isDisabled, catchUp } = await openList(server);
  await press(RESTORE_WAFFLES);
  await press(CONFIRM_WAFFLES);
  assert.ok(isDisabled(CONFIRM_WAFFLES));
  await press(CONFIRM_WAFFLES);
  held.letGo();
  await catchUp();
  assert.equal(server.writes().length, 1);
});

test('the list comes a page at a time', async () => {
  const server = serverFor('admin');
  server.box.sources = Array.from({ length: 51 }, (_, number) =>
    hiddenSource(number, `Dish ${number}.`),
  );
  const { text, press, hasButton } = await openList(server);
  assert.ok(text().includes('Dish 50.') && text().includes('Dish 1.'));
  assert.ok(!text().includes('Dish 0.'));
  await press('Show more');
  assert.ok(text().includes('Dish 50.') && text().includes('Dish 0.'));
  assert.ok(!hasButton('Show more'));
});

test('a site with nothing hidden says so', async () => {
  const server = serverFor('admin');
  server.box.sources = [];
  const { text } = await openList(server);
  assert.ok(text().includes('No page is hidden.'));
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
  assert.ok(text().includes('Something broke.') && !text().includes('No page is hidden.'));
  is_list_failing = false;
  await press('Try again');
  assert.ok(text().includes('Waffles') && !text().includes('Something broke.'));
});

test('settings lead an admin to the list, and nobody else', async () => {
  for (const [tier, is_led] of [
    ['admin', true],
    ['free', false],
  ] as const) {
    const opening = { token: 'token-1', server: serverFor(tier) };
    const { links } = await openScreen(createElement(SettingsScreen), opening);
    assert.equal(
      links().some(({ href }) => href === '/hidden-sources'),
      is_led,
      tier,
    );
  }
});
