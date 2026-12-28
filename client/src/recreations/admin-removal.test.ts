import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  BIG_ONE,
  holdAnswers,
  memoryStorage,
  openScreen,
  refusal,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { PublicRecreationScreen } from './index.ts';

test('“Keep it” takes no press while the removal is out, and a refusal is shown', async () => {
  const server = smallServer();
  server.box.recreations.push(BIG_ONE);
  Object.assign(server.box.allowance, { tier: 'admin', uses_allowed: null, uses_left: null });
  const held = holdAnswers(server, 'DELETE');
  const { text, press, isDisabled, catchUp } = await openScreen(
    createElement(PublicRecreationScreen),
    {
      ...{ token: 'token-1', server, browser: smallBrowser(), storage: memoryStorage() },
      params: { recreation_id: BIG_ONE.recreation_id },
    },
  );
  await press('Remove this recipe from the site');
  assert.ok(!isDisabled('Keep it'));
  await press('Remove it from the site');
  assert.ok(isDisabled('Keep it'));

  server.failure = () => refusal(500, 'Something broke.');
  held.letGo();
  await catchUp();
  assert.ok(text().includes('Something broke.'));
  assert.ok(text().includes('Households that saved it keep their own copy.'));
  assert.ok(!isDisabled('Keep it'));
});
