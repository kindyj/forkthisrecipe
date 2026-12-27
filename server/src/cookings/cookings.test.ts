import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import {
  cookingListSchema,
  cookingSchema,
  logCookingReplySchema,
  type LogCookingReply,
} from '@forkthisrecipe/shared';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { AiNotSetUpError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { slowDown, SPEND } from '../testing/recipe-ports.ts';
import { cook, cookingOf, readRecipe, refusalOf, typeRecipe } from '../testing/recipes.ts';
import { startTestServer, TEST_LIMITS } from '../testing/test-server.ts';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  return { server, ada, recipe: await typeRecipe(ada) };
}

async function cookingsOf(member: TestMember, { id }: { id: string }, query = '') {
  const response = await member.api('GET', `/recipes/${id}/cookings${query}`);
  return cookingListSchema.parse(await response.json());
}

async function edit(member: TestMember, { cooking }: LogCookingReply, fields: object) {
  const response = await member.api('PATCH', `/cookings/${cooking.id}`, fields);
  assert.equal(response.status, 200);
  return cookingSchema.parse(await response.json());
}

test('a cooking without a change note is saved, and asks the AI nothing', async (t) => {
  const { server, ada, recipe } = await start(t);
  const sent = cookingOf(recipe);
  const response = await ada.api('POST', `/recipes/${recipe.id}/cookings`, sent);

  assert.equal(response.status, 201);
  const { cooking, version_outcome, message } = logCookingReplySchema.parse(await response.json());
  assert.deepEqual([version_outcome, message], ['no_change_note', null]);
  assert.deepEqual(cooking, {
    ...sent,
    recipe_id: recipe.id,
    version_number: 1,
    change_note: null,
    next_time_note: null,
    next_time_state: 'none',
    new_version_id: null,
    new_version_number: null,
    logged_by_member_id: ada.id,
  });
  assert.deepEqual(await cookingsOf(ada, recipe), { cookings: [cooking], next_cursor: null });
  assert.equal(server.recipe_ai.asked.length, 0);
});

test('a change note becomes a new current version of what was cooked', async (t) => {
  const { server, ada, recipe } = await start(t);
  const thin = { ...recipe.current_version.content, title: 'Thin' };
  const by_hand = { id: randomUUID(), content: thin, change_summary: 'Thinner' };
  await ada.api('POST', `/recipes/${recipe.id}/versions`, by_hand);

  // Version 1 was cooked, though version 2 is current.
  const reply = await cook(ada, recipe, { change_note: 'Half the salt' });

  assert.deepEqual([reply.version_outcome, reply.message], ['made', null]);
  assert.deepEqual([reply.cooking.version_number, reply.cooking.new_version_number], [1, 3]);
  const { current_version } = await readRecipe(ada, recipe);
  assert.equal(current_version.id, reply.cooking.new_version_id);
  assert.equal(current_version.content.title, 'Pancakes');
  assert.equal(current_version.content.notes, 'Rewritten: Half the salt');
  assert.equal(current_version.change_summary, 'Half the salt');
  assert.deepEqual([current_version.made_by, current_version.made_by_member_id], ['ai', ada.id]);
  const uses = server.database.all('SELECT kind, model_id FROM ai_uses');
  assert.deepEqual(
    uses.map((use) => ({ ...use })),
    [{ kind: 'cooking', model_id: SPEND.model_id }],
  );
});

for (const { characters, change_summary } of [
  { characters: 'that start with a NUL', change_summary: '\u0000Half the salt' },
  { characters: 'with control characters', change_summary: '\u0007Half\u0000 the\n"salt"\u001b' },
]) {
  test(`a change summary from the AI is read back whole: words ${characters}`, async (t) => {
    const { server, ada, recipe } = await start(t);
    server.recipe_ai.revise = async (content) => ({
      kind: 'recipe',
      content,
      change_summary,
      spend: SPEND,
    });

    const reply = await cook(ada, recipe, { change_note: 'Half the salt' });

    assert.equal(reply.version_outcome, 'made');
    const { current_version, versions } = await readRecipe(ada, recipe);
    assert.equal(current_version.change_summary, change_summary);
    assert.equal(versions[0]?.change_summary, change_summary);
  });
}

for (const { outcome, message, revise, free_uses_per_month = 5, uses, logged } of [
  {
    outcome: 'ai_not_set_up',
    message: /AI is not set up yet/,
    revise: async () => {
      throw new AiNotSetUpError();
    },
    uses: 0,
    logged: 0,
  },
  {
    outcome: 'ai_failed',
    message: /could not be used just now/,
    revise: async () => {
      throw new Error('it answered 500');
    },
    uses: 0,
    logged: 1,
  },
  {
    outcome: 'no_change_found',
    message: /does not say what to change/,
    revise: async () => ({ kind: 'no_change' as const, spend: SPEND }),
    uses: 1,
    logged: 0,
  },
  {
    outcome: 'out_of_allowance',
    message: /used your 0 AI uses.*2026-02-01 at 00:00 UTC/,
    revise: async () => assert.fail('the AI was asked'),
    free_uses_per_month: 0,
    uses: 0,
    logged: 0,
  },
]) {
  test(`the cooking is saved with its notes and makes no version: ${outcome}`, async (t) => {
    const allowance_limits = { ...TEST_LIMITS, free_uses_per_month };
    const server = await startTestServer({}, { allowance_limits });
    t.after(server.stop);
    const ada = addMember(server, 'ada@example.test');
    const recipe = await typeRecipe(ada);
    server.recipe_ai.revise = revise;

    const notes = { change_note: 'Half the salt', next_time_note: 'More milk' };
    const reply = await cook(ada, recipe, notes);

    assert.equal(reply.version_outcome, outcome);
    assert.match(reply.message ?? '', /^The cooking is saved/);
    assert.match(reply.message ?? '', message);
    const [cooking] = (await cookingsOf(ada, recipe)).cookings;
    assert.deepEqual(cooking, reply.cooking);
    assert.equal(cooking?.change_note, notes.change_note);
    assert.equal(cooking?.next_time_note, notes.next_time_note);
    assert.equal(cooking?.new_version_id, null);
    assert.equal((await readRecipe(ada, recipe)).versions.length, 1);
    assert.equal(server.database.all('SELECT id FROM ai_uses').length, uses);
    assert.equal(server.logged_errors.length, logged);
  });
}

test('past the limit of rewrites for one address the cooking is still saved', async (t) => {
  const { server, ada, recipe } = await start(t);
  server.recipe_ai.revise = async () => {
    throw new Error('it could not be reached');
  };
  const { max_attempts } = ATTEMPT_LIMITS.cooking_rewrite;
  for (let made = 0; made < max_attempts; made += 1) {
    const { version_outcome } = await cook(ada, recipe, { change_note: 'Half the salt' });
    assert.equal(version_outcome, 'ai_failed');
  }

  const reply = await cook(ada, recipe, { change_note: 'More milk' });

  assert.equal(reply.version_outcome, 'too_many_attempts');
  assert.match(reply.message ?? '', /^The cooking is saved.*too many were asked for/);
  assert.equal(server.recipe_ai.asked.length, max_attempts);
  assert.equal((await readRecipe(ada, recipe)).times_cooked, max_attempts + 1);
  assert.equal((await cook(ada, recipe)).version_outcome, 'no_change_note');
});

test('a cooking sent twice is saved once, and the AI is asked once', async (t) => {
  const { server, ada, recipe } = await start(t);
  const path = `/recipes/${recipe.id}/cookings`;
  const send = async (sent: object) => {
    const response = await ada.api('POST', path, sent);
    return { status: response.status, ...logCookingReplySchema.parse(await response.json()) };
  };

  const made = cookingOf(recipe, { change_note: 'Half the salt' });
  const first = await send(made);
  assert.deepEqual(await send(made), { ...first, status: 200 });

  server.recipe_ai.revise = async () => {
    throw new Error('it answered 500');
  };
  const failed = cookingOf(recipe, { change_note: 'More milk' });
  await send(failed);
  const again = await send(failed);
  assert.deepEqual([again.status, again.version_outcome], [200, 'already_logged']);
  assert.match(again.message ?? '', /was saved before/);
  assert.equal(server.recipe_ai.asked.length, 2);
  assert.equal((await cookingsOf(ada, recipe)).cookings.length, 2);

  const other = await typeRecipe(ada);
  const elsewhere = ada.api('POST', `/recipes/${other.id}/cookings`, made);
  assert.match(await refusalOf(elsewhere, 409), /another recipe/);
});

test('only a version of that recipe can be cooked', async (t) => {
  const { ada, recipe } = await start(t);
  const other = await typeRecipe(ada);
  const answer = ada.api('POST', `/recipes/${recipe.id}/cookings`, cookingOf(other));
  assert.match(await refusalOf(answer, 404), /That version/);
  assert.deepEqual((await cookingsOf(ada, recipe)).cookings, []);
});

for (const [name, path, status] of [
  ['the recipe', 'recipe', 404],
  ['the cooking', 'cooking', 404],
  ['the member', 'member', 409],
] as const) {
  test(`${name} gone while the AI rewrites: no version is made`, async (t) => {
    const { server, ada, recipe } = await start(t);
    const bob = addMember(server, 'bob@example.test', ada.household_id);
    const sent = cookingOf(recipe, { change_note: 'Half the salt' });
    const { revise } = server.recipe_ai;
    server.recipe_ai.revise = async (...asked) => {
      if (path === 'recipe') await ada.api('DELETE', `/recipes/${recipe.id}`);
      if (path === 'cooking') await ada.api('DELETE', `/cookings/${sent.id}`);
      if (path === 'member') await bob.api('POST', '/household/leave');
      return revise(...asked);
    };

    await refusalOf(bob.api('POST', `/recipes/${recipe.id}/cookings`, sent), status);

    const versions = server.database.all('SELECT id FROM recipe_versions');
    assert.equal(versions.length, path === 'recipe' ? 0 : 1);
  });
}

for (const { does, revise, status, version_outcome } of [
  { does: 'writes a version', revise: null, status: 404, version_outcome: null },
  {
    does: 'finds nothing to change',
    revise: async () => ({ kind: 'no_change' as const, spend: SPEND }),
    status: 201,
    version_outcome: 'no_change_found',
  },
  {
    does: 'fails',
    revise: async () => {
      throw new Error('it answered 500');
    },
    status: 201,
    version_outcome: 'ai_failed',
  },
]) {
  test(`a cooking put back with another version while the AI works, and the AI ${does}`, async (t) => {
    const { server, ada, recipe } = await start(t);
    const { content } = recipe.current_version;
    const by_hand = { id: randomUUID(), content, change_summary: 'Again' };
    await ada.api('POST', `/recipes/${recipe.id}/versions`, by_hand);
    const path = `/recipes/${recipe.id}/cookings`;
    const sent = cookingOf(recipe, { change_note: 'Half the salt' });
    const answer = revise ?? server.recipe_ai.revise;
    server.recipe_ai.revise = async (...asked) => {
      await ada.api('DELETE', `/cookings/${sent.id}`);
      await ada.api('POST', path, { ...sent, version_id: by_hand.id, change_note: null });
      return answer(...asked);
    };

    const response = await ada.api('POST', path, sent);

    assert.equal(response.status, status);
    const [cooking] = (await cookingsOf(ada, recipe)).cookings;
    assert.deepEqual([cooking?.version_id, cooking?.new_version_id], [by_hand.id, null]);
    assert.equal((await readRecipe(ada, recipe)).versions.length, 2);
    if (version_outcome !== null) {
      const reply = logCookingReplySchema.parse(await response.json());
      assert.equal(reply.version_outcome, version_outcome);
      assert.deepEqual(reply.cooking, cooking);
    }
  });
}

test('a version that cannot be written leaves the cooking and the current version', async (t) => {
  const { server, ada, recipe } = await start(t);
  server.database.interrupt(/^UPDATE cookings SET new_version_id/, () => {
    throw new Error('the disk is full');
  });
  const sent = cookingOf(recipe, { change_note: 'Half the salt' });
  assert.equal((await ada.api('POST', `/recipes/${recipe.id}/cookings`, sent)).status, 500);

  assert.equal((await cookingsOf(ada, recipe)).cookings[0]?.new_version_id, null);
  assert.deepEqual((await readRecipe(ada, recipe)).current_version, recipe.current_version);
});

test('cookings come in pages, the latest cooked first', async (t) => {
  const { ada, recipe } = await start(t);
  for (let number = 0; number < 52; number += 1) {
    await cook(ada, recipe, { cooked_at_ms: 1000 + (number % 3) });
  }
  const first = await cookingsOf(ada, recipe);
  const second = await cookingsOf(ada, recipe, `?cursor=${first.next_cursor}`);
  assert.deepEqual([first.cookings.length, second.cookings.length], [50, 2]);
  assert.equal(second.next_cursor, null);
  const shown = [...first.cookings, ...second.cookings];
  assert.equal(new Set(shown.map(({ id }) => id)).size, 52);
  const times = shown.map(({ cooked_at_ms }) => cooked_at_ms);
  assert.deepEqual(times, times.toSorted().toReversed());
});

test('an edit changes what it names, and makes no version', async (t) => {
  const { server, ada, recipe } = await start(t);
  const reply = await cook(ada, recipe, { next_time_note: 'More milk' });

  const edited = await edit(ada, reply, { verdict: 'fine', change_note: 'Half the salt' });

  const { cooking } = reply;
  assert.deepEqual(edited, { ...cooking, verdict: 'fine', change_note: 'Half the salt' });
  const moved = { cooked_at_ms: 0, utc_offset_mins: 60, change_note: null };
  assert.deepEqual(await edit(ada, reply, moved), { ...edited, ...moved });
  assert.equal(server.recipe_ai.asked.length, 0);
});

test('a next-time note is open until it is done or dismissed', async (t) => {
  const { ada, recipe } = await start(t);
  const note = 'More milk';
  const reply = await cook(ada, recipe, { next_time_note: note });
  const { cooking } = reply;
  assert.equal(cooking.next_time_state, 'open');
  const { cooked_at_ms, utc_offset_mins } = cooking;
  const open = [{ cooking_id: cooking.id, next_time_note: note, cooked_at_ms, utc_offset_mins }];
  const openNotes = async () => (await readRecipe(ada, recipe)).open_next_time_notes;
  assert.deepEqual(await openNotes(), open);

  const path = `/cookings/${cooking.id}/next-time-state`;
  for (const [state, notes] of [
    ['done', []],
    ['open', open],
    ['dismissed', []],
    ['dismissed', []],
  ] as const) {
    const response = await ada.api('PUT', path, { state });
    assert.deepEqual(await response.json(), { ...cooking, next_time_state: state });
    assert.deepEqual(await openNotes(), notes);
  }
  assert.equal((await edit(ada, reply, { next_time_note: note })).next_time_state, 'dismissed');
  assert.equal((await edit(ada, reply, { next_time_note: 'Less' })).next_time_state, 'open');
  assert.equal((await edit(ada, reply, { next_time_note: '' })).next_time_state, 'none');
  assert.match(await refusalOf(ada.api('PUT', path, { state: 'done' }), 409), /no note/);
  assert.match(await refusalOf(ada.api('PUT', path, { state: 'none' }), 400), /^state: /);
});

test('deleting a cooking keeps the version it made', async (t) => {
  const { ada, recipe } = await start(t);
  const { cooking } = await cook(ada, recipe, { change_note: 'Half the salt' });

  assert.equal((await ada.api('DELETE', `/cookings/${cooking.id}`)).status, 204);

  assert.match(await refusalOf(ada.api('DELETE', `/cookings/${cooking.id}`), 404), /That cooking/);
  const { times_cooked, current_version } = await readRecipe(ada, recipe);
  assert.deepEqual([times_cooked, current_version.id], [0, cooking.new_version_id]);
});

test('a cooking sent twice at once is saved once, and the AI is asked once', async (t) => {
  const { server, ada, recipe } = await start(t);
  const sent = cookingOf(recipe, { change_note: 'Half the salt' });
  slowDown(server.recipe_ai);
  const send = () => ada.api('POST', `/recipes/${recipe.id}/cookings`, sent);

  const answers = await Promise.all([send(), send()]);

  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 201]);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(server.database.all('SELECT id FROM ai_uses').length, 1);
  const { times_cooked, versions } = await readRecipe(ada, recipe);
  assert.deepEqual([times_cooked, versions.length], [1, 2]);
});
