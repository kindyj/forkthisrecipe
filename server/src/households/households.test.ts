import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { householdSchema } from '@forkthisrecipe/shared';

import { ATTEMPT_LIMITS, TOKEN_LIFETIMES_SECS } from '../auth/index.ts';
import { addMember, mailedToken, type TestMember } from '../testing/members.ts';
import { startTestServer, TEST_PUBLIC_URL } from '../testing/test-server.ts';

async function serverWithAda(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

async function householdOf(member: TestMember) {
  return householdSchema.parse(await (await member.api('GET', '/household')).json());
}

function emailsIn({ members }: { members: { email: string }[] }) {
  return members.map(({ email }) => email);
}

const CONFIRMED = { is_household_deletion_confirmed: true };

test('an invited member joins the household, and the one they leave empty is deleted', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const invited = await ada.api('POST', '/household/invitations', { email: 'Bob@Example.test' });
  assert.equal(invited.status, 204);
  const token = mailedToken(server, 'bob@example.test');
  const [message] = server.mail.sent;
  assert.ok(message?.text.includes(`${TEST_PUBLIC_URL}/accept-invitation#token=${token}`));
  assert.ok(message?.text.includes(ada.email));
  const bob = addMember(server, 'bob@example.test');

  const response = await bob.api('POST', '/invitations/accept', { token, ...CONFIRMED });

  assert.equal(response.status, 200);
  const household = householdSchema.parse(await response.json());
  assert.equal(household.id, ada.household_id);
  assert.deepEqual(emailsIn(household), [ada.email, bob.email]);
  assert.equal(server.database.all('SELECT id FROM households').length, 1);
  const again = await bob.api('POST', '/invitations/accept', { token, ...CONFIRMED });
  assert.equal(again.status, 400);
});

test('accepting asks first when it would delete a household, and not when others stay in it', async (t) => {
  const { server, ada } = await serverWithAda(t);
  await ada.api('POST', '/household/invitations', { email: 'bob@example.test' });
  const token = mailedToken(server, 'bob@example.test');
  const bob = addMember(server, 'bob@example.test');

  assert.equal((await bob.api('POST', '/invitations/accept', { token })).status, 409);
  assert.equal((await householdOf(bob)).id, bob.household_id);

  const cal = addMember(server, 'cal@example.test', bob.household_id);
  assert.equal((await bob.api('POST', '/invitations/accept', { token })).status, 200);
  assert.deepEqual(emailsIn(await householdOf(cal)), [cal.email]);
});

test('joining one household leaves the invitations to and from others alone', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const eve = addMember(server, 'eve@example.test');
  const bob = addMember(server, 'bob@example.test');
  await eve.api('POST', '/household/invitations', { email: bob.email });
  const from_eve = mailedToken(server, bob.email);
  await ada.api('POST', '/household/invitations', { email: bob.email });
  const from_ada = mailedToken(server, bob.email);
  await bob.api('POST', '/invitations/accept', { token: from_ada, ...CONFIRMED });

  const response = await bob.api('POST', '/invitations/accept', { token: from_eve });

  assert.equal(response.status, 200);
  assert.deepEqual(emailsIn(await householdOf(eve)), [eve.email, bob.email]);
});

test('accepting a second invitation to the same household keeps the standing', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const bob = addMember(server, 'bob@example.test');
  await ada.api('POST', '/household/invitations', { email: bob.email });
  const first = mailedToken(server, bob.email);
  await ada.api('POST', '/household/invitations', { email: bob.email });
  const second = mailedToken(server, bob.email);
  await bob.api('POST', '/invitations/accept', { token: first, ...CONFIRMED });
  const before = await householdOf(bob);
  server.clock.advance(1000);

  const response = await bob.api('POST', '/invitations/accept', { token: second });

  assert.equal(response.status, 200);
  assert.deepEqual(await householdOf(bob), before);
  const again = await bob.api('POST', '/invitations/accept', { token: second });
  assert.equal(again.status, 400);
});

test('an invitation is for the address it was sent to, and expires', async (t) => {
  const { server, ada } = await serverWithAda(t);
  await ada.api('POST', '/household/invitations', { email: 'bob@example.test' });
  const token = mailedToken(server, 'bob@example.test');
  const eve = addMember(server, 'eve@example.test');
  const bob = addMember(server, 'bob@example.test');

  const body = { token, ...CONFIRMED };
  assert.equal((await eve.api('POST', '/invitations/accept', body)).status, 403);
  server.clock.advance(TOKEN_LIFETIMES_SECS.invitation * 1000);
  assert.equal((await bob.api('POST', '/invitations/accept', body)).status, 400);
});

test('refuses to invite somebody who is already in the household', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const response = await ada.api('POST', '/household/invitations', { email: ada.email });
  assert.equal(response.status, 409);
  assert.deepEqual(server.mail.sent, []);
});

test('invitations are limited for each visitor address', async (t) => {
  const { ada } = await serverWithAda(t);
  const invite = () => ada.api('POST', '/household/invitations', { email: 'bob@example.test' });
  for (let made = 0; made < ATTEMPT_LIMITS.invitation.max_attempts; made += 1) {
    assert.equal((await invite()).status, 204);
  }
  assert.equal((await invite()).status, 429);
});

test('leaving gives a fresh household and keeps the old one for the others', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);

  const response = await ada.api('POST', '/household/leave');

  assert.equal(response.status, 200);
  const fresh = householdSchema.parse(await response.json());
  assert.notEqual(fresh.id, ada.household_id);
  assert.deepEqual(emailsIn(fresh), [ada.email]);
  assert.deepEqual(emailsIn(await householdOf(bob)), [bob.email]);
});

test('the only member of a household cannot leave it', async (t) => {
  const { ada } = await serverWithAda(t);
  assert.equal((await ada.api('POST', '/household/leave')).status, 409);
  assert.equal((await householdOf(ada)).id, ada.household_id);
});

test('the longest-standing member removes another, who gets a fresh household', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const cal = addMember(server, 'cal@example.test', ada.household_id);

  assert.equal((await bob.api('DELETE', `/household/members/${cal.id}`)).status, 403);
  assert.equal((await ada.api('DELETE', `/household/members/${ada.id}`)).status, 409);
  assert.equal((await ada.api('DELETE', '/household/members/nobody')).status, 404);
  assert.equal((await ada.api('DELETE', `/household/members/${cal.id}`)).status, 204);

  assert.deepEqual(emailsIn(await householdOf(ada)), [ada.email, bob.email]);
  assert.deepEqual(emailsIn(await householdOf(cal)), [cal.email]);
});

test('standing is counted from joining this household, not from signing up', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const bob = addMember(server, 'bob@example.test');
  await bob.api('POST', '/household/invitations', { email: ada.email });
  const token = mailedToken(server, ada.email);
  server.clock.advance(1000);
  await ada.api('POST', '/invitations/accept', { token, ...CONFIRMED });

  assert.equal((await ada.api('DELETE', `/household/members/${bob.id}`)).status, 403);
  assert.equal((await bob.api('DELETE', `/household/members/${ada.id}`)).status, 204);
});

test('a member who goes takes the invitations they sent, and the ones sent to them', async (t) => {
  const { server, ada } = await serverWithAda(t);
  const bob = addMember(server, 'bob@example.test');
  await ada.api('POST', '/household/invitations', { email: bob.email });
  await ada.api('POST', '/household/invitations', { email: bob.email });
  const [first, second] = server.mail.sent.map(({ text }) => /#token=(\S+)/.exec(text)?.[1]);
  await bob.api('POST', '/invitations/accept', { token: first, ...CONFIRMED });
  await bob.api('POST', '/household/invitations', { email: 'cal@example.test' });
  const from_bob = mailedToken(server, 'cal@example.test');

  await ada.api('DELETE', `/household/members/${bob.id}`);

  const cal = addMember(server, 'cal@example.test');
  const sent_by_bob = { token: from_bob, ...CONFIRMED };
  assert.equal((await cal.api('POST', '/invitations/accept', sent_by_bob)).status, 400);
  const sent_to_bob = { token: second, ...CONFIRMED };
  assert.equal((await bob.api('POST', '/invitations/accept', sent_to_bob)).status, 400);
});
