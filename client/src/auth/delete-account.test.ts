import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { holdAnswers, openScreen, refusal, smallServer } from '../testing/index.ts';
import { DeleteAccount } from './delete-account.tsx';

test('“Keep my account” takes no press while the request is out, and a refusal is shown', async () => {
  const server = smallServer();
  const held = holdAnswers(server, 'DELETE');
  const opening = { token: 'token-1', server };
  const { text, press, isDisabled, catchUp, session } = await openScreen(
    createElement(DeleteAccount),
    opening,
  );
  await press('Delete my account');
  assert.ok(!isDisabled('Keep my account'));
  await press('Delete it for good');
  assert.ok(isDisabled('Keep my account'));

  server.failure = () => refusal(500, 'Something broke.');
  held.letGo();
  await catchUp();
  assert.ok(text().includes('Something broke.'));
  assert.ok(!isDisabled('Keep my account'));
  assert.equal(session.getStatus(), 'signed_in');
});
