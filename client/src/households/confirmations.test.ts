import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { holdAnswers, offline, openScreen, refusal, smallServer } from '../testing/index.ts';
import { HouseholdSection } from './index.ts';

const BOB = {
  id: '55555555-5555-4555-8555-555555555555',
  email: 'bob@example.test',
  joined_at_ms: 2,
};
const CAL = {
  id: '66666666-6666-4666-8666-666666666666',
  email: 'cal@example.test',
  joined_at_ms: 3,
};
const OTHER_HOUSEHOLD_ID = '8a1d2c3b-4e5f-4a6b-9c7d-0e1f2a3b4c5d';
const LEAVE = 'Leave this household';

function sharedServer() {
  const server = smallServer();
  server.household.members.push(BOB, CAL);
  return server;
}

const open = (server = sharedServer()) =>
  openScreen(createElement(HouseholdSection), { token: 'token-1', server });

const QUESTIONS = [
  { ask: LEAVE, confirm: 'Yes, leave', keep: 'Stay', method: 'POST' },
  { ask: `Remove ${BOB.email}`, confirm: 'Remove them', keep: 'Keep them', method: 'DELETE' },
];

for (const { ask, confirm, keep, method } of QUESTIONS) {
  test(`“${keep}” takes no press while the request is out, and a refusal is shown`, async () => {
    const server = sharedServer();
    const held = holdAnswers(server, method);
    const { text, press, isDisabled, catchUp } = await open(server);
    await press(ask);
    assert.ok(!isDisabled(keep));
    await press(confirm);
    assert.ok(isDisabled(keep));

    server.failure = () => refusal(500, 'Something broke.');
    held.letGo();
    await catchUp();
    assert.ok(text().includes('Something broke.'));
    assert.ok(!isDisabled(keep));

    // A question asked again does not start with the last refusal.
    await press(keep);
    await press(ask);
    assert.ok(!text().includes('Something broke.'));
  });
}

test('the question about leaving closes when the household shown is another one', async () => {
  const server = sharedServer();
  const { press, passTime, hasButton } = await open(server);
  await press(LEAVE);
  server.household.id = OTHER_HOUSEHOLD_ID;
  await passTime(30_000);
  assert.ok(!hasButton('Yes, leave'));
  assert.ok(hasButton(LEAVE));
  assert.deepEqual(server.writes(), []);
});

test('each button that confirms a removal says aloud whom it removes', async () => {
  const server = sharedServer();
  const { text, press, hasButton } = await open(server);
  await press(`Remove ${BOB.email}`);
  await press(`Remove ${CAL.email}`);
  assert.ok(hasButton(`Remove them, ${BOB.email}`));
  assert.ok(text().includes('Remove them'));
  await press(`Remove them, ${CAL.email}`);
  assert.deepEqual(
    server.writes().map(({ url }) => new URL(url).pathname),
    [`/api/household/members/${CAL.id}`],
  );
});

test('the new household is shown from the reply to leaving, though no read works after it', async () => {
  const server = sharedServer();
  const { send } = server;
  server.send = async (url, init) => {
    const reply = await send(url, init);
    if (init?.method === 'POST') server.failure = offline;
    return reply;
  };
  const { text, press, hasButton } = await open(server);
  await press(LEAVE);
  await press('Yes, leave');
  assert.ok(text().includes('ada@example.test (you)'));
  assert.ok(!text().includes(BOB.email) && !text().includes(CAL.email));
  assert.ok(!hasButton(LEAVE) && !hasButton('Yes, leave'));
});

test('a read begun before leaving does not bring the old members back', async () => {
  const server = sharedServer();
  const { send } = server;
  let answerRead = () => {};
  let is_holding = false;
  server.send = async (url, init) => {
    // The answer is made now, with the old members, and arrives later.
    const reply = await send(url, init);
    if (is_holding && (init?.method ?? 'GET') === 'GET') {
      await new Promise<void>((resolve) => (answerRead = resolve));
    }
    return reply;
  };
  const { text, press, passTime, catchUp } = await open(server);
  is_holding = true;
  await passTime(30_000);
  await press(LEAVE);
  await press('Yes, leave');
  answerRead();
  await catchUp();
  assert.ok(!text().includes(BOB.email));
});
