import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { openScreen, smallBrowser, VIDEO } from '../testing/index.ts';
import { YoutubePlayer } from './youtube-player.tsx';

test('the player is loaded only on a press, from the address that keeps no cookies', async () => {
  const player = createElement(YoutubePlayer, { source: VIDEO });
  const { press, frames, hasButton } = await openScreen(player, { browser: smallBrowser() });
  assert.deepEqual(frames(), []);
  await press('Play the video here');
  assert.deepEqual(frames(), ['https://www.youtube-nocookie.com/embed/abcdefghijk']);
  assert.ok(!hasButton('Play the video here'));
});

test('a web page has no player', async () => {
  const player = createElement(YoutubePlayer, { source: { ...VIDEO, kind: 'web' } });
  const { hasButton } = await openScreen(player, { browser: smallBrowser() });
  assert.ok(!hasButton('Play the video here'));
});
