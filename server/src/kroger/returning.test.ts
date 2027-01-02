import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { KROGER_RETURN_PATH } from '@forkthisrecipe/shared';

import { KrogerRefusedError } from '../ports/index.ts';
import { ADAS_ITEM, type standInKroger } from '../testing/kroger.ts';
import {
  askForTrip,
  finishTrip,
  KROGER_CODE as code,
  leaveForKroger,
  startWithKroger,
  tripsIn,
} from '../testing/kroger-trips.ts';
import { addMember } from '../testing/members.ts';
import { refusalOf } from '../testing/recipes.ts';
import { TEST_PUBLIC_URL, type TestServer } from '../testing/test-server.ts';

const RETURN_PAGE = `${TEST_PUBLIC_URL}${KROGER_RETURN_PATH}`;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The address the browser is sent to when Kroger sends it back. */
async function comeBack(server: TestServer, query: string | Record<string, string>) {
  const response = await server.api('GET', `/kroger/callback?${new URLSearchParams(query)}`);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  return response.headers.get('location');
}

test('coming back from Kroger leads to the page that finishes the trip, and changes nothing', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id);
  const before = tripsIn(server);
  assert.equal(
    await comeBack(server, { code, state, returns_to: 'app', next: 'https://evil.example' }),
    `${RETURN_PAGE}?code=${code}&state=${state}`,
  );
  assert.equal(
    await comeBack(server, { state, error: 'access_denied', error_description: 'No' }),
    `${RETURN_PAGE}?state=${state}&error=access_denied`,
  );
  assert.deepEqual([kroger.grants, kroger.added, tripsIn(server)], [[], [], before]);
});

test('a trip from the iPhone app comes back to the app, by the scheme the app answers to', async (t) => {
  const { server, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id, { returns_to: 'app' });
  const app_json = new URL('../../../client/app.json', import.meta.url);
  const { scheme } = JSON.parse(readFileSync(app_json, 'utf8')).expo;
  assert.equal(
    await comeBack(server, { code, state }),
    `${scheme}:/${KROGER_RETURN_PATH}?code=${code}&state=${state}`,
  );
});

for (const [name, query, passed_on] of [
  ['nothing', '', ''],
  ['a state nobody was given', 'state=made-up&code=1', '?code=1&state=made-up'],
  ['a state given twice', 'state=a&state=b&code=1', '?code=1'],
  ['what would end the address', 'code=%26a%3D%23b%0D%0Ac', '?code=%26a%3D%23b%0D%0Ac'],
] as const) {
  test(`coming back with ${name} leads to the website's page`, async (t) => {
    const { server } = await startWithKroger(t);
    assert.equal(await comeBack(server, query), `${RETURN_PAGE}${passed_on}`);
  });
}

test('coming back while the database does not answer is an error, and is logged', async (t) => {
  const { server } = await startWithKroger(t);
  server.database.interrupt(/FROM kroger_trips/, () => {
    throw new Error('the disk is away');
  });
  const response = await server.api('GET', '/kroger/callback?state=a&code=1');
  assert.deepEqual([response.status, response.headers.get('location')], [500, null]);
  assert.match(String(server.logged_errors), /the disk is away/);
});

test('finishing a trip adds the items with the sign-in it brought back, and keeps nothing', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  const items = [ADAS_ITEM, { upc: '0001111000002', quantity: 2 }];
  const { state, code_challenge, redirect_uri } = await leaveForKroger(ada, recipe_id, { items });
  assert.equal(redirect_uri, `${TEST_PUBLIC_URL}/api/kroger/callback`);

  assert.deepEqual(await finishTrip(ada, { state, code }), {
    outcome: 'added',
    items_count: 3,
    modality: null,
    recipe_id,
  });

  assert.deepEqual(kroger.added, [
    { customer_token: 'a-customer-token', items, modality: undefined },
  ]);
  const [{ code_verifier = '', ...grant } = {}] = kroger.grants;
  assert.deepEqual(grant, { code, redirect_uri });
  assert.match(code_verifier, /^[\w-]{43}$/);
  assert.equal(createHash('sha256').update(code_verifier).digest('base64url'), code_challenge);
  assert.deepEqual([tripsIn(server), server.logged_errors], [[], []]);
});

for (const modality of ['PICKUP', 'DELIVERY']) {
  test(`the answer says that the items were added for ${modality}`, async (t) => {
    const { ada, recipe_id } = await startWithKroger(t);
    const { state } = await leaveForKroger(ada, recipe_id, { modality });
    assert.equal((await finishTrip(ada, { state, code })).modality, modality);
  });
}

test('a recipe removed during the trip is not named, and the items are added', async (t) => {
  const { kroger, ada, recipe_id } = await startWithKroger(t);
  const { state } = await leaveForKroger(ada, recipe_id);
  const { addToCart } = kroger;
  kroger.addToCart = async (...adding) => {
    assert.equal((await ada.api('DELETE', `/recipes/${recipe_id}`)).status, 204);
    return addToCart(...adding);
  };
  assert.deepEqual(await finishTrip(ada, { state, code }), {
    outcome: 'added',
    items_count: 1,
    modality: null,
    recipe_id: null,
  });
});

const refuseAdding = (error: Error) => (kroger: ReturnType<typeof standInKroger>) => {
  kroger.addToCart = async () => {
    throw error;
  };
};

for (const { name, brought = { code }, arrange = () => {}, outcome, logged } of [
  { name: 'who declined at Kroger', brought: { error: 'access_denied' }, outcome: 'declined' },
  {
    name: 'whom Kroger sent back with another error',
    brought: { error: 'invalid_scope', code },
    outcome: 'sign_in_failed',
    logged: /\(invalid_scope\)/,
  },
  {
    name: 'whose error is not one of a known form',
    brought: { error: `<b>${code}</b>` },
    outcome: 'sign_in_failed',
    logged: /\(no reason given\)/,
  },
  {
    name: 'who comes back with no code',
    brought: {},
    outcome: 'sign_in_failed',
    logged: /\(no reason given\)/,
  },
  {
    name: 'whose code Kroger refuses',
    arrange: (kroger) => {
      kroger.exchangeCode = async () => undefined;
    },
    outcome: 'sign_in_failed',
  },
  {
    name: 'whose code cannot be exchanged',
    arrange: (kroger) => {
      kroger.exchangeCode = async () => {
        throw new Error('no answer');
      };
    },
    outcome: 'sign_in_failed',
    logged: /no answer/,
  },
  {
    name: 'whose items Kroger refuses',
    arrange: refuseAdding(new KrogerRefusedError('it said no')),
    outcome: 'not_added',
    logged: /it said no/,
  },
  {
    name: 'whose items may or may not have arrived',
    arrange: refuseAdding(new Error('no answer')),
    outcome: 'unsure',
    logged: /no answer/,
  },
] as {
  name: string;
  brought?: { code?: string; error?: string };
  arrange?: (kroger: ReturnType<typeof standInKroger>) => void;
  outcome: string;
  logged?: RegExp;
}[]) {
  test(`a member ${name} is told so, and the trip is over`, async (t) => {
    const { kroger, server, ada, recipe_id } = await startWithKroger(t);
    arrange(kroger);
    const { state } = await leaveForKroger(ada, recipe_id);

    const end = await finishTrip(ada, { state, ...brought });

    assert.deepEqual(end, { outcome, items_count: null, modality: null, recipe_id });
    assert.deepEqual([kroger.added, tripsIn(server)], [[], []]);
    assert.equal(server.logged_errors.length, logged ? 1 : 0);
    if (logged) assert.match(String(server.logged_errors[0]), logged);
    for (const secret of [state, code, 'a-customer-token']) {
      assert.ok(!String(server.logged_errors).includes(secret));
    }
  });
}

test('a request to finish a trip names it', async (t) => {
  const { ada } = await startWithKroger(t);
  for (const body of [{}, { code }, { state: ['a'] }, { state: 'a'.repeat(201) }]) {
    assert.equal((await ada.api('POST', '/kroger/trips/finish', body)).status, 400);
  }
});

const CARTS_ARE_FULL =
  'This site has added to Kroger carts as often as it can today. Try again tomorrow.';

test('the site adds to 2,000 carts a day, and says so before and after Kroger', async (t) => {
  const { kroger, server, ada, recipe_id } = await startWithKroger(t);
  // A member has a few trips an hour, so many share these.
  let walker = ada;
  let trip_count = 0;
  const goOnce = async () => {
    if (trip_count % 10 === 0) {
      walker = addMember(server, `member-${trip_count}@example.test`, ada.household_id);
    }
    trip_count += 1;
    const { state } = await leaveForKroger(walker, recipe_id);
    return finishTrip(walker, { state, code });
  };
  // A trip that adds nothing leaves the count as it was.
  const { exchangeCode } = kroger;
  kroger.exchangeCode = async () => undefined;
  await goOnce();
  kroger.exchangeCode = exchangeCode;
  for (let count = 1; count < 2000; count += 1) await goOnce();
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const bobs = await leaveForKroger(bob, recipe_id);
  const late = await leaveForKroger(ada, recipe_id);
  // Of two that are at Kroger when one place is left, the second is refused.
  kroger.exchangeCode = async (grant) => {
    kroger.exchangeCode = exchangeCode;
    const last = await leaveForKroger(ada, recipe_id);
    assert.equal((await finishTrip(ada, { state: last.state, code })).outcome, 'added');
    return exchangeCode(grant);
  };
  const finish = (brought: object) => ada.api('POST', '/kroger/trips/finish', brought);
  assert.equal(await refusalOf(finish({ state: late.state, code }), 429), CARTS_ARE_FULL);
  assert.equal(kroger.added.length, 2000);
  // Kroger is not asked for a sign-in that would serve nothing.
  const asked_count = kroger.grants.length;
  const bobs_finish = bob.api('POST', '/kroger/trips/finish', { state: bobs.state, code });
  assert.equal(await refusalOf(bobs_finish, 429), CARTS_ARE_FULL);
  assert.equal(kroger.grants.length, asked_count);

  const refused = await askForTrip(ada, recipe_id);
  assert.equal(refused.status, 429);
  const wait_secs = Number(refused.headers.get('retry-after'));
  assert.ok(wait_secs > 0 && wait_secs * 1000 <= DAY_MS);

  server.clock.advance(wait_secs * 1000);
  trip_count = 5000;
  assert.equal((await goOnce()).outcome, 'added');
});
