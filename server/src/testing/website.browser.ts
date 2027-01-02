import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { LANDING_WORDS } from '@forkthisrecipe/shared';
import express from 'express';

import { openTab } from './browser-tab.ts';
import { ADAS_CLAIMS, signIdToken, standInGoogle } from './google.ts';
import { standInKroger } from './kroger.ts';
import { addMember, mailedToken, type TestMember } from './members.ts';
import { cook, importLink, typeRecipe } from './recipes.ts';
import { needSearches } from './recreations.ts';
import { startTestServer, TEST_ADMIN_EMAIL } from './test-server.ts';

/**
 * The built website in a real browser, under the content policy it is sent with. What the browser
 * refuses fails the test, on whichever screen. Google, Kroger, YouTube and the AI are stand-ins.
 */
const CLIENT = join(import.meta.dirname, '..', '..', '..', 'client');
const PASSWORD = 'a password of the test alone';
const NO_SUCH_TOKEN = 'a-token-of-nobody';

/** HTML such as Google sends with a search: with a style sheet, and a style on an element. */
const SUGGESTIONS = `<style>.chip { color: rgb(1, 2, 3); } .row { white-space: nowrap; }</style>
  <div class="row"><svg width="9" height="9"><path d="M0 0h9v9H0z" fill="#123456"/></svg>
  <a class="chip" style="padding-left: 7px" href="https://www.google.com/search?q=big+one">big one</a></div>`;

const google = standInGoogle();
const kroger = standInKroger();
let origin: string;
let server: Awaited<ReturnType<typeof startTestServer>>;
let tab: Awaited<ReturnType<typeof openTab>>;
/** The screens that were opened, as the files in `client/src/app` name them. */
const opened = new Set<string>();
/** Another member of the household that is signed in, to save recipes for it without the screens. */
let helper: TestMember;

before(async () => {
  // The server is told its own address as it is made, so the port is chosen before.
  const port = await findFreePort();
  origin = `http://127.0.0.1:${port}`;
  const settings = { port, public_url: origin, web_dir: join(CLIENT, 'dist') };
  server = await startTestServer({ google, kroger }, settings);
  tab = await openTab(origin);
});
after(async () => {
  await tab?.stop();
  await server?.stop();
});

/** Waits until the page has asked for an address of another site, which the tab answers itself. */
async function untilAsked(address: string) {
  for (let look = 0; look < 100; look += 1) {
    if (tab.outside.some(({ url }) => url === address)) return;
    await wait(100);
  }
  assert.fail(`${address} was not asked for: ${tab.outside.map(({ url }) => url).join()}`);
}

/** The highest port a browser refuses to open. https://fetch.spec.whatwg.org/#port-blocking */
const LAST_REFUSED_PORT = 10_080;

/** A port that nothing on this machine listens on, and that a browser opens. */
async function findFreePort(): Promise<number> {
  const listening = express().listen(0, '127.0.0.1');
  await new Promise((resolve) => listening.once('listening', resolve));
  const { port } = listening.address() as AddressInfo;
  await new Promise((resolve) => listening.close(resolve));
  return port > LAST_REFUSED_PORT ? port : findFreePort();
}

let has_failed = false;

/** One part of a walk through the website. Each goes on from the one before. */
function step(name: string, walk: () => Promise<void>) {
  test(name, { timeout: 120_000 }, async () => {
    assert.ok(!has_failed, 'An earlier step failed.');
    has_failed = true;
    tab.complaints.length = 0;
    await walk();
    assert.deepEqual(tab.complaints, []);
    has_failed = false;
  });
}

/** Opens a screen by its file's name in `client/src/app`, and waits for words on it. */
async function open(screen: string, words: string, ids: Record<string, string> = {}, rest = '') {
  opened.add(screen);
  const path = screen.replace(/\[(\w+)\]/g, (_whole, name: string) => ids[name] ?? '');
  await tab.open(`/${path.replace(/(^|\/)index$/, '')}${rest}`, words);
}

step('a visitor’s screens', async () => {
  await open('index', LANDING_WORDS.pitch);
  await open('sign-up', 'Create an account');
  await open('sign-in', 'Sign in to Fork This Recipe');
  await open('forgot-password', 'Forgot your password?');
  await open('reset-password', 'Choose a new password', {}, `#token=${NO_SUCH_TOKEN}`);
  await open('accept-invitation', 'Sign in to join', {}, `#token=${NO_SUCH_TOKEN}`);
  await open('privacy', 'Privacy');
  await open('terms', 'Terms');
});

step('signing up, the mailed link, and the recipe box', async () => {
  await open('sign-up', 'Create an account');
  await tab.type('Email address', TEST_ADMIN_EMAIL);
  await tab.type('Password (at least 10 characters)', PASSWORD);
  await tab.press('Create account');
  opened.add('check-your-email');
  await tab.see('Check your email');
  const token = mailedToken(server, TEST_ADMIN_EMAIL);
  await open('confirm-email', 'Confirm your email address', {}, `#token=${token}`);
  await tab.press('Confirm my address');
  await tab.see('Your address is confirmed');
  await open('sign-in', 'Sign in to Fork This Recipe');
  await tab.type('Email address', TEST_ADMIN_EMAIL);
  await tab.type('Password', PASSWORD);
  await tab.press('Sign in');
  await tab.see('Recipe box');
  opened.add('index');
  const { database } = server;
  const row = database.get('SELECT household_id FROM members WHERE email = ?', TEST_ADMIN_EMAIL);
  helper = addMember(server, 'grace@example.test', String(row?.household_id));
});

step('a recipe from a video, with its player and its public page', async () => {
  const { id, source } = await importLink(helper);
  const { source_id = '' } = source ?? {};
  await open('recipes/[recipe_id]/index', 'Where it came from', { recipe_id: id });
  await tab.press('Play the video here');
  const frame = `document.querySelector('iframe[src^="https://www.youtube-nocookie.com/"]')`;
  await tab.waitUntil(frame, 'the player');
  await untilAsked('https://www.youtube-nocookie.com/embed/abcdefghijk');
  const [asked] = tab.outside.filter(({ url }) => url.startsWith('https://www.youtube-nocookie'));
  // YouTube refuses to play for a page that does not say where it is.
  assert.equal(asked?.referrer, `${origin}/`);
  await open('recipes/[recipe_id]/report-mistake', 'What is wrong?', { recipe_id: id });
  await open('r/[source_id]', 'Pancakes', { source_id });
});

step('a typed recipe, its cookings and its versions', async () => {
  const recipe = await typeRecipe(helper);
  await cook(helper, recipe, { next_time_note: 'Less salt.' });
  const ids = { recipe_id: recipe.id, version_id: recipe.current_version.id };
  await open('recipes/[recipe_id]/index', 'Less salt.', ids);
  await open('recipes/[recipe_id]/cook', 'How was it?', ids);
  await open('recipes/[recipe_id]/cookings', 'Cookings', ids);
  await open('recipes/[recipe_id]/edit', 'Title', ids);
  await open('recipes/[recipe_id]/versions/index', 'Versions', ids);
  await open('recipes/[recipe_id]/versions/[version_id]', 'Pancakes', ids);
});

step('pictures of a recipe, shown before they are sent', async () => {
  await open('add-recipe', 'How do you have it?');
  await tab.press('Use pictures');
  await tab.pressAndChoose('Choose pictures', [join(CLIENT, 'dist', 'icon-192.png')]);
  await tab.waitUntil(
    `document.querySelector('[aria-label="Picture 1"] img')?.naturalWidth > 0`,
    'the chosen picture',
  );
});

step('a dish that was searched for, with the search provider’s own HTML and styles', async () => {
  needSearches(server);
  const { invent } = server.recipe_ai;
  server.recipe_ai.invent = async (...asked) => ({
    ...(await invent(...asked)),
    web_search: { suggestions_html: SUGGESTIONS, queries: ['big one'] },
  });
  await open('add-recipe', 'How do you have it?');
  await tab.press('Name a dish');
  await tab.type('Dish', 'Big One');
  await tab.press('Write a recipe');
  await tab.see('Searched with Google');
  const chip = `document.querySelector('iframe').contentDocument.querySelector('.chip')`;
  await tab.waitUntil(chip, 'the suggestions in their frame');
  assert.deepEqual(
    await tab.evaluate(`(() => {
      const chip = ${chip};
      const { color, paddingLeft } = chip.ownerDocument.defaultView.getComputedStyle(chip);
      const { margin } = chip.ownerDocument.defaultView.getComputedStyle(chip.ownerDocument.body);
      return { color, paddingLeft, margin, href: chip.href, target: chip.target, rel: chip.rel };
    })()`),
    {
      ...{ color: 'rgb(1, 2, 3)', paddingLeft: '7px', margin: '0px' },
      href: 'https://www.google.com/search?q=big+one',
      ...{ target: '_blank', rel: 'noopener noreferrer' },
    },
  );
  const recreation_id = String(server.database.get('SELECT id FROM recreations')?.id);
  await open('recreations/[recreation_id]', 'Homemade Big One', { recreation_id });
});

step('an admin’s lists, and the settings', async () => {
  await open('recreations/index', 'Big One');
  await open('hidden-sources', 'Hidden pages');
  await open('settings', 'Settings');
});

step('the trip to Kroger, and its product pictures', async () => {
  const { id, current_version } = await typeRecipe(helper);
  const ids = { recipe_id: id, version_id: current_version.id };
  await open('recipes/[recipe_id]/versions/[version_id]/kroger', 'Add 2 items', ids);
  const picture = 'https://www.kroger.com/product/images/small/front/0001111000001';
  await untilAsked(picture);
  assert.equal(tab.outside.find(({ url }) => url === picture)?.referrer, undefined);
  await tab.press('Add 2 items to my Kroger cart');
  await tab.waitUntil(`location.host === 'api.kroger.com'`, 'the page of Kroger');
  const query = new URLSearchParams({ code: 'a-code', state: kroger.states.at(-1) ?? '' });
  opened.add('kroger-return');
  await tab.open(`/api/kroger/callback?${query}`, 'Open my Kroger cart', '/kroger-return');
  assert.equal(kroger.added.length, 1);
});

step('the trip to Google', async () => {
  await open('settings', 'Sign out');
  await tab.press('Sign out');
  await tab.see('Sign in to Fork This Recipe');
  await tab.waitUntil(
    `[...document.querySelectorAll('img')].some(({ src, naturalWidth }) => src.endsWith('/google-g.png') && naturalWidth > 0)`,
    'Google’s picture on the button',
  );
  await tab.press('Sign in with Google');
  await tab.waitUntil(`location.host === 'accounts.google.com'`, 'the page of Google');
  const { searchParams } = new URL(await tab.evaluate<string>('location.href'));
  const nonce = searchParams.get('nonce');
  google.id_token = signIdToken({ ...ADAS_CLAIMS, email: 'ada@example.com', nonce });
  const query = new URLSearchParams({ code: 'a-code', state: searchParams.get('state') ?? '' });
  opened.add('google-sign-in');
  await tab.open(`/google-sign-in?${query}`, 'Recipe box', '/');
  assert.equal(google.grants.length, 1);
});

step('the service worker keeps the app shell, and the page it keeps has the policy', async () => {
  await tab.waitUntil('navigator.serviceWorker.controller', 'a worker that answers the page');
  const kept = await tab.evaluate<{ files: number; policy: string | null }>(`(async () => {
    const [name] = await caches.keys();
    const cache = await caches.open(name);
    const page = await cache.match('/');
    return { files: (await cache.keys()).length, policy: page.headers.get('content-security-policy') };
  })()`);
  assert.ok(kept.files > 10, `${kept.files} files are kept`);
  const { headers } = await server.request('/');
  assert.equal(kept.policy, headers.get('content-security-policy'));
});

step('the landing page where scripts are off', async () => {
  await tab.setScripts(false);
  await open('index', LANDING_WORDS.cost);
  const landing = `getComputedStyle(document.querySelector('#landing'))`;
  assert.equal(await tab.evaluate(`${landing}.maxWidth`), '640px');
  // The rule in the page's `<noscript>`.
  assert.equal(await tab.evaluate('getComputedStyle(document.body).overflowY'), 'auto');
  await tab.setScripts(true);
});

test('every screen of the website was opened', () => {
  const screens = readdirSync(join(CLIENT, 'src', 'app'), { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.tsx') && path !== '_layout.tsx')
    .map((path) => path.slice(0, -'.tsx'.length));
  assert.deepEqual([...opened].sort(), screens.sort());
});

test('what the policy refuses is noticed', { timeout: 30_000 }, async () => {
  const picture = 'https://another.example.com/picture.png';
  tab.complaints.length = 0;
  await tab.evaluate(`document.head.append(
    Object.assign(document.createElement('style'), { textContent: 'p { color: red }' }),
  )`);
  await tab.evaluate(`new Promise((resolve) => {
    const picture = new Image();
    picture.onerror = resolve;
    picture.src = ${JSON.stringify(picture)};
  })`);
  await wait(500);
  assert.match(tab.complaints.join('\n'), /refused style-src/);
  assert.match(tab.complaints.join('\n'), /refused img-src https:\/\/another\.example\.com/);
  assert.ok(!tab.outside.some(({ url }) => url === picture));
});
