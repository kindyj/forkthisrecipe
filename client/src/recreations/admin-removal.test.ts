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
import { ListedRemoval } from './admin-removal.tsx';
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

test('the removal takes no second press until what follows it is done', async () => {
  const server = smallServer();
  server.box.recreations.push(BIG_ONE);
  let finish = () => {};
  const followed = new Promise<void>((resolve) => (finish = resolve));
  const { press, isDisabled, catchUp } = await openScreen(
    createElement(ListedRemoval, {
      recreation_id: BIG_ONE.recreation_id,
      spoken_name: 'Big One',
      onRemoved: () => followed,
    }),
    { token: 'token-1', server, storage: memoryStorage() },
  );
  await press('Remove from the site: Big One');
  await press('Remove it from the site: Big One');
  assert.equal(server.writes().length, 1);
  assert.ok(isDisabled('Remove it from the site: Big One'));
  finish();
  await catchUp();
  assert.ok(!isDisabled('Remove it from the site: Big One'));
});
