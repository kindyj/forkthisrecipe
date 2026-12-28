import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { openScreen, smallBrowser, smallServer } from '../testing/index.ts';
import { ThemeChoice } from './theme-choice.tsx';

async function openAppearance() {
  const screen = createElement(ThemeChoice);
  return openScreen(screen, { server: smallServer(), browser: smallBrowser() });
}

test('Space chooses the focused choice, and does not scroll the page', async () => {
  const { pressKeyOnButton, services } = await openAppearance();
  assert.equal(await pressKeyOnButton('Light', { key: ' ' }), true);
  assert.equal(services.theme_name.get(), 'light');
});

test('a Space that is held down chooses once, and still does not scroll', async () => {
  const { pressKeyOnButton, services } = await openAppearance();
  assert.equal(await pressKeyOnButton('Light', { key: ' ', repeat: true }), true);
  assert.equal(services.theme_name.get(), 'dark');
});

// react-native-web presses a radio on Enter by itself, so a second press must not come from here.
test('Enter is left to the press that the browser’s Enter already makes', async () => {
  const { pressKeyOnButton, services } = await openAppearance();
  assert.equal(await pressKeyOnButton('Light', { key: 'Enter' }), false);
  assert.equal(services.theme_name.get(), 'dark');
});
