import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { LANDING_WORDS } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { DESKTOP_WIDTH, openScreen, PHONE_WIDTH, smallServer } from '../testing/index.ts';
// Metro gives the iPhone app this file in place of `home-screen.tsx`, which Node does not do.
import { HomeScreen as IPhoneHomeScreen } from './home-screen.native.tsx';
import { HomeScreen } from './index.ts';

const home = createElement(HomeScreen);
const iphone_home = createElement(IPhoneHomeScreen);
const { pitch, steps, kroger_heading, kroger, cost_heading, cost } = LANDING_WORDS;

for (const [device, window_width] of [
  ['a phone', PHONE_WIDTH],
  ['a desk', DESKTOP_WIDTH],
] as const) {
  test(`a visitor on ${device} reads what the site is, in order, and asks the server nothing`, async () => {
    const { text, links, pictures, requests } = await openScreen(home, { window_width });
    const in_order = [
      ...[pitch, ...steps.map(({ words }) => words)],
      ...[kroger_heading, kroger, cost_heading, cost, 'Sign up'],
    ];
    const places = in_order.map((words) => text().indexOf(words));
    assert.ok(!places.includes(-1), text());
    assert.deepEqual(
      places,
      places.toSorted((one, other) => one - other),
    );
    assert.deepEqual(links(), [
      { label: 'Sign up', href: '/sign-up' },
      { label: 'Sign in', href: '/sign-in' },
      { label: 'Privacy policy', href: '/privacy' },
      { label: 'Terms of use', href: '/terms' },
    ]);
    assert.deepEqual(
      pictures(),
      steps.map(({ picture_words, picture_path }) => ({
        words: picture_words,
        src: `https://example.test${picture_path}`,
      })),
    );
    assert.deepEqual(requests, []);
  });
}

test('the three steps stand beside each other on a wide window only', async () => {
  const { hasRow, resize } = await openScreen(home, { window_width: DESKTOP_WIDTH });
  const starts = steps.map((_step, index) => `Step ${index + 1}`);
  assert.ok(hasRow(...starts));
  await resize(PHONE_WIDTH);
  assert.ok(!hasRow(...starts));
});

test('the page names every kind of link that can be brought in, and whose Kroger cart it is', () => {
  const [bring_in] = steps;
  for (const words of [bring_in.words, LANDING_WORDS.description]) {
    assert.match(words, /from YouTube, Facebook, Instagram, a web page or your own text\./);
  }
  assert.equal(
    kroger,
    'Add a recipe’s ingredients to your own Kroger cart, for pickup or delivery.',
  );
});

test('a member opens their recipe box at home', async () => {
  const server = smallServer();
  server.box.seedRecipe();
  const { text } = await openScreen(home, { token: 'token-1', server });
  assert.ok(text().includes('Recipe box'));
  assert.ok(text().includes('Pancakes'));
  assert.ok(!text().includes(pitch));
});

test('home changes with the session: the box is gone once the member signs out', async () => {
  const server = smallServer();
  server.box.seedRecipe();
  const { text, session, catchUp } = await openScreen(home, { token: 'token-1', server });
  await session.end();
  await catchUp();
  assert.ok(text().includes(pitch));
  assert.ok(!text().includes('Pancakes'));
  await session.start('token-1');
  await catchUp();
  assert.ok(text().includes('Pancakes'));
});

test('a visitor on the iPhone opens the app at signing in, not at the landing page', async () => {
  const { text, headings } = await openScreen(iphone_home);
  assert.deepEqual(headings(), ['Sign in to Fork This Recipe']);
  assert.ok(!text().includes(pitch), text());
});

test('on the iPhone, a member has the box at home, and signing in again once signed out', async () => {
  const server = smallServer();
  server.box.seedRecipe();
  const { text, headings, session, catchUp } = await openScreen(iphone_home, {
    token: 'token-1',
    server,
  });
  assert.ok(text().includes('Pancakes'));
  await session.end();
  await catchUp();
  assert.deepEqual(headings(), ['Sign in to Fork This Recipe']);
  assert.ok(!text().includes(pitch));
  assert.ok(!text().includes('Pancakes'));
  await session.start('token-1');
  await catchUp();
  assert.ok(text().includes('Pancakes'));
});

test('home is this screen, and every picture is a file of the website', () => {
  const route = readFileSync(new URL('../app/index.tsx', import.meta.url), 'utf8');
  assert.equal(route.trim(), `export { HomeScreen as default } from '@/landing';`);
  for (const { picture_path } of steps) {
    assert.ok(existsSync(new URL(`../../public${picture_path}`, import.meta.url)), picture_path);
  }
});
