import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { outcomeOf, startStallingServer } from '../testing/stalling-server.ts';
import { movableClock } from './fixed-clock.ts';
import { krogerHttp } from './kroger-http.ts';
import { KrogerRefusedError } from './kroger.ts';
import type { SendRequest } from './send-request.ts';

const CLIENT = { client_id: 'fork-this-recipe-0123', client_secret: 'not-a-kroger-client-secret' };
const BASIC = `Basic ${Buffer.from(`${CLIENT.client_id}:${CLIENT.client_secret}`).toString('base64')}`;
const GRANT = {
  code: 'a-code-from-kroger',
  code_verifier: 'a-verifier-made-by-the-server',
  redirect_uri: 'https://example.com/api/kroger/callback',
};
const CUSTOMER_TOKEN = 'a-customer-token';
const ITEMS = [{ upc: '0001111000001', quantity: 1 }];
const TOKEN_PATH = '/v1/connect/oauth2/token';

const tokenReply = (access_token = 'an-app-token') =>
  Response.json({ access_token, token_type: 'bearer', expires_in: 1800 });

/** Kroger over HTTP. `answer` stands in for the network, but for the app's own token. */
function connect(answer: SendRequest, answerToken: SendRequest = async () => tokenReply()) {
  const requests: { url: URL; init: RequestInit }[] = [];
  const clock = movableClock('2026-01-02T03:04:05.000Z');
  const sendRequest: SendRequest = (url, init) => {
    requests.push({ url: new URL(url), init });
    const is_for_app = String(init.body).includes('client_credentials');
    return (is_for_app ? answerToken : answer)(url, init);
  };
  const kroger = krogerHttp({ ...CLIENT, clock, sendRequest });
  const to = (path: string) => requests.filter(({ url }) => url.pathname === path);
  return { kroger, clock, requests, to };
}

const soon = () => AbortSignal.timeout(5000);
const headersOf = ({ headers }: RequestInit) => Object.fromEntries(new Headers(headers));

test('the address of the sign-in asks to add to the cart, with the colon of the scope as it is', () => {
  const { kroger } = connect(async () => new Response());
  const { redirect_uri } = GRANT;
  const address = kroger.signInAddress({ state: 's-1', code_challenge: 'c-1', redirect_uri });

  // Kroger refuses a scope whose colon is written %3A.
  assert.ok(address.includes('scope=cart.basic:write&'), address);
  const { origin, pathname, searchParams } = new URL(address);
  assert.equal(`${origin}${pathname}`, 'https://api.kroger.com/v1/connect/oauth2/authorize');
  assert.deepEqual(Object.fromEntries(searchParams), {
    ...{ scope: 'cart.basic:write', response_type: 'code', client_id: CLIENT.client_id },
    ...{ redirect_uri, state: 's-1', code_challenge: 'c-1', code_challenge_method: 'S256' },
  });
});

const PICTURE = 'https://www.kroger.com/product/images/small/front/0001111000001';
const UNSAID = { brand: null, size_text: null, picture_url: null, at_store: null };
const PRODUCT = {
  ...{ productId: '0001111000001', upc: '0001111000001', brand: 'Kroger', images: [{}] },
  description: 'Kroger® All Purpose  Flour ',
  items: [{ size: '5 lb', itemId: '0001111000001' }, { size: '2 lb' }],
};

test('searches with the app token for three products, in their own words', async () => {
  const { kroger, to } = connect(async () => Response.json({ ['data']: [PRODUCT] }));

  assert.deepEqual(await kroger.findProducts({ term: 'salt & pepper' }, soon()), [
    {
      ...{ upc: '0001111000001', description: 'Kroger® All Purpose  Flour ' },
      ...{ brand: 'Kroger', size_text: '5 lb', picture_url: null, at_store: null },
    },
  ]);

  const [token_request] = to(TOKEN_PATH);
  assert.equal(token_request?.init.method, 'POST');
  assert.equal(headersOf(token_request?.init ?? {}).authorization, BASIC);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(String(token_request?.init.body))), {
    grant_type: 'client_credentials',
    scope: 'product.compact',
  });
  const [search] = to('/v1/products');
  assert.deepEqual(Object.fromEntries(search?.url.searchParams ?? []), {
    ...{ 'filter.term': 'salt & pepper', 'filter.limit': '3' },
  });
  assert.equal(headersOf(search?.init ?? {}).authorization, 'Bearer an-app-token');
});

test('a search at a store names it, and gives what the store says and the picture', async () => {
  const sent = {
    ...PRODUCT,
    images: [{ perspective: 'front', sizes: [{ size: 'small', url: PICTURE }] }],
    items: [{ size: '5 lb', price: { regular: 3.5, promo: 0 }, fulfillment: { delivery: true } }],
  };
  const { kroger, to } = connect(async () => Response.json({ ['data']: [sent] }));
  const [product] =
    (await kroger.findProducts({ term: 'flour', store_id: '01400943' }, soon())) ?? [];
  assert.equal(product?.picture_url, PICTURE);
  assert.deepEqual(product?.at_store, {
    ...{ regular_price_usd: 3.5, promo_price_usd: null, stock_level: null },
    ...{ is_for_pickup: null, is_for_delivery: true },
  });
  // No filter for delivery: it would hide what cannot be delivered.
  assert.deepEqual(Object.fromEntries(to('/v1/products')[0]?.url.searchParams ?? []), {
    ...{ 'filter.term': 'flour', 'filter.limit': '20', 'filter.locationId': '01400943' },
  });
});

test('asks for the stores near a ZIP code with the app token', async () => {
  const store = { locationId: '01400943', name: 'Kroger - Main Street' };
  const { kroger, to } = connect(async () => Response.json({ ['data']: [store, { name: 'x' }] }));
  assert.deepEqual(await kroger.findStores('45501', soon()), [
    { id: '01400943', name: 'Kroger - Main Street', chain: null, address_parts: [] },
  ]);
  const [asked] = to('/v1/locations');
  assert.deepEqual(Object.fromEntries(asked?.url.searchParams ?? []), {
    ...{ 'filter.zipCode.near': '45501', 'filter.radiusInMiles': '25', 'filter.limit': '20' },
  });
  assert.equal(headersOf(asked?.init ?? {}).authorization, 'Bearer an-app-token');
});

test('a ZIP code Kroger does not take has no stores near it', async () => {
  const { kroger } = connect(async () => new Response(null, { status: 400 }));
  assert.deepEqual(await kroger.findStores('00000', soon()), []);
});

test('a store that is not found is refused like a term, and only when one is named', async () => {
  const { kroger } = connect(async () => new Response(null, { status: 404 }));
  assert.equal(
    await kroger.findProducts({ term: 'flour', store_id: '99999999' }, soon()),
    undefined,
  );
  await assert.rejects(kroger.findProducts({ term: 'flour' }, soon()), /answered 404/);
});

test('gives three products at most, and leaves out one that could not be added or shown', async () => {
  const products = [
    { ...PRODUCT, upc: undefined },
    { ...PRODUCT, description: undefined },
    { upc: '1', description: 'Bare' },
    ...[PRODUCT, PRODUCT, PRODUCT],
  ];
  const { kroger } = connect(async () => Response.json({ ['data']: products }));
  const found = await kroger.findProducts({ term: 'flour' }, soon());
  assert.deepEqual(found?.[0], { upc: '1', description: 'Bare', ...UNSAID });
  assert.equal(found?.length, 3);
});

test('a search at a store gives twenty at most, in the order of Kroger, with one request', async () => {
  const products = Array.from({ length: 25 }, (_, index) => ({ ...PRODUCT, upc: String(index) }));
  const { kroger, to } = connect(async () => Response.json({ ['data']: products }));
  const found = await kroger.findProducts({ term: 'eggs', store_id: '01400943' }, soon());
  assert.deepEqual(
    found?.map(({ upc }) => upc),
    products.slice(0, 20).map(({ upc }) => upc),
  );
  assert.equal(to('/v1/products').length, 1);
});

test('takes a null for what is not said, and keeps the product', async () => {
  const nameless = { upc: '1', description: 'Bare' };
  for (const unsaid of [
    { brand: null },
    { items: null },
    { items: [] },
    { items: [null] },
    { items: [{ size: null }] },
    { images: null },
    { images: 'none' },
    { images: [null, 1, { sizes: null }, { sizes: [null, {}, { url: 7 }] }] },
  ]) {
    const { kroger } = connect(async () =>
      Response.json({ ['data']: [{ ...nameless, ...unsaid }] }),
    );
    assert.deepEqual(
      await kroger.findProducts({ term: 'flour' }, soon()),
      [{ ...nameless, ...UNSAID }],
      JSON.stringify(unsaid),
    );
  }
});

test('a search ends at its own limit while the app token is still coming', async () => {
  let sendToken = () => {};
  const { kroger, to } = connect(
    async () => Response.json({ ['data']: [] }),
    () => new Promise((resolve) => (sendToken = () => resolve(tokenReply()))),
  );
  const ending = new AbortController();
  const [short, long] = [
    outcomeOf(kroger.findProducts({ term: 'a' }, ending.signal)),
    kroger.findProducts({ term: 'b' }, soon()),
  ];
  ending.abort(new DOMException('over', 'TimeoutError'));
  assert.equal(await short, 'Kroger could not be used: it could not be reached (TimeoutError).');
  // The other search, which has time left, still gets the same token.
  sendToken();
  assert.deepEqual(await long, []);
  assert.equal(to(TOKEN_PATH).length, 1);
});

test('the app token is asked for once by searches together, and again a minute before it ends', async () => {
  const { kroger, clock, to } = connect(async () => Response.json({ ['data']: [] }));
  await Promise.all(['a', 'b', 'c'].map((term) => kroger.findProducts({ term }, soon())));
  assert.equal(to(TOKEN_PATH).length, 1);
  clock.advance(1739 * 1000);
  await kroger.findProducts({ term: 'd' }, soon());
  assert.equal(to(TOKEN_PATH).length, 1);
  clock.advance(1000);
  await kroger.findProducts({ term: 'e' }, soon());
  assert.equal(to(TOKEN_PATH).length, 2);
});

test('an app token that Kroger no longer takes is not used again, nor one that failed to come', async () => {
  const { kroger, to } = connect(async () => new Response(null, { status: 401 }));
  await assert.rejects(kroger.findProducts({ term: 'a' }, soon()));
  await assert.rejects(kroger.findProducts({ term: 'a' }, soon()));
  assert.equal(to(TOKEN_PATH).length, 2);

  let is_down = true;
  const second = connect(
    async () => Response.json({ ['data']: [] }),
    async () => (is_down ? new Response(null, { status: 500 }) : tokenReply()),
  );
  await assert.rejects(second.kroger.findProducts({ term: 'a' }, soon()), /answered 500/);
  is_down = false;
  assert.deepEqual(await second.kroger.findProducts({ term: 'a' }, soon()), []);
});

test('a term Kroger does not take gives nothing', async () => {
  const { kroger } = connect(async () =>
    Response.json({ errors: { code: 'PRODUCT-2011', reason: 'x' } }, { status: 400 }),
  );
  assert.equal(await kroger.findProducts({ term: 'ab' }, soon()), undefined);
});

test('trades a code for the token of the customer, with the secret and the verifier', async () => {
  const { kroger, to } = connect(async () => tokenReply(CUSTOMER_TOKEN));
  assert.equal(await kroger.exchangeCode(GRANT), CUSTOMER_TOKEN);
  const [{ init } = assert.fail()] = to(TOKEN_PATH);
  assert.equal(init.method, 'POST');
  assert.equal(headersOf(init).authorization, BASIC);
  assert.equal(headersOf(init)['content-type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(String(init.body))), {
    ...GRANT,
    grant_type: 'authorization_code',
  });
});

test('a code Kroger refuses gives no token', async () => {
  const { kroger } = connect(async () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
  );
  assert.equal(await kroger.exchangeCode(GRANT), undefined);
});

test('adds the items with the token of the customer, and needs no body in the answer', async () => {
  const { kroger, requests } = connect(async () => new Response(null, { status: 204 }));
  await kroger.addToCart(CUSTOMER_TOKEN, { items: ITEMS });
  const [{ url, init } = assert.fail()] = requests;
  assert.equal(requests.length, 1);
  assert.equal(url.href, 'https://api.kroger.com/v1/cart/add');
  assert.equal(init.method, 'PUT');
  assert.equal(headersOf(init).authorization, `Bearer ${CUSTOMER_TOKEN}`);
  assert.equal(headersOf(init)['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(String(init.body)), { items: ITEMS });
});

test('pickup or delivery is said of each item', async () => {
  const { kroger, requests } = connect(async () => new Response(null, { status: 204 }));
  const items = [...ITEMS, { upc: '2', quantity: 2 }];
  await kroger.addToCart(CUSTOMER_TOKEN, { items, modality: 'DELIVERY' });
  assert.deepEqual(JSON.parse(String(requests[0]?.init.body)), {
    items: items.map((item) => ({ ...item, modality: 'DELIVERY' })),
  });
});

test('a refusal of the items is told apart from an answer that leaves it open', async () => {
  const answering = (status: number) =>
    connect(async () => new Response(null, { status })).kroger.addToCart(CUSTOMER_TOKEN, {
      items: ITEMS,
    });
  await assert.rejects(answering(403), KrogerRefusedError);
  await assert.rejects(answering(502), (error) => !(error instanceof KrogerRefusedError));
});

const SECRETS = [
  ...[CLIENT.client_secret, BASIC.slice(6), GRANT.code, GRANT.code_verifier],
  ...[CUSTOMER_TOKEN, 'an-app-token', 'a secret ingredient', '45501'],
];
const LEAK = SECRETS.join(' ');

const CALLS = {
  'a search': (answer: SendRequest) =>
    connect(answer).kroger.findProducts({ term: 'a secret ingredient' }, soon()),
  'a search at a store': (answer: SendRequest) =>
    connect(answer).kroger.findProducts({ term: 'flour', store_id: '01400943' }, soon()),
  'the stores': (answer: SendRequest) => connect(answer).kroger.findStores('45501', soon()),
  'a code': (answer: SendRequest) => connect(answer).kroger.exchangeCode(GRANT),
  'the cart': (answer: SendRequest) =>
    connect(answer).kroger.addToCart(CUSTOMER_TOKEN, { items: ITEMS }),
};

const FAILURES: { name: string; answer: SendRequest; reason: string }[] = [
  {
    name: 'a refusal of this server',
    answer: async () =>
      Response.json({ error: 'invalid_client', error_description: LEAK }, { status: 401 }),
    reason: 'it answered 401 (invalid_client)',
  },
  {
    name: 'an error of its API',
    answer: async () =>
      Response.json({ errors: { timestamp: 1, code: 'CART-1', reason: LEAK } }, { status: 429 }),
    reason: 'it answered 429 (CART-1)',
  },
  {
    name: 'an error that is not JSON',
    answer: async () => new Response(`<p>${LEAK}</p>`, { status: 502 }),
    reason: 'it answered 502 (no reason given)',
  },
  {
    name: 'a network error',
    answer: async () => {
      const cause = Object.assign(new Error(LEAK), { code: 'ENOTFOUND' });
      throw new TypeError(`fetch failed ${LEAK}`, { cause });
    },
    reason: 'it could not be reached (ENOTFOUND)',
  },
];

for (const [asked, call] of Object.entries(CALLS)) {
  for (const { name, answer, reason } of FAILURES) {
    test(`asking for ${asked}, ${name} is thrown with nothing secret in it`, async () => {
      await assert.rejects(call(answer), (error) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message, `Kroger could not be used: ${reason}.`);
        assert.ok(!('status' in error));
        const everything = inspect(error, { depth: null, showHidden: true });
        for (const secret of SECRETS) assert.ok(!everything.includes(secret));
        return true;
      });
    });
  }

  test(`asking for ${asked} has a time limit and follows no redirect`, async () => {
    let sent: RequestInit = {};
    await call(async (_url, init) => {
      sent = init;
      return Response.json({ access_token: 't', expires_in: 1, ['data']: [] });
    });
    assert.ok(sent.signal instanceof AbortSignal);
    assert.equal(sent.redirect, 'error');
  });

  test(`an answer about ${asked} that never ends is given up at the limit`, async (t) => {
    // The app token is answered in full; what follows is not.
    const { sendRequest } = await startStallingServer(t, { status: 500 });
    assert.match(await outcomeOf(call(sendRequest)), /answered 500/);
  });
}

for (const asked of ['a search', 'the stores', 'a code'] as const) {
  test(`a success about ${asked} that cannot be read is an error`, async () => {
    await assert.rejects(
      CALLS[asked](async () => new Response(`<p>${LEAK}</p>`)),
      { message: 'Kroger could not be used: its answer could not be read.' },
    );
  });

  test(`a success about ${asked} that never ends is given up at the limit`, async (t) => {
    const { sendRequest } = await startStallingServer(t);
    assert.match(await outcomeOf(CALLS[asked](sendRequest)), /\(TimeoutError\)/);
  });
}
