import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { DESKTOP_WIDTH, openScreen, PHONE_WIDTH } from '../testing/index.ts';
import { WIDE_FROM_PX } from '../ui/index.ts';
import { TopBar } from './index.ts';

const openBar = (opening: Parameters<typeof openScreen>[1]) =>
  openScreen(createElement(TopBar), { window_width: DESKTOP_WIDTH, ...opening });

test('a member on a wide window reaches the box, adding and settings from the bar', async () => {
  const { links, hasRow } = await openBar({ token: 'token-1' });
  assert.deepEqual(links(), [
    { label: 'Fork This Recipe', href: '/' },
    { label: 'Recipe box', href: '/' },
    { label: 'Add a recipe', href: '/add-recipe' },
    { label: 'Settings', href: '/settings' },
  ]);
  assert.ok(hasRow('Fork This Recipe', 'Recipe box', 'Add a recipe', 'Settings'));
});

test('a visitor is offered to sign in or sign up, and no screen that needs a member', async () => {
  const { links } = await openBar({ pathname: '/r/source-1' });
  assert.deepEqual(links(), [
    { label: 'Fork This Recipe', href: '/' },
    { label: 'Sign in', href: '/sign-in' },
    { label: 'Sign up', href: '/sign-up' },
  ]);
});

test('the bar marks the screen that is open, and none on a screen it does not name', async () => {
  const at = async (pathname: string) =>
    (await openBar({ token: 'token-1', pathname })).currentLinks();
  assert.deepEqual(await at('/settings'), ['Settings']);
  assert.deepEqual(await at('/'), ['Recipe box']);
  assert.deepEqual(await at('/recipes/1'), []);
});

test('the bar is there from 900 pixels, and not on a phone', async () => {
  assert.equal(WIDE_FROM_PX, 900);
  const { links, resize } = await openBar({ token: 'token-1', window_width: PHONE_WIDTH });
  assert.deepEqual(links(), []);
  await resize(899);
  assert.deepEqual(links(), []);
  await resize(900);
  assert.equal(links().length, 4);
});
