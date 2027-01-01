import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { LANDING_WORDS } from '@forkthisrecipe/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import RootLayout from './app/_layout.tsx';
import { createSignOuts } from './auth/index.ts';
import { NO_NEW_BUILD } from './install/index.ts';
import { PALETTES } from './theme/index.ts';
import {
  DESKTOP_WIDTH,
  memoryStorage,
  noContent,
  openScreen,
  pageTitle,
  router_background,
  smallBrowser,
  themeColor,
} from './testing/index.ts';

const layout = createElement(RootLayout);

test('a signed-out visitor has home, and is sent to sign in from a screen that needs a member', async () => {
  const { text } = await openScreen(layout, { browser: smallBrowser(), is_app_start: true });
  assert.equal(
    text(),
    'index blocked, go to  sign-in sign-in sign-up forgot-password check-your-email r/[source_id] recreations/[recreation_id]',
  );
});

// Home is signing in there, so a second screen for it would lie on top of the first.
test('on the iPhone, a signed-out visitor is sent home from a screen that needs a member', async () => {
  const { text } = await openScreen(layout, { is_app_start: true });
  assert.ok(text().startsWith('index blocked, go to  index sign-in '), text());
});

test('only these screens open without signing in', async () => {
  const folder = new URL('app/', import.meta.url);
  const screens = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx') && name !== '_layout.tsx')
    .map((name) => name.replaceAll('\\', '/').replace(/\.tsx$/, ''));
  const namesShown = async (opening: { token?: string }) => {
    const { text } = await openScreen(layout, { ...opening, is_app_start: true });
    const words = text().split(/\s+/);
    return screens.filter((name) => words.includes(name));
  };
  const to_visitors = await namesShown({});
  const to_members = await namesShown({ token: 'token-1' });
  // The router opens a screen that the layout does not name to everybody.
  const is_open = (name: string) => to_visitors.includes(name) || !to_members.includes(name);
  assert.deepEqual(screens.filter(is_open).sort(), [
    'accept-invitation',
    'check-your-email',
    'confirm-email',
    'forgot-password',
    'google-sign-in',
    'index',
    'kroger-return',
    'privacy',
    'r/[source_id]',
    'recreations/[recreation_id]',
    'reset-password',
    'sign-in',
    'sign-up',
    'terms',
  ]);
});

test('a signed-in member opens the app at home, not at the screens for signing in', async () => {
  const { text } = await openScreen(layout, { token: 'token-1', is_app_start: true });
  const recipe = 'recipes/[recipe_id]';
  const recipe_screens = ['index', 'cook', 'cookings', 'edit', 'report-mistake', 'versions/index'];
  assert.deepEqual(text().split(' blocked, go to  index '), [
    [
      'index add-recipe',
      ...[...recipe_screens, 'versions/[version_id]', 'versions/[version_id]/kroger'].map(
        (name) => `${recipe}/${name}`,
      ),
      'hidden-sources recreations/index settings',
    ].join(' '),
    'r/[source_id] recreations/[recreation_id]',
  ]);
});

test('the layout looks for a new build of the website, and offers it above the screens', async () => {
  let watches = 0;
  const watch = () => void (watches += 1);
  const new_build = { ...NO_NEW_BUILD, watch, isReady: () => true };
  const { text } = await openScreen(layout, { new_build, is_app_start: true });
  assert.equal(watches, 1);
  assert.match(text(), /^A new version is ready\. Update index blocked, go to/);
});

test('the layout puts the bar above the screens', async () => {
  const { text } = await openScreen(layout, {
    ...{ token: 'token-1', is_app_start: true, window_width: DESKTOP_WIDTH },
  });
  assert.match(text(), /^Fork This Recipe Recipe box Add a recipe Settings +index add-recipe/);
});

test('nothing is shown until the device knows whether it is signed in', () => {
  assert.equal(renderToStaticMarkup(layout), '');
});

test('a kept sign-out is sent when the app opens, and when it returns to the front', async () => {
  const storage = memoryStorage();
  const signOut = () => Promise.reject(new Error('never called'));
  const { add } = createSignOuts({ storage, signOut });
  await add('token-0');
  const { requests, changeAppState } = await openScreen(layout, {
    storage,
    is_app_start: true,
    replies: [new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), noContent()],
  });
  assert.equal(requests.length, 1);

  await changeAppState('background');
  assert.equal(requests.length, 1);
  await changeAppState('active');
  assert.equal(requests.length, 2);
  await changeAppState('active');
  await changeAppState('active');
  assert.deepEqual(
    requests.map(({ url, token }) => [url, token]),
    Array(3).fill(['https://example.test/api/sign-out', 'Bearer token-0']),
  );
});

test('the page is named for what the site is only while a visitor is at home', async () => {
  const { session, catchUp } = await openScreen(layout, { is_app_start: true });
  assert.equal(pageTitle(), LANDING_WORDS.title);
  await session.start('token-1');
  await catchUp();
  assert.equal(pageTitle(), 'Fork This Recipe');
  await openScreen(layout, { is_app_start: true });
  assert.equal(pageTitle(), LANDING_WORDS.title);
  await openScreen(layout, { is_app_start: true, pathname: '/sign-in' });
  assert.equal(pageTitle(), 'Fork This Recipe');
});

test('the page around the app is dark until the member chooses light', async () => {
  const pageStyle = () => ({ ...document.documentElement.style });
  await openScreen(layout, { is_app_start: true });
  assert.equal(pageStyle().backgroundColor, PALETTES.dark.ground);
  assert.equal(pageStyle().colorScheme, 'dark');
  assert.equal(themeColor(), PALETTES.dark.ground);
  assert.equal(router_background.color, PALETTES.dark.ground);

  const storage = memoryStorage(new Map([['theme', 'light']]));
  const { services } = await openScreen(layout, { storage, is_app_start: true });
  assert.equal(services.theme_name.get(), 'light');
  assert.equal(pageStyle().backgroundColor, PALETTES.light.ground);
  assert.equal(themeColor(), PALETTES.light.ground);
  assert.equal(router_background.color, PALETTES.light.ground);
});

test('the page a browser shows before the app runs, and the launch screen, are dark', () => {
  const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const page = read('public/index.html');
  assert.ok(page.includes(`background-color: ${PALETTES.dark.ground}`));
  assert.ok(page.includes(`<meta name="theme-color" content="${PALETTES.dark.ground}" />`));

  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.background_color, PALETTES.dark.ground);
  assert.equal(manifest.theme_color, PALETTES.dark.ground);

  const { expo } = JSON.parse(read('app.json'));
  assert.equal(expo.userInterfaceStyle, 'dark');
  const [, splash] = expo.plugins.find(([name]: [string]) => name === 'expo-splash-screen');
  assert.equal(splash.backgroundColor, PALETTES.dark.ground);
});
