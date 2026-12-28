import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { openScreen, refusal, smallServer } from '../testing/index.ts';
import { allowanceWords } from './allowance-words.ts';
import { AllowanceSection } from './index.ts';

const NEW_YORK = { utcOffsetMinsAt: () => -300 };
const renews_at_ms = Date.parse('2027-01-01T00:00:00Z');

for (const [allowance, words] of [
  [
    { tier: 'free', uses_allowed: 5, uses_left: 3, renews_at_ms },
    '3 of 5 free imports left this month, renews on December 31, 2026.',
  ],
  [
    { tier: 'beta', uses_allowed: 20, uses_left: 20, renews_at_ms },
    '20 of 20 imports left today, renews at 7:00 PM.',
  ],
  [
    { tier: 'free', uses_allowed: 5, uses_left: 0, renews_at_ms },
    'No imports left right now. More on December 31, 2026 at 7:00 PM.',
  ],
  [
    { tier: 'admin', uses_allowed: null, uses_left: null, renews_at_ms: null },
    'You can import as often as you like.',
  ],
] as const) {
  test(`says "${words}"`, () => {
    assert.equal(allowanceWords(allowance, NEW_YORK), words);
  });
}

async function openSection(tier: 'admin' | 'free') {
  const server = smallServer();
  server.box.allowance.tier = tier;
  server.box.beta_testers = ['bob@example.test', 'cy@example.test'];
  const opening = { token: 'token-1', server };
  return { server, ...(await openScreen(createElement(AllowanceSection), opening)) };
}

test('everything that uses an import is named', async () => {
  const { text } = await openSection('free');
  for (const words of [
    'from a link, from pictures or from text',
    'having one written for a dish',
    'describing a change',
    'checking a version',
  ]) {
    assert.ok(text().includes(words), words);
  }
});

test('only an admin sees the beta testers', async () => {
  const { text, server } = await openSection('free');
  assert.ok(!text().includes('Beta testers'));
  assert.ok(server.requests.every(({ url }) => !url.includes('/admin/')));
});

test('an admin adds a beta tester and removes one', async () => {
  const { text, type, press, server } = await openSection('admin');
  assert.ok(text().includes('bob@example.test'));
  await type('Beta tester’s email address', 'Dee+1@example.test');
  await press('Add beta tester');
  const [adding] = server.writes();
  assert.ok(adding?.url.endsWith('/api/admin/beta-testers'));
  assert.deepEqual(adding?.body, { email: 'dee+1@example.test' });
  assert.ok(text().includes('dee+1@example.test'));
  await press('Remove bob@example.test');
  assert.deepEqual(server.box.beta_testers, ['cy@example.test', 'dee+1@example.test']);
  assert.ok(!text().includes('bob@example.test'));
});

test('a refusal is shown, and the list stays', async () => {
  const { text, press, server } = await openSection('admin');
  server.failure = () => refusal(403, 'Only an admin can do that.');
  await press('Remove bob@example.test');
  assert.ok(text().includes('Only an admin can do that.') && text().includes('bob@example.test'));
});
