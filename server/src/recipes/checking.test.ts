import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { versionSchema, type Recipe, type RecipeContent } from '@forkthisrecipe/shared';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { AiNotSetUpError, AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { FINDINGS, PANCAKES, slowDown, SPEND } from '../testing/recipe-ports.ts';
import { cook, readRecipe, refusalOf, typeRecipe } from '../testing/recipes.ts';
import { startTestServer, TEST_LIMITS, type TestServer } from '../testing/test-server.ts';

async function start(t: TestContext, free_uses_per_month = 5) {
  const allowance_limits = { ...TEST_LIMITS, free_uses_per_month };
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  return { server, ada, recipe: await typeRecipe(ada) };
}

const versionPath = (recipe: Recipe, version_id = recipe.current_version.id) =>
  `/recipes/${recipe.id}/versions/${version_id}`;

const askForCheck = (member: TestMember, recipe: Recipe, version_id?: string) =>
  member.api('POST', `${versionPath(recipe, version_id)}/check`);

async function check(member: TestMember, recipe: Recipe, version_id?: string) {
  const response = await askForCheck(member, recipe, version_id);
  assert.equal(response.status, 200);
  return versionSchema.parse(await response.json());
}

async function addVersion(
  member: TestMember,
  recipe: Recipe,
  title: string,
  id: string = randomUUID(),
) {
  const body = { id, content: { ...PANCAKES, title }, change_summary: `Now ${title}` };
  const response = await member.api('POST', `/recipes/${recipe.id}/versions`, body);
  assert.equal(response.status, 201);
  return id;
}

const usesIn = ({ database }: TestServer) =>
  database.all('SELECT kind, model_id FROM ai_uses').map((use) => ({ ...use }));

test('a check is kept with its version, for the whole household, at the cost of one use', async (t) => {
  const { server, ada, recipe } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  assert.equal(recipe.current_version.check, null);

  const checked = await check(ada, recipe);

  const kept = { ...FINDINGS, checked_at_ms: server.clock.now().getTime() };
  assert.deepEqual(checked, { ...recipe.current_version, check: kept });
  const read = await bob.api('GET', versionPath(recipe));
  assert.deepEqual(versionSchema.parse(await read.json()), checked);
  assert.deepEqual((await readRecipe(bob, recipe)).current_version, checked);
  assert.deepEqual(usesIn(server), [{ kind: 'check', model_id: SPEND.model_id }]);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test('checking again replaces the check, and leaves those of other versions', async (t) => {
  const { server, ada, recipe } = await start(t);
  const second_id = await addVersion(ada, recipe, 'Thin');
  const first = await check(ada, recipe);
  await check(ada, recipe, second_id);
  server.clock.advance(1000);
  const nothing_found = { summary: 'It holds together.', findings: [] };
  server.recipe_ai.inspect = async () => ({ check: nothing_found, spend: SPEND });

  const { check: newest } = await check(ada, recipe, second_id);

  assert.deepEqual(newest, { ...nothing_found, checked_at_ms: server.clock.now().getTime() });
  const older = await ada.api('GET', versionPath(recipe));
  assert.deepEqual(versionSchema.parse(await older.json()).check, first.check);
  assert.equal(server.database.all('SELECT version_id FROM version_checks').length, 2);
  assert.equal(usesIn(server).length, 3);
});

test('the AI is given the version and the one it was made from', async (t) => {
  const { server, ada, recipe } = await start(t);
  const given: [string, string | undefined][] = [];
  server.recipe_ai.inspect = async (content: RecipeContent, earlier: RecipeContent | null) => {
    given.push([content.title, earlier?.title]);
    return { check: FINDINGS, spend: SPEND };
  };
  const second_id = await addVersion(ada, recipe, 'Thin');
  // Version 1 is cooked, so version 3 is made from it and not from version 2.
  const { cooking } = await cook(ada, recipe, { change_note: 'Half the salt' });

  await check(ada, recipe);
  await check(ada, recipe, second_id);
  await check(ada, recipe, cooking.new_version_id ?? '');
  await ada.api('DELETE', `/cookings/${cooking.id}`);
  await check(ada, recipe, cooking.new_version_id ?? '');

  assert.deepEqual(given, [
    ['Pancakes', undefined],
    ['Thin', 'Pancakes'],
    ['Pancakes', 'Pancakes'],
    ['Pancakes', 'Pancakes'],
  ]);
});

for (const { name, failure, status, words, uses, logged } of [
  {
    name: 'is not set up',
    failure: new AiNotSetUpError(),
    status: 503,
    words: 'The version was not checked, because AI is not set up yet.',
    uses: 0,
    logged: 0,
  },
  {
    name: 'did no work',
    failure: new Error('it answered 500'),
    status: 503,
    words: 'The AI could not check this version just now. Try again later.',
    uses: 0,
    logged: 1,
  },
  {
    name: 'may have been paid for an answer of no use',
    failure: new AiSentError('its answer could not be read', SPEND),
    status: 503,
    words: 'The AI could not check this version just now. Try again later.',
    uses: 1,
    logged: 1,
  },
]) {
  test(`an AI that ${name} leaves the last check in place`, async (t) => {
    const { server, ada, recipe } = await start(t);
    const { check: kept } = await check(ada, recipe);
    server.recipe_ai.inspect = async () => {
      throw failure;
    };

    assert.equal(await refusalOf(askForCheck(ada, recipe), status), words);

    assert.deepEqual((await readRecipe(ada, recipe)).current_version.check, kept);
    assert.equal(usesIn(server).length, 1 + uses);
    assert.equal(server.logged_errors.length, logged);
  });
}

test('without uses left the AI is not asked, and the answer says when there are more', async (t) => {
  const { server, ada, recipe } = await start(t, 0);
  const response = await askForCheck(ada, recipe);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
  const words = await refusalOf(Promise.resolve(response), 429);
  assert.match(words, /used your 0 AI uses.*2026-02-01 at 00:00 UTC/);
  assert.equal(server.recipe_ai.asked.length, 0);
});

test('checks from one address have a limit of their own', async (t) => {
  const { server, ada, recipe } = await start(t);
  server.recipe_ai.inspect = async () => {
    throw new Error('it could not be reached');
  };
  const { max_attempts } = ATTEMPT_LIMITS.version_check;
  for (let made = 0; made < max_attempts; made += 1) {
    await refusalOf(askForCheck(ada, recipe), 503);
  }
  assert.match(await refusalOf(askForCheck(ada, recipe), 429), /^Too many attempts/);
  assert.equal(server.recipe_ai.asked.length, max_attempts);
});

test('a check sent twice at once asks the AI once', async (t) => {
  const { server, ada, recipe } = await start(t);
  slowDown(server.recipe_ai);
  const [first, second] = await Promise.all([check(ada, recipe), check(ada, recipe)]);
  assert.deepEqual(first, second);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(server).length, 1);
});

test('only a version of that recipe is checked, and the AI is not asked about another', async (t) => {
  const { server, ada, recipe } = await start(t);
  const other = await typeRecipe(ada);
  for (const version_id of [other.current_version.id, randomUUID(), 'x']) {
    const answer = askForCheck(ada, recipe, version_id);
    assert.equal(await refusalOf(answer, 404), 'That version is not in your recipe box.');
  }
  assert.equal(server.recipe_ai.asked.length, 0);
});

for (const [gone, status] of [
  ['recipe', 404],
  ['member', 409],
] as const) {
  test(`the ${gone} gone while the AI reads: no check is kept`, async (t) => {
    const { server, ada, recipe } = await start(t);
    const bob = addMember(server, 'bob@example.test', ada.household_id);
    const { inspect } = server.recipe_ai;
    server.recipe_ai.inspect = async (...asked) => {
      if (gone === 'recipe') await ada.api('DELETE', `/recipes/${recipe.id}`);
      else await bob.api('POST', '/household/leave');
      return inspect(...asked);
    };

    await refusalOf(askForCheck(bob, recipe), status);

    assert.deepEqual(server.database.all('SELECT version_id FROM version_checks'), []);
  });
}

for (const { title, status } of [
  { title: 'Another dish', status: 404 },
  { title: 'Thin', status: 200 },
]) {
  test(`a version put back as "${title}" while the AI reads "Thin" answers ${status}`, async (t) => {
    const { server, ada } = await start(t);
    const [recipe_id, version_id] = [randomUUID(), randomUUID()];
    const fill = async (version_title: string) => {
      const recipe = await typeRecipe(ada, { id: recipe_id });
      await addVersion(ada, recipe, version_title, version_id);
      return recipe;
    };
    const recipe = await fill('Thin');
    const { inspect } = server.recipe_ai;
    server.recipe_ai.inspect = async (...asked) => {
      await ada.api('DELETE', `/recipes/${recipe_id}`);
      await fill(title);
      return inspect(...asked);
    };

    const response = await askForCheck(ada, recipe, version_id);

    assert.equal(response.status, status);
    const checks = server.database.all('SELECT version_id FROM version_checks');
    assert.equal(checks.length, status === 200 ? 1 : 0);
  });
}

test('a version put under another recipe while the AI reads has a check of its own', async (t) => {
  const { server, ada, recipe } = await start(t);
  const version_id = randomUUID();
  await addVersion(ada, recipe, 'Thin', version_id);
  const { inspect } = server.recipe_ai;
  let second: Response | undefined;
  server.recipe_ai.inspect = async (...asked) => {
    server.recipe_ai.inspect = inspect;
    await ada.api('DELETE', `/recipes/${recipe.id}`);
    const other = await typeRecipe(ada);
    await addVersion(ada, other, 'Thin', version_id);
    const answer = askForCheck(ada, other, version_id);
    // Long enough for the second request to have joined this one, if it were to.
    second = await Promise.race([answer, wait(1000, undefined)]);
    return inspect(...asked);
  };

  await refusalOf(askForCheck(ada, recipe, version_id), 404);

  assert.equal(second?.status, 200);
  assert.equal(server.recipe_ai.asked.length, 2);
});

const [FINDING] = FINDINGS.findings;
for (const [name, stored] of Object.entries({
  'is not JSON': '{"summary": ',
  'is null': 'null',
  'is empty': '{}',
  'has a kind that is not known': JSON.stringify({
    ...FINDINGS,
    findings: [{ ...FINDING, kind: 'taste' }],
  }),
  'is over the limits': JSON.stringify({ ...FINDINGS, summary: 'a'.repeat(301) }),
})) {
  test(`a stored check that ${name} counts as none, and a new one replaces it`, async (t) => {
    const { server, ada, recipe } = await start(t);
    await check(ada, recipe);
    server.database.run('UPDATE version_checks SET findings = ?', stored);

    const read = await ada.api('GET', versionPath(recipe));
    assert.equal(read.status, 200);
    assert.equal(versionSchema.parse(await read.json()).check, null);
    assert.equal((await readRecipe(ada, recipe)).current_version.check, null);

    assert.equal((await check(ada, recipe)).check?.summary, FINDINGS.summary);
    assert.equal((await readRecipe(ada, recipe)).current_version.check?.summary, FINDINGS.summary);
  });
}

test('a check is kept whatever characters the AI writes', async (t) => {
  const { server, ada, recipe } = await start(t);
  const summary = '\u0000Too dry.\u0007\nAdd "milk".';
  const findings = FINDINGS.findings.map((finding) => ({ ...finding, text: summary }));
  server.recipe_ai.inspect = async () => ({ check: { summary, findings }, spend: SPEND });

  const { check: kept } = await check(ada, recipe);

  assert.equal(kept?.summary, summary);
  assert.equal(kept.findings[0]?.text, summary);
});

test('a deleted recipe takes its checks with it', async (t) => {
  const { server, ada, recipe } = await start(t);
  await check(ada, recipe);
  await ada.api('DELETE', `/recipes/${recipe.id}`);
  assert.deepEqual(server.database.all('SELECT version_id FROM version_checks'), []);
});
