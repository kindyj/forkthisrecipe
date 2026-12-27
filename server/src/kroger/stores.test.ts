import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { krogerStoresSchema } from '@forkthisrecipe/shared';

import { MAIN_STREET } from '../testing/kroger.ts';
import { startWithKroger } from '../testing/kroger-trips.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { refusalOf } from '../testing/recipes.ts';

const HOUR_MS = 60 * 60 * 1000;
const ZIP_CODE = '45501';
const NOT_NOW = "Kroger's stores could not be looked for just now. Try again later.";

const findStores = (member: TestMember, zip_code: unknown = ZIP_CODE) =>
  member.api('POST', '/kroger/stores', { zip_code });

test('gives the stores near a ZIP code, in the words of Kroger', async (t) => {
  const { kroger, server, ada } = await startWithKroger(t);
  const response = await findStores(ada);
  assert.equal(response.status, 200);
  assert.deepEqual(krogerStoresSchema.parse(await response.json()), { stores: [MAIN_STREET] });
  assert.deepEqual(kroger.zip_codes, [ZIP_CODE]);
  assert.deepEqual(server.logged_errors, []);
});

test('a ZIP code is five digits, or Kroger is not asked', async (t) => {
  const { kroger, ada } = await startWithKroger(t);
  for (const zip_code of ['4550', '455011', '4550a', '45501-1234', 45501, null, '']) {
    const words = await refusalOf(findStores(ada, zip_code), 400);
    assert.match(words, /^zip_code: /);
    assert.ok(!words.includes(String(zip_code || 'nothing')), words);
  }
  assert.deepEqual(kroger.zip_codes, []);
});

test('when Kroger fails the answer says to try later, and the log has no ZIP code', async (t) => {
  const { kroger, server, ada } = await startWithKroger(t);
  kroger.findStores = async () => {
    throw new Error('Kroger is down');
  };
  assert.equal(await refusalOf(findStores(ada), 503), NOT_NOW);
  assert.match(String(server.logged_errors[0]), /Kroger is down/);
  assert.ok(!inspect(server.logged_errors, { depth: null }).includes(ZIP_CODE));
});

test('a member looks for stores ten times an hour, whatever the household', async (t) => {
  const { server, ada } = await startWithKroger(t);
  for (let made = 0; made < 10; made += 1) assert.equal((await findStores(ada)).status, 200);
  const refused = await findStores(ada);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '3600');
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  assert.equal((await findStores(bob)).status, 200);
  server.clock.advance(HOUR_MS);
  assert.equal((await findStores(ada)).status, 200);
});

test('the site looks for stores 700 times a day, until the next', async (t) => {
  const { kroger, server } = await startWithKroger(t);
  let walker = addMember(server, 'walker-0@example.test');
  for (let made = 0; made < 700; made += 1) {
    if (made % 10 === 0) walker = addMember(server, `walker-${made + 1}@example.test`);
    assert.equal((await findStores(walker)).status, 200);
  }
  const late = addMember(server, 'late@example.test');
  assert.equal(
    await refusalOf(findStores(late), 429),
    'This site has looked for Kroger stores as often as it can today. Try again tomorrow.',
  );
  assert.equal(kroger.zip_codes.length, 700);
  server.clock.advance(24 * HOUR_MS);
  assert.equal((await findStores(late)).status, 200);
});
