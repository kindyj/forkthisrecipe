import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { MEMBER_ID, openScreen, refusal, smallServer } from '../testing/index.ts';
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
const LEAVE = 'Leave this household';
const REMOVE_BOB = `Remove ${BOB.email}`;

/** Opens the section for Ada, who is in a household with these others. */
async function openSection({ before = [] as (typeof BOB)[], after = [BOB, CAL] } = {}) {
  const server = smallServer();
  server.household.members = [...before, ...server.household.members, ...after];
  const opening = { token: 'token-1', server };
  return { server, ...(await openScreen(createElement(HouseholdSection), opening)) };
}

const sent = (server: ReturnType<typeof smallServer>) =>
  server.writes().map(({ method, url, token }) => [method, new URL(url).pathname, token]);

test('the only member of a household is offered neither leaving nor removing', async () => {
  const { text, hasButton } = await openSection({ after: [] });
  assert.ok(text().includes('ada@example.test (you)'));
  assert.ok(!hasButton(LEAVE));
  assert.ok(!hasButton('Remove'));
});

test('the longest-standing member is offered removing each of the others, not themselves', async () => {
  const { hasButton } = await openSection();
  assert.ok(hasButton(REMOVE_BOB));
  assert.ok(hasButton(`Remove ${CAL.email}`));
  assert.ok(!hasButton('Remove ada@example.test'));
});

test('a member who is not the longest-standing is offered leaving, and no removing', async () => {
  const { hasButton } = await openSection({ before: [BOB], after: [CAL] });
  assert.ok(hasButton(LEAVE));
  assert.ok(!hasButton('Remove'));
  assert.ok(!hasButton(REMOVE_BOB));
  assert.ok(!hasButton(`Remove ${CAL.email}`));
});

test('leaving says what it does, and sends nothing until it is confirmed', async () => {
  const { text, press, hasButton, server } = await openSection();
  await press(LEAVE);
  assert.ok(text().includes('will no longer see or change anything saved here'));
  assert.ok(text().includes('including those you added'));
  assert.ok(text().includes('empty recipe box'));
  assert.ok(text().includes('invite you again'));
  assert.ok(text().includes('Invitations you sent from here stop working'));
  assert.deepEqual(server.writes(), []);

  await press('Stay');
  assert.ok(!hasButton('Yes, leave'));
  assert.ok(hasButton(LEAVE));
  assert.deepEqual(server.writes(), []);
});

test('a member who leaves stays signed in, and is shown the new household', async () => {
  const { text, type, press, hasButton, passTime, server, session } = await openSection();
  await type('Email address', 'dee@example.test');
  await press('Send the invitation');
  assert.ok(text().includes('Sent to dee@example.test'));

  await press(LEAVE);
  await press('Yes, leave');

  assert.deepEqual(sent(server)[1], ['POST', '/api/household/leave', 'Bearer token-1']);
  assert.ok(text().includes('ada@example.test (you)'));
  assert.ok(!text().includes(BOB.email) && !text().includes(CAL.email));
  // The invitation went with the household that was left.
  assert.ok(!text().includes('Sent to dee@example.test'));
  assert.ok(!hasButton(LEAVE) && !hasButton('Yes, leave'));
  assert.equal(session.getStatus(), 'signed_in');
  await passTime(30_000);
  assert.equal(server.requests.at(-1)?.token, 'Bearer token-1');
  assert.ok(!text().includes(BOB.email));
});

test('a refusal to leave is shown, and the household stays listed', async () => {
  const { text, press, server } = await openSection({ after: [BOB] });
  await press(LEAVE);
  server.household.members.pop();
  await press('Yes, leave');
  assert.ok(text().includes('Nobody else is in your household, so there is none to leave.'));
  assert.ok(text().includes(BOB.email));
});

test('removing says what it does, and sends nothing until it is confirmed', async () => {
  const { text, press, hasButton, server } = await openSection();
  await press(REMOVE_BOB);
  assert.ok(text().includes(`${BOB.email} will no longer see or change anything saved here`));
  assert.ok(text().includes('What they added stays'));
  assert.ok(text().includes('empty recipe box'));
  assert.ok(text().includes('Invitations they sent from here stop working'));
  assert.deepEqual(server.writes(), []);

  await press('Keep them');
  assert.ok(!hasButton('Remove them'));
  assert.deepEqual(server.writes(), []);
});

test('a confirmed removal takes that member off the list, and no other', async () => {
  const { text, press, hasButton, server } = await openSection();
  await press(REMOVE_BOB);
  await press('Remove them');

  assert.deepEqual(sent(server), [
    ['DELETE', `/api/household/members/${BOB.id}`, 'Bearer token-1'],
  ]);
  assert.ok(!text().includes(BOB.email));
  assert.ok(text().includes(CAL.email));
  assert.ok(!hasButton('Remove them'));
});

const REFUSALS = [
  {
    when: 'somebody else has become the longest-standing',
    change: (members: (typeof BOB)[]) => members.unshift(CAL),
    words: 'Only the longest-standing member can remove others.',
  },
  {
    when: 'they have already gone',
    change: (members: (typeof BOB)[]) => members.splice(1, 1),
    words: 'That person is not in your household.',
  },
];

for (const { when, change, words } of REFUSALS) {
  test(`a removal refused because ${when} is said so`, async () => {
    const { text, press, server } = await openSection({ after: [BOB] });
    await press(REMOVE_BOB);
    change(server.household.members);
    await press('Remove them');
    assert.ok(text().includes(words));
    assert.ok(text().includes(BOB.email));
  });
}

test('a removal that gets an error keeps the member listed, to be tried again', async () => {
  const { text, press, server } = await openSection({ after: [BOB] });
  await press(REMOVE_BOB);
  server.failure = () => refusal(500, 'Something broke.');
  await press('Remove them');
  assert.ok(text().includes('Something broke.'));
  assert.ok(text().includes(BOB.email));
  server.failure = undefined;
  await press('Remove them');
  assert.ok(!text().includes(BOB.email));
  assert.equal(server.household.members[0]?.id, MEMBER_ID);
});

/** Another device removes Bob, or Bob leaves, and the screen reads the household again. */
async function loseBob({ server, text, passTime }: Awaited<ReturnType<typeof openSection>>) {
  server.household.members = server.household.members.filter(({ id }) => id !== BOB.id);
  await passTime(30_000);
  assert.ok(!text().includes(BOB.email));
}

test('a confirmation closes when its member goes, and does not pass to the next one', async () => {
  const section = await openSection();
  await section.press(REMOVE_BOB);
  await loseBob(section);
  assert.ok(!section.hasButton('Remove them'));
  assert.deepEqual(section.server.writes(), []);
});

test('a confirmation stays with its member when one listed above them goes', async () => {
  const section = await openSection();
  await section.press(`Remove ${CAL.email}`);
  await loseBob(section);
  await section.press('Remove them');

  assert.deepEqual(sent(section.server), [
    ['DELETE', `/api/household/members/${CAL.id}`, 'Bearer token-1'],
  ]);
  assert.ok(!section.text().includes(CAL.email));
  assert.deepEqual(
    section.server.household.members.map(({ id }) => id),
    [MEMBER_ID],
  );
});
