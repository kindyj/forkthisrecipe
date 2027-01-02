import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, betaTesterListSchema } from '@forkthisrecipe/shared';

import { AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import {
  startTestServer,
  TEST_ADMIN_EMAIL,
  TEST_LIMITS,
  type TestServer,
} from '../testing/test-server.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const JANUARY_3_MS = Date.UTC(2026, 0, 3);
const FEBRUARY_1_MS = Date.UTC(2026, 1, 1);

async function start(t: TestContext, limits: Partial<typeof TEST_LIMITS> = {}) {
  const server = await startTestServer({}, { allowance_limits: { ...TEST_LIMITS, ...limits } });
  t.after(server.stop);
  return server;
}

const paste = (member: TestMember, id = randomUUID()) =>
  member.api('POST', '/recipes/from-text', { id, text: 'Mix and fry.' });

async function pasteTimes(member: TestMember, times: number) {
  for (let made = 0; made < times; made += 1) assert.equal((await paste(member)).status, 201);
}

async function allowanceOf(member: TestMember) {
  return aiAllowanceSchema.parse(await (await member.api('GET', '/ai-allowance')).json());
}

const usesIn = ({ database }: TestServer) =>
  database.all('SELECT * FROM ai_uses ORDER BY used_at_ms').map((row) => ({ ...row }));

test('a free member has five uses a calendar month', async (t) => {
  const server = await start(t);
  const ada = addMember(server, 'ada@example.test');
  const fresh = { tier: 'free', uses_allowed: 5, uses_left: 5, renews_at_ms: FEBRUARY_1_MS };
  assert.deepEqual(await allowanceOf(ada), fresh);

  await pasteTimes(ada, 5);

  assert.deepEqual(await allowanceOf(ada), { ...fresh, uses_left: 0 });
  const refused = await paste(ada);
  assert.equal(refused.status, 429);
  const now_ms = server.clock.now().getTime();
  assert.equal(refused.headers.get('retry-after'), String((FEBRUARY_1_MS - now_ms) / 1000));
  assert.deepEqual(await refused.json(), {
    error:
      'You have used your 5 imports for this month. More are available from 2026-02-01 at 00:00 UTC. You can still type recipes in.',
  });
  assert.equal(server.recipe_ai.asked.length, 5);

  server.clock.advance(FEBRUARY_1_MS - now_ms - 1);
  assert.equal((await paste(ada)).status, 429);
  server.clock.advance(1);
  assert.equal((await paste(ada)).status, 201);
});

test('a beta tester has uses for each day, counted apart from the free ones', async (t) => {
  const server = await start(t, { beta_uses_per_day: 2 });
  const ada = addMember(server, 'ada@example.test');
  await pasteTimes(ada, 1);
  server.database.run('INSERT INTO beta_testers VALUES (?, 1)', ada.email);

  await pasteTimes(ada, 2);

  assert.match(await refusalOf(paste(ada), 429), /your 2 imports for today.*2026-01-03 at 00:00/);
  assert.deepEqual(await allowanceOf(ada), {
    tier: 'beta',
    uses_allowed: 2,
    uses_left: 0,
    renews_at_ms: JANUARY_3_MS,
  });
  server.clock.advance(DAY_MS);
  assert.equal((await paste(ada)).status, 201);
});

test('the site has a limit for everybody together, which an admin neither meets nor uses', async (t) => {
  const server = await start(t, { site_uses_per_day: 2 });
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const [ada, bob] = [addMember(server, 'ada@example.test'), addMember(server, 'bob@example.test')];
  await pasteTimes(admin, 6);
  await pasteTimes(ada, 1);
  await pasteTimes(bob, 1);

  assert.match(await refusalOf(paste(ada), 429), /Everybody together.*2026-01-03 at 00:00 UTC/);
  assert.deepEqual(await allowanceOf(ada), {
    tier: 'free',
    uses_allowed: 5,
    uses_left: 0,
    renews_at_ms: JANUARY_3_MS,
  });
  assert.equal((await paste(admin)).status, 201);
  assert.deepEqual(await allowanceOf(admin), {
    tier: 'admin',
    uses_allowed: null,
    uses_left: null,
    renews_at_ms: null,
  });
  server.clock.advance(DAY_MS);
  assert.equal((await paste(ada)).status, 201);
});

test('requests sent together cannot pass the limit', async (t) => {
  const server = await start(t, { free_uses_per_month: 2 });
  const ada = addMember(server, 'ada@example.test');

  const answers = await Promise.all([paste(ada), paste(ada), paste(ada), paste(ada)]);

  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 201, 429, 429]);
  assert.equal(server.recipe_ai.asked.length, 2);
});

test('a use is kept with what it cost, and outlives the account without its name', async (t) => {
  const server = await start(t);
  const ada = addMember(server, 'ada@example.test');
  await pasteTimes(ada, 1);
  const [use] = usesIn(server);
  const used_at_ms = server.clock.now().getTime();
  const { model_id, input_tokens, output_tokens } = SPEND;
  const cost = { kind: 'text', tier: 'free', used_at_ms, model_id, input_tokens, output_tokens };
  assert.deepEqual(use, {
    ...{ ...cost, id: use?.id, member_id: ada.id },
    is_free: 0,
    is_given_back: 0,
    is_site_only: 0,
  });

  await ada.api('DELETE', '/account');

  assert.deepEqual(usesIn(server), [{ ...use, member_id: null }]);
});

test('a use the AI cannot have been paid for is not counted, and the failure is logged', async (t) => {
  const server = await start(t);
  const ada = addMember(server, 'ada@example.test');
  server.recipe_ai.read = async () => {
    throw new Error('Gemini could not be used: it could not be reached (ENOTFOUND).');
  };

  assert.match(await refusalOf(paste(ada), 503), /could not read that just now/);

  assert.deepEqual(usesIn(server), []);
  assert.match(String(server.logged_errors), /could not be reached/);
});

test('a use that was sent may have been paid for, so it is counted', async (t) => {
  const server = await start(t);
  const ada = addMember(server, 'ada@example.test');
  server.recipe_ai.read = async () => {
    throw new AiSentError('its answer could not be read', SPEND);
  };
  assert.match(
    await refusalOf(paste(ada), 503),
    /could not read that just now.*type the recipe in\.$/,
  );

  server.recipe_ai.read = async () => ({ kind: 'not_a_recipe', spend: SPEND });
  assert.match(await refusalOf(paste(ada), 422), /No recipe was found there/);

  assert.deepEqual(
    usesIn(server).map(({ model_id, output_tokens }) => [model_id, output_tokens]),
    [
      [SPEND.model_id, SPEND.output_tokens],
      [SPEND.model_id, SPEND.output_tokens],
    ],
  );
});

test('an admin adds and removes beta testers', async (t) => {
  const server = await start(t);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const testers = async (query = '') => {
    const response = await admin.api('GET', `/admin/beta-testers${query}`);
    return betaTesterListSchema.parse(await response.json());
  };
  const change = async (method: string, email: string) => {
    assert.equal((await admin.api(method, '/admin/beta-testers', { email })).status, 204);
  };
  const added_at_ms = server.clock.now().getTime();

  await change('PUT', 'Bob@Example.test');
  server.clock.advance(1000);
  await change('PUT', 'bob@example.test');
  await change('PUT', 'ada@example.test');
  const [ada, bob] = [
    { email: 'ada@example.test', added_at_ms: added_at_ms + 1000 },
    { email: 'bob@example.test', added_at_ms },
  ];
  assert.deepEqual(await testers(), { beta_testers: [ada, bob], next_cursor: null });

  await change('DELETE', 'bob@example.test');
  await change('DELETE', 'bob@example.test');
  assert.deepEqual(await testers(), { beta_testers: [ada], next_cursor: null });
  const wrong = admin.api('PUT', '/admin/beta-testers', { email: 'nobody' });
  assert.match(await refusalOf(wrong, 400), /email/);

  for (let number = 0; number < 55; number += 1) await change('PUT', `t${number}@example.test`);
  const first = await testers();
  assert.equal(first.beta_testers.length, 50);
  // The cursor travels in an address, so it holds nobody's.
  assert.equal(first.next_cursor, '50');
  const second = await testers('?cursor=50');
  assert.equal(second.beta_testers.length, 6);
  assert.equal(second.next_cursor, null);
  const shown = [...first.beta_testers, ...second.beta_testers].map(({ email }) => email);
  assert.deepEqual([new Set(shown).size, shown], [56, shown.toSorted()]);
  assert.match(await refusalOf(admin.api('GET', '/admin/beta-testers?cursor=x'), 400), /^cursor: /);
});

test('anybody else gets one answer, whoever the address belongs to', async (t) => {
  const server = await start(t);
  const ada = addMember(server, 'ada@example.test');
  server.database.run("INSERT INTO beta_testers VALUES ('bob@example.test', 1)");
  for (const method of ['PUT', 'DELETE']) {
    for (const email of ['bob@example.test', 'nobody@example.test', 'not-an-address']) {
      const answer = ada.api(method, '/admin/beta-testers', { email });
      assert.equal(await refusalOf(answer, 403), 'Only an admin can do that.');
    }
  }
  assert.equal(
    await refusalOf(ada.api('GET', '/admin/beta-testers'), 403),
    'Only an admin can do that.',
  );
  assert.equal(server.database.all('SELECT email FROM beta_testers').length, 1);
});

test('deleting an account takes its address off the beta testers', async (t) => {
  const server = await start(t);
  const ada = addMember(server, 'ada@example.test');
  server.database.run('INSERT INTO beta_testers VALUES (?, 1)', ada.email);
  await ada.api('DELETE', '/account');
  assert.deepEqual(server.database.all('SELECT email FROM beta_testers'), []);
});

test('a change to the beta testers that fails is not answered as done', async (t) => {
  const server = await start(t);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  for (const [method, write] of [
    ['PUT', /^INSERT INTO beta_testers/],
    ['DELETE', /^DELETE FROM beta_testers/],
  ] as const) {
    server.database.interrupt(write, () => {
      throw new Error('the disk is full');
    });
    const answer = await admin.api(method, '/admin/beta-testers', { email: 'bob@example.test' });
    assert.equal(answer.status, 500);
  }
});
