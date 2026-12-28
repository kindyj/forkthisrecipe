import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { KROGER_RETURN_PATH, type KrogerTripEnd } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import {
  consoleCallsDuring,
  handed_over,
  offline,
  openScreen,
  refusal,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { KrogerReturnScreen } from './index.ts';

const BROUGHT = { code: 'a-code+from/Kroger', state: 's'.repeat(43) };
const NOTHING_ADDED = 'You are not signed in here, so nothing was added to your Kroger cart.';
const EXPIRED = 'That link from Kroger no longer works';
const OVER = 'This trip to Kroger is over';
const NOTHING = 'Nothing was added to your Kroger cart';
const CART = 'https://www.kroger.com/cart';
const CART_LINK = { label: 'Open my Kroger cart', href: CART };
const RECIPE_BOX_LINK = { label: 'Recipe box', href: '/' };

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

/** A server with a recipe, for which a trip ends like this. */
function serverWhere(end: Partial<KrogerTripEnd>) {
  const server = smallServer();
  const { id: recipe_id } = server.box.seedRecipe();
  const nothing_added = { outcome: 'declined', items_count: null, modality: null } as const;
  server.box.kroger_end = { ...nothing_added, recipe_id, ...end };
  return { server, recipe_link: { label: 'Back to the recipe', href: `/recipes/${recipe_id}` } };
}

/** Keeps the server's answers back until they are let go. */
function holdAnswers(server: ReturnType<typeof smallServer>) {
  const { send } = server;
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  server.send = async (...request) => {
    const reply = await send(...request);
    await held;
    return reply;
  };
  return () => letGo();
}

for (const is_website of [true, false]) {
  const place = is_website ? 'website' : 'iPhone app';
  test(`the ${place} finishes the trip as the member, once, and stays to say so`, async () => {
    const { server } = serverWhere({ outcome: 'added', items_count: 2 });
    const { requests, visited, headings, passTime } = await comeBack({ server, is_website });
    await passTime(60_000);
    assert.deepEqual(requests, [
      {
        method: 'POST',
        url: 'https://example.test/api/kroger/trips/finish',
        token: 'Bearer token-1',
        body: BROUGHT,
      },
    ]);
    assert.deepEqual(visited, []);
    assert.deepEqual(headings(), ['2 items were added to your Kroger cart']);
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

test('a trip whose recipe is not known leads back to the recipe box', async () => {
  const { server } = serverWhere({ outcome: 'added', items_count: 2, recipe_id: null });
  const { links } = await comeBack({ server });
  assert.deepEqual(links(), [CART_LINK, RECIPE_BOX_LINK]);
});

test('a visitor who is not signed in is told that nothing was added, and asked to sign in', async () => {
  const { text, links, requests, visited } = await comeBack({ is_signed_in: false });
  assert.ok(text().includes(NOTHING_ADDED), text());
  assert.deepEqual(links(), [{ label: 'Sign in', href: '/sign-in' }]);
  assert.deepEqual([requests, visited], [[], []]);
});

test('coming back to the page after signing in still says that nothing was added', async () => {
  const { headings, text, links, requests, setFocused, session } = await comeBack({
    is_signed_in: false,
  });
  await setFocused(false);
  await session.start('token-1');
  await setFocused(true);
  assert.deepEqual(headings(), ['Nothing was added']);
  assert.ok(text().includes('You were not signed in here when you came back from Kroger'), text());
  assert.deepEqual(links(), [RECIPE_BOX_LINK]);
  assert.deepEqual(requests, []);
});

test('a member whose session has ended is told the same after signing in again', async () => {
  const server = smallServer();
  server.box.kroger_end = refusal(401, 'Sign in first.');
  const { headings, links, session, catchUp } = await comeBack({ server });
  await session.start('token-2');
  await catchUp();
  assert.deepEqual(headings(), ['Nothing was added']);
  assert.deepEqual(links(), [RECIPE_BOX_LINK]);
});

test('a session that ended after an answer was lost is not told that nothing was added', async () => {
  const server = smallServer();
  server.failure = offline;
  const { text, headings, press } = await comeBack({ server });
  server.failure = undefined;
  server.box.kroger_end = refusal(401, 'Sign in first.');
  await press('Try again');
  assert.deepEqual(headings(), ['Kroger did not say whether it added the items']);
  assert.ok(!text().includes('nothing was added'), text());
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
  ['no state', { code: BROUGHT.code }],
  ['a made-up ending', { kroger_outcome: 'added', kroger_items: '12', outcome: 'added' }],
] as [string, Record<string, string>][]) {
  test(`the page opened with ${name} sends nothing and says no items were added`, async () => {
    const { text, links, requests, visited } = await comeBack({ query });
    assert.ok(text().includes(EXPIRED), text());
    assert.deepEqual(links(), [CART_LINK, RECIPE_BOX_LINK]);
    assert.deepEqual([requests, visited], [[], []]);
  });
}

for (const is_signed_in of [true, false]) {
  const who = is_signed_in ? 'a member' : 'a visitor';
  test(`the page opened again by ${who} sends nothing and does not say what was added`, async () => {
    const { headings, links, requests } = await comeBack({ query: {}, is_signed_in });
    assert.deepEqual(headings(), [OVER]);
    assert.deepEqual(links(), [CART_LINK, RECIPE_BOX_LINK]);
    assert.deepEqual(requests, []);
  });
}

test('a refusal is shown in its own words, with nothing to press', async () => {
  const words = 'This site has added to Kroger carts as often as it can today. Try again tomorrow.';
  const server = smallServer();
  server.box.kroger_end = refusal(429, words);
  const { text, hasButton, links, visited } = await comeBack({ server });
  assert.ok(text().includes(words));
  assert.ok(!hasButton('Try again'));
  assert.deepEqual(links(), [RECIPE_BOX_LINK]);
  assert.deepEqual(visited, []);
});

test('without an answer the same trip can be sent again', async () => {
  const server = smallServer();
  server.failure = offline;
  const { text, headings, press, requests } = await comeBack({ server });
  assert.ok(text().includes('cannot be reached'));
  server.failure = undefined;
  await press('Try again');
  assert.deepEqual(
    requests.map(({ body }) => body),
    [BROUGHT, BROUGHT],
  );
  assert.deepEqual(headings(), [EXPIRED]);
});

for (const [end, title, words, is_cart_offered] of [
  [
    { outcome: 'added', items_count: 1 },
    '1 item was added to your Kroger cart',
    'Check the store and the prices there',
    true,
  ],
  [
    { outcome: 'added', items_count: 8, modality: 'DELIVERY' },
    '8 items were added to your Kroger cart for delivery',
    'Check the store and the prices there',
    true,
  ],
  [
    { outcome: 'added', items_count: 1, modality: 'PICKUP' },
    '1 item was added to your Kroger cart for pickup',
    'Check the store and the prices there',
    true,
  ],
  [{ outcome: 'declined' }, NOTHING, 'You did not agree at Kroger.', false],
  [{ outcome: 'sign_in_failed' }, NOTHING, 'Signing in at Kroger did not work.', false],
  [{ outcome: 'not_added' }, NOTHING, 'Kroger refused the items.', false],
  [{ outcome: 'expired' }, EXPIRED, 'Look in your Kroger cart before you try again.', true],
  [
    { outcome: 'unsure' },
    'Kroger did not say whether it added the items',
    'Look in your Kroger cart before you try again.',
    true,
  ],
] as [Partial<KrogerTripEnd>, string, string, boolean][]) {
  test(`the page says how the trip ended: ${end.outcome}, ${title}`, async () => {
    const { server, recipe_link } = serverWhere(end);
    const { headings, liveWords, text, links } = await comeBack({ server });
    assert.deepEqual(headings(), [title]);
    assert.ok(liveWords().includes(title), 'a screen reader is told');
    assert.ok(text().includes(words), text());
    assert.deepEqual(links(), is_cart_offered ? [CART_LINK, recipe_link] : [recipe_link]);
  });
}

for (const [ending, answer] of [
  ['how the trip ended', undefined],
  ['a refusal', refusal(429, 'Try again tomorrow.')],
  ['a session that has ended', refusal(401, 'Sign in first.')],
] as const) {
  test(`the title that was there while waiting changes to say ${ending}`, async () => {
    const { server } = serverWhere({ outcome: 'added', items_count: 2 });
    if (answer) server.box.kroger_end = answer;
    const letGo = holdAnswers(server);
    const { headingElements, catchUp } = await comeBack({ server });
    const [title] = headingElements();
    assert.equal(title?.textContent, 'Adding to your Kroger cart');
    assert.equal(title.attributes.get('aria-live'), 'polite');
    letGo();
    await catchUp();
    assert.equal(headingElements().length, 1);
    assert.ok(headingElements()[0] === title, 'the same element');
    assert.notEqual(title.textContent, 'Adding to your Kroger cart');
  });
}

test('going back to the recipe leaves no page behind that says it', async () => {
  const { attributesOf } = await comeBack({ server: serverWhere({}).server });
  assert.equal(attributesOf('Back to the recipe').get('data-dismiss-to'), 'true');
});

test('the ending is not said again to a member who comes back to the page', async () => {
  const { server } = serverWhere({ outcome: 'added', items_count: 2 });
  const { headings, requests, setFocused, session } = await comeBack({ server });
  await setFocused(false);
  await setFocused(true);
  assert.deepEqual(headings(), [OVER]);
  assert.equal(requests.length, 1);
  await session.end();
  await setFocused(true);
  assert.deepEqual(headings(), [OVER]);
});

test('an ending that comes while the member is on another page is said when they are back', async () => {
  const { server } = serverWhere({ outcome: 'added', items_count: 2 });
  const letGo = holdAnswers(server);
  const { headings, setFocused, catchUp } = await comeBack({ server });
  assert.deepEqual(headings(), ['Adding to your Kroger cart']);
  await setFocused(false);
  letGo();
  await catchUp();
  await setFocused(true);
  assert.deepEqual(headings(), ['2 items were added to your Kroger cart']);
});

test('the website opens the cart in a new tab, which is told nothing of this one', async () => {
  const { server } = serverWhere({ outcome: 'added', items_count: 2 });
  const { attributesOf } = await comeBack({ server });
  const link = attributesOf('Open my Kroger cart');
  assert.equal(link.get('target'), '_blank');
  assert.equal(link.get('rel'), 'noopener noreferrer');
  assert.equal(link.get('aria-label'), 'Open my Kroger cart on Kroger’s site, in a new tab');
});

test('the iPhone app opens the cart as the phone opens a link, and only when it is pressed', async () => {
  handed_over.opened.length = 0;
  const { server } = serverWhere({ outcome: 'added', items_count: 2 });
  const { press } = await comeBack({ server, is_website: false });
  assert.deepEqual(handed_over.opened, []);
  await press('Open my Kroger cart on Kroger’s site');
  assert.deepEqual(handed_over.opened, [CART]);
});

test('the address Kroger brings its answer to shows the page that finishes the trip', () => {
  const route_file = new URL(`../app${KROGER_RETURN_PATH}.tsx`, import.meta.url);
  assert.equal(
    readFileSync(route_file, 'utf8').trim(),
    "export { KrogerReturnScreen as default } from '@/kroger';",
  );
});
