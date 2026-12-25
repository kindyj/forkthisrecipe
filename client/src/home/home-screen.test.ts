import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { openScreen } from '../testing/index.ts';
import { HomeScreen } from './index.ts';

test('home is an empty recipe box, with the way to settings', async () => {
  const { text, links, requests } = await openScreen(createElement(HomeScreen), {
    token: 'token-1',
  });
  assert.ok(text().includes('Recipe box'));
  assert.ok(text().includes('No recipes yet.'));
  assert.deepEqual(links(), [{ label: 'Settings', href: '/settings' }]);
  assert.deepEqual(requests, []);
});
