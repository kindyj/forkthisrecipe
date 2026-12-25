import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { offline, openScreen, smallServer } from '../testing/index.ts';
import { HouseholdSection } from './index.ts';

const BOB = {
  id: '55555555-5555-4555-8555-555555555555',
  email: 'bob@example.test',
  joined_at_ms: 2,
};

async function openSection(server = smallServer(), is_brought_by_guard = false) {
  const opening = { token: 'token-1', server, is_brought_by_guard };
  return { server, ...(await openScreen(createElement(HouseholdSection), opening)) };
}

for (const is_brought_by_guard of [false, true]) {
  const how = is_brought_by_guard ? 'that a sign-in brings back' : 'that is opened';
  test(`a member who joins shows within half a minute on a screen ${how}`, async () => {
    const { text, passTime, server } = await openSection(smallServer(), is_brought_by_guard);
    assert.ok(text().includes('ada@example.test (you)'));
    assert.ok(!text().includes(BOB.email));
    server.household.members.push(BOB);
    await passTime(30_000);
    assert.ok(text().includes(BOB.email));
  });
}

test('a refresh that fails leaves the last answer in place, and says so until one works', async () => {
  const { text, passTime, server } = await openSection();
  server.failure = offline;
  await passTime(30_000);
  assert.ok(text().includes('ada@example.test (you)'));
  assert.ok(text().includes('cannot be reached'));
  server.failure = undefined;
  await passTime(30_000);
  assert.ok(!text().includes('cannot be reached'));
});

test('a screen behind another reads nothing, and reads again when it is returned to', async () => {
  const { setFocused, passTime, server } = await openSection();
  await setFocused(false);
  const read_count = server.requests.length;
  await passTime(30_000);
  assert.equal(server.requests.length, read_count);
  await setFocused(true);
  assert.ok(server.requests.length > read_count);
});

test('a server that cannot be reached is said, and asked again on a press', async () => {
  const server = smallServer();
  server.failure = offline;
  const { text, press } = await openSection(server);
  assert.ok(text().includes('cannot be reached'));
  server.failure = undefined;
  await press('Try again');
  assert.ok(text().includes('ada@example.test (you)'));
  assert.ok(!text().includes('cannot be reached'));
});
