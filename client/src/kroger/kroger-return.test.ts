import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { KROGER_RETURN_PATH, type KrogerTripEnd } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { RecipeBoxScreen, RecipeScreen } from '../recipes/index.ts';
import {
  consoleCallsDuring,
  offline,
  openScreen,
  refusal,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { KrogerReturnScreen } from './index.ts';

const BROUGHT = { code: 'a-code+from/Kroger', state: 's'.repeat(43) };
const NOTHING_ADDED = 'You are not signed in here, so nothing was added to your Kroger cart.';
const EXPIRED = 'That link from Kroger has expired or was used already.';
const NOBODYS_RECIPE = '00000000-0000-4000-8000-000000000009';
const NOWHERE: KrogerTripEnd = { outcome: 'expired', items_count: null, recipe_id: null };

interface Return {
  query?: Record<string, string>;
  server?: ReturnType<typeof smallServer>;
  is_website?: boolean;
  is_signed_in?: boolean;
}

/** Opens the page Kroger's answer is brought to, and checks what must hold however it ends. */
async function comeBack({
  query = BROUGHT,
  server = smallServer(),
  is_website = true,
  is_signed_in = true,
}: Return = {}) {
  const browser = smallBrowser(`${KROGER_RETURN_PATH}?${new URLSearchParams(query)}`);
  const addresses_when_sent: string[] = [];
  const { send } = server;
  server.send = ((url, init) => {
    addresses_when_sent.push(browser.address);
    return send(url, init);
  }) as typeof fetch;
  const { outcome: screen, called } = await consoleCallsDuring(() =>
    openScreen(createElement(KrogerReturnScreen), {
      ...{ server, ...(is_signed_in && { token: 'token-1' }) },
      ...(is_website ? { browser } : { params: query }),
    }),
  );
  assert.deepEqual(called, []);
  assert.deepEqual(screen.params(), []);
  if (is_website) {
    const clean_address = `https://example.test${KROGER_RETURN_PATH}`;
    assert.equal(browser.address, clean_address);
    assert.deepEqual(new Set(addresses_when_sent).size, server.requests.length > 0 ? 1 : 0);
    assert.ok(addresses_when_sent.every((address) => address === clean_address));
  }
  for (const value of Object.values(query)) assert.ok(!screen.text().includes(value));
  return { server, ...screen };
}

/** Opens a screen as the page above leaves it, after the trip ended like this. */
const openAfter = (screen: typeof RecipeScreen, end: KrogerTripEnd, server = smallServer()) =>
  openScreen(createElement(screen), {
    ...{ token: 'token-1', server, browser: smallBrowser() },
    ...(end.recipe_id !== null && { params: { recipe_id: end.recipe_id } }),
    prepare: ({ kroger_trip_end }) => kroger_trip_end.keep(end),
  });

for (const is_website of [true, false]) {
  const place = is_website ? 'website' : 'iPhone app';
  test(`the ${place} finishes the trip as the member, once, and goes to the recipe`, async () => {
    const server = smallServer();
    const { id: recipe_id } = server.box.seedRecipe();
    const end: KrogerTripEnd = { outcome: 'added', items_count: 2, recipe_id };
    server.box.kroger_end = end;
    const { requests, visited, services, passTime } = await comeBack({ server, is_website });
    await passTime(60_000);
    assert.deepEqual(requests, [
      {
        method: 'POST',
        url: 'https://example.test/api/kroger/trips/finish',
        token: 'Bearer token-1',
        body: BROUGHT,
      },
    ]);
    assert.deepEqual(visited, [`replace /recipes/${recipe_id}`]);
    assert.deepEqual(services.kroger_trip_end.take(), end);
  });
}

test('sends what Kroger says instead of a code', async () => {
  const query = { state: BROUGHT.state, error: 'access_denied' };
  const { requests } = await comeBack({ query });
  assert.deepEqual(
    requests.map(({ body }) => body),
    [query],
  );
});

test('a trip whose recipe is not known ends at the recipe box', async () => {
  const { visited, services } = await comeBack();
  assert.deepEqual(visited, ['replace /']);
  assert.deepEqual(services.kroger_trip_end.take(), NOWHERE);
});

test('a visitor who is not signed in is told that nothing was added, and asked to sign in', async () => {
  const { text, links, requests, visited } = await comeBack({ is_signed_in: false });
  assert.ok(text().includes(NOTHING_ADDED), text());
  assert.deepEqual(links(), [{ label: 'Sign in', href: '/sign-in' }]);
  assert.deepEqual([requests, visited], [[], []]);
});

test('a member whose session has ended is told the same', async () => {
  const server = smallServer();
  server.box.kroger_end = refusal(401, 'Sign in first.');
  const { text, links, visited } = await comeBack({ server });
  assert.ok(text().includes(NOTHING_ADDED), text());
  assert.deepEqual(links(), [{ label: 'Sign in', href: '/sign-in' }]);
  assert.deepEqual(visited, []);
});

for (const [name, query] of [
  ['nothing', {}],
  ['no state', { code: BROUGHT.code }],
  ['a made-up ending', { kroger_outcome: 'added', kroger_items: '12', outcome: 'added' }],
] as [string, Record<string, string>][]) {
  test(`the page opened with ${name} sends nothing and says no items were added`, async () => {
    const { text, links, requests, visited } = await comeBack({ query });
    assert.ok(text().includes(EXPIRED), text());
    assert.deepEqual(links(), [{ label: 'Recipe box', href: '/' }]);
    assert.deepEqual([requests, visited], [[], []]);
  });
}

test('a refusal is shown in its own words, with nothing to press', async () => {
  const words = 'This site has added to Kroger carts as often as it can today. Try again tomorrow.';
  const server = smallServer();
  server.box.kroger_end = refusal(429, words);
  const { text, hasButton, links, visited } = await comeBack({ server });
  assert.ok(text().includes(words));
  assert.ok(!hasButton('Try again'));
  assert.deepEqual(links(), [{ label: 'Recipe box', href: '/' }]);
  assert.deepEqual(visited, []);
});

test('without an answer the same trip can be sent again', async () => {
  const server = smallServer();
  server.failure = offline;
  const { text, press, requests, visited } = await comeBack({ server });
  assert.ok(text().includes('cannot be reached'));
  server.failure = undefined;
  await press('Try again');
  assert.deepEqual(
    requests.map(({ body }) => body),
    [BROUGHT, BROUGHT],
  );
  assert.deepEqual(visited, ['replace /']);
});

for (const [outcome, items_count, words] of [
  ['added', 1, '1 item was added to your Kroger cart.'],
  ['added', 12, '12 items were added to your Kroger cart.'],
  ['declined', null, 'You did not agree at Kroger, so nothing was added to your cart.'],
  ['sign_in_failed', null, 'Signing in at Kroger did not work, so nothing was added to your cart.'],
  ['not_added', null, 'Kroger refused the items, so nothing was added to your cart.'],
  ['expired', null, EXPIRED],
  ['unsure', null, 'Kroger did not say whether it added the items.'],
] as const) {
  test(`the recipe says how a trip to Kroger ended: ${outcome} ${items_count ?? ''}`, async () => {
    const server = smallServer();
    const { id: recipe_id } = server.box.seedRecipe();
    const end = { outcome, items_count, recipe_id };
    const { text, passTime, services } = await openAfter(RecipeScreen, end, server);
    assert.ok(text().includes(words), text());
    await passTime(30_000);
    assert.ok(text().includes(words));
    // Said once: the next page to open has nothing to say.
    assert.equal(services.kroger_trip_end.take(), undefined);
  });
}

test('the place for the ending is on both pages before there is one', async () => {
  const server = smallServer();
  const { id: recipe_id } = server.box.seedRecipe();
  for (const screen of [RecipeScreen, RecipeBoxScreen]) {
    const { liveWords, services, setFocused } = await openScreen(createElement(screen), {
      ...{ token: 'token-1', server, params: { recipe_id } },
    });
    const empty_count = liveWords().filter((words) => words === '').length;
    assert.ok(empty_count > 0, screen.name);
    await setFocused(false);
    services.kroger_trip_end.keep(NOWHERE);
    await setFocused(true);
    assert.equal(liveWords().filter((words) => words === '').length, empty_count - 1);
    assert.ok(liveWords().some((words) => words.includes(EXPIRED)));
  }
});

test('the recipe box says how a trip ended whose recipe is gone', async () => {
  const { text } = await openAfter(RecipeBoxScreen, {
    ...{ outcome: 'added', items_count: 2, recipe_id: null },
  });
  assert.ok(text().includes('2 items were added to your Kroger cart.'));
});

test('a recipe that cannot be shown leaves the ending for the recipe box to say', async () => {
  const end = { outcome: 'added', items_count: 2, recipe_id: NOBODYS_RECIPE } as const;
  const { services } = await openAfter(RecipeScreen, end);
  assert.deepEqual(services.kroger_trip_end.take(), end);
});

test('a page behind another leaves the ending to the one in front', async () => {
  const { text, services, setFocused } = await openScreen(createElement(RecipeBoxScreen), {
    ...{ token: 'token-1', server: smallServer() },
  });
  await setFocused(false);
  services.kroger_trip_end.keep(NOWHERE);
  assert.ok(!text().includes(EXPIRED));
  await setFocused(true);
  assert.ok(text().includes(EXPIRED));
  await setFocused(false);
  await setFocused(true);
  assert.ok(!text().includes(EXPIRED));
});

for (const screen of [RecipeScreen, RecipeBoxScreen]) {
  test(`${screen.name} does not take an ending from its address`, async () => {
    const server = smallServer();
    const { id: recipe_id } = server.box.seedRecipe();
    const { text } = await openScreen(createElement(screen), {
      ...{ token: 'token-1', server },
      params: { recipe_id, kroger_outcome: 'added', kroger_items: '2' },
    });
    assert.ok(!text().includes('Kroger cart.'), text());
  });
}

test('the address Kroger brings its answer to shows the page that finishes the trip', () => {
  const route_file = new URL(`../app${KROGER_RETURN_PATH}.tsx`, import.meta.url);
  assert.equal(
    readFileSync(route_file, 'utf8').trim(),
    "export { KrogerReturnScreen as default } from '@/kroger';",
  );
});
