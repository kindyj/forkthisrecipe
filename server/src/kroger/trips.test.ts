import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';

import { krogerTripSchema } from '@forkthisrecipe/shared';

import { KrogerRefusedError } from '../ports/index.ts';
import { ADAS_ITEM, standInKroger } from '../testing/kroger.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { refusalOf, typeRecipe } from '../testing/recipes.ts';
import { startTestServer, TEST_PUBLIC_URL, type TestServer } from '../testing/test-server.ts';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const CODE = 'a-code-from-kroger';

async function start(t: TestContext) {
  const kroger = standInKroger();
  const server = await startTestServer({ kroger });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const recipe = await typeRecipe(ada);
  const page = `${TEST_PUBLIC_URL}/recipes/${recipe.id}`;
  return { kroger, server, ada, recipe_id: recipe.id, page };
}

/** Starts a trip, and gives what the address of Kroger's page holds. */
async function leave(member: TestMember, recipe_id: string, fields: object = {}) {
  const body = { recipe_id, items: [ADAS_ITEM], returns_to: 'website', ...fields };
  const response = await member.api('POST', '/kroger/trips', body);
  assert.equal(response.status, 201);
  const { address } = krogerTripSchema.parse(await response.json());
  const { searchParams } = new URL(address);
  const read = (name: string) => searchParams.get(name) ?? '';
  return {
    state: read('state'),
    code_challenge: read('code_challenge'),
    redirect_uri: read('redirect_uri'),
  };
}

/** The address the browser is sent to when Kroger sends it back. */
async function comeBack(server: TestServer, query: Record<string, string>) {
  const response = await server.api('GET', `/kroger/callback?${new URLSearchParams(query)}`);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  return response.headers.get('location');
}

const tripsIn = ({ database }: TestServer) =>
  database.all('SELECT * FROM kroger_trips').map((row) => ({ ...row }));

test('a trip adds the chosen items with the sign-in it brought back, and keeps nothing', async (t) => {
  const { kroger, server, ada, recipe_id, page } = await start(t);
  const items = [ADAS_ITEM, { upc: '0001111000002', quantity: 2 }];
  const { state, code_challenge, redirect_uri } = await leave(ada, recipe_id, { items });
  assert.equal(redirect_uri, `${TEST_PUBLIC_URL}/api/kroger/callback`);

  assert.equal(
    await comeBack(server, { state, code: CODE }),
    `${page}?kroger_outcome=added&kroger_items=3`,
  );

  assert.deepEqual(kroger.added, [{ customer_token: 'a-customer-token', items }]);
  const [grant] = kroger.grants;
  assert.equal(grant?.code, CODE);
  assert.equal(grant?.redirect_uri, redirect_uri);
  assert.match(grant?.code_verifier ?? '', /^[\w-]{43}$/);
  assert.equal(
    createHash('sha256')
      .update(grant?.code_verifier ?? '')
      .digest('base64url'),
    code_challenge,
  );
  assert.deepEqual(tripsIn(server), []);
  assert.deepEqual(server.logged_errors, []);
});

test('only the hash of the state is kept, for ten minutes', async (t) => {
  const { server, ada, recipe_id } = await start(t);
  const { state } = await leave(ada, recipe_id);
  assert.match(state, /^[\w-]{43}$/);
  const [trip] = tripsIn(server);
  assert.ok(trip && !JSON.stringify(trip).includes(state));
  assert.equal(trip.state_hash, createHash('sha256').update(state).digest('hex'));
  assert.equal(trip.member_id, ada.id);
  assert.equal(trip.expires_at_ms, server.clock.now().getTime() + TEN_MINUTES_MS);
});

test('the same product chosen for two ingredients is one item of two', async (t) => {
  const { kroger, server, ada, recipe_id } = await start(t);
  const { state } = await leave(ada, recipe_id, { items: [ADAS_ITEM, ADAS_ITEM] });
  await comeBack(server, { state, code: CODE });
  assert.deepEqual(kroger.added[0]?.items, [{ ...ADAS_ITEM, quantity: 2 }]);
});

test('a trip serves once, also when it comes back twice at the same moment', async (t) => {
  const { kroger, server, ada, recipe_id, page } = await start(t);
  const { state } = await leave(ada, recipe_id);
  const back = await Promise.all([
    comeBack(server, { state, code: CODE }),
    comeBack(server, { state, code: CODE }),
  ]);
  assert.deepEqual(back.sort(), [
    `${TEST_PUBLIC_URL}/?kroger_outcome=expired`,
    `${page}?kroger_outcome=added&kroger_items=1`,
  ]);
  assert.equal(kroger.grants.length, 1);
  assert.equal(kroger.added.length, 1);
});

test('a trip that took ten minutes adds nothing, and is cleared', async (t) => {
  const { kroger, server, ada, recipe_id, page } = await start(t);
  const { state } = await leave(ada, recipe_id);
  server.clock.advance(TEN_MINUTES_MS);
  assert.equal(await comeBack(server, { state, code: CODE }), `${page}?kroger_outcome=expired`);
  assert.deepEqual([kroger.grants, tripsIn(server)], [[], []]);
});

test('an expired trip is cleared by whoever comes next, and one still open is not', async (t) => {
  const { server, ada, recipe_id } = await start(t);
  await leave(ada, recipe_id);
  server.clock.advance(TEN_MINUTES_MS);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  await leave(bob, recipe_id);
  const members = () => tripsIn(server).map(({ member_id }) => member_id);
  assert.deepEqual(members(), [bob.id]);
  await comeBack(server, { state: 'nobody-knows-this' });
  assert.deepEqual(members(), [bob.id]);
});

test('another trip of the same member ends the one before', async (t) => {
  const { kroger, server, ada, recipe_id } = await start(t);
  const first = await leave(ada, recipe_id);
  const second = await leave(ada, recipe_id);
  assert.equal(tripsIn(server).length, 1);
  await comeBack(server, { state: first.state, code: CODE });
  assert.equal(kroger.added.length, 0);
  await comeBack(server, { state: second.state, code: CODE });
  assert.equal(kroger.added.length, 1);
});

for (const [name, query] of [
  ['no state', {}],
  ['a state nobody was given', { state: 'made-up', code: CODE }],
  [
    'an address to go to',
    { state: 'made-up', recipe_id: '//evil.example', returns_to: 'https://evil.example' },
  ],
] as [string, Record<string, string>][]) {
  test(`coming back with ${name} leads home and asks Kroger nothing`, async (t) => {
    const { kroger, server } = await start(t);
    assert.equal(await comeBack(server, query), `${TEST_PUBLIC_URL}/?kroger_outcome=expired`);
    assert.deepEqual(kroger.grants, []);
  });
}

test('a state given twice is none', async (t) => {
  const { server, ada, recipe_id } = await start(t);
  const { state } = await leave(ada, recipe_id);
  const response = await server.api('GET', `/kroger/callback?state=${state}&state=${state}`);
  assert.equal(response.headers.get('location'), `${TEST_PUBLIC_URL}/?kroger_outcome=expired`);
});

const refuseAdding = (error: Error) => (kroger: ReturnType<typeof standInKroger>) => {
  kroger.addToCart = async () => {
    throw error;
  };
};

for (const { name, query = { code: CODE }, arrange = () => {}, outcome, logged } of [
  { name: 'who declined at Kroger', query: { error: 'access_denied' }, outcome: 'declined' },
  {
    name: 'whom Kroger sent back with another error',
    query: { error: 'invalid_scope', code: CODE },
    outcome: 'sign_in_failed',
    logged: /\(invalid_scope\)/,
  },
  {
    name: 'whose error is not one of a known form',
    query: { error: `<b>${CODE}</b>` },
    outcome: 'sign_in_failed',
    logged: /\(no reason given\)/,
  },
  {
    name: 'who comes back with no code',
    query: {},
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
  query?: Record<string, string>;
  arrange?: (kroger: ReturnType<typeof standInKroger>) => void;
  outcome: string;
  logged?: RegExp;
}[]) {
  test(`a member ${name} is told so, and the trip is over`, async (t) => {
    const { kroger, server, ada, recipe_id, page } = await start(t);
    arrange(kroger);
    const { state } = await leave(ada, recipe_id);

    const address = await comeBack(server, { state, ...query });

    assert.equal(address, `${page}?kroger_outcome=${outcome}`);
    assert.deepEqual([kroger.added, tripsIn(server)], [[], []]);
    assert.equal(server.logged_errors.length, logged ? 1 : 0);
    if (logged) assert.match(String(server.logged_errors[0]), logged);
    for (const secret of [state, CODE, 'a-customer-token']) {
      assert.ok(!`${address} ${server.logged_errors}`.includes(secret));
    }
  });
}

test('a trip from the iPhone app ends in the app, by the scheme the app answers to', async (t) => {
  const { server, ada, recipe_id } = await start(t);
  const { state } = await leave(ada, recipe_id, { returns_to: 'app' });
  const app_json = new URL('../../../client/app.json', import.meta.url);
  const { scheme } = JSON.parse(readFileSync(app_json, 'utf8')).expo;
  assert.equal(
    await comeBack(server, { state, code: CODE }),
    `${scheme}://recipes/${recipe_id}?kroger_outcome=added&kroger_items=1`,
  );
});

test('a trip needs a recipe of the household and at least one product', async (t) => {
  const { server, ada, recipe_id } = await start(t);
  const send = (fields: object) =>
    ada.api('POST', '/kroger/trips', {
      ...{ recipe_id, items: [ADAS_ITEM], returns_to: 'website' },
      ...fields,
    });
  assert.equal(
    await refusalOf(send({ recipe_id: randomUUID() }), 404),
    'That recipe is not in your recipe box.',
  );
  for (const fields of [
    { items: [] },
    { items: Array(41).fill(ADAS_ITEM) },
    { items: [{ ...ADAS_ITEM, quantity: 0 }] },
    { items: [{ ...ADAS_ITEM, upc: 'flour' }] },
    { returns_to: 'https://evil.example' },
  ]) {
    assert.equal((await send(fields)).status, 400, JSON.stringify(fields));
  }
  assert.deepEqual(tripsIn(server), []);
});

test("deleting an account ends the member's trip", async (t) => {
  const { kroger, server, ada, recipe_id } = await start(t);
  addMember(server, 'bob@example.test', ada.household_id);
  const { state } = await leave(ada, recipe_id);
  assert.equal((await ada.api('DELETE', '/account')).status, 204);
  assert.deepEqual(tripsIn(server), []);
  await comeBack(server, { state, code: CODE });
  assert.deepEqual(kroger.added, []);
});
