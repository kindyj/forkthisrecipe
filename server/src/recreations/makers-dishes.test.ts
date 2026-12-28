import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, recreatedRecipeSchema, type NamedDish } from '@forkthisrecipe/shared';

import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { SPEND, WEB_SEARCH } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { askForDish, haveWritten, recreatedRecipe, writingsOf } from '../testing/recreations.ts';
import { startTestServer, TEST_ADMIN_EMAIL, type TestServer } from '../testing/test-server.ts';
import { RECREATION_LIMITS } from './limits.ts';

const { member_searches_per_day, site_writings_per_day } = RECREATION_LIMITS;
const MAKER = 'Example Diner';

/** A server whose AI says of every dish that it is this maker's, and whether it has to be looked up. */
async function start(
  t: TestContext,
  says: { maker_name: string | null; is_search_needed: boolean },
) {
  const server = await startTestServer();
  t.after(server.stop);
  const found = (dish: NamedDish) => ({
    ...({ kind: 'dish', dish } as const),
    ...{ is_search_needed: says.is_search_needed, spend: SPEND },
  });
  const { maker_name } = says;
  server.recipe_ai.identify = async (dish_name) => found({ dish_name, maker_name });
  server.recipe_ai.look = async () => found({ dish_name: 'Big One', maker_name });
  return { server, ada: addMember(server, 'ada@example.test') };
}

const KNOWN_TO_THE_AI = { maker_name: MAKER, is_search_needed: false };
const askedKinds = ({ recipe_ai }: TestServer) => recipe_ai.asked.map(({ kind }) => kind);

async function usesLeft(member: TestMember) {
  const allowance = await (await member.api('GET', '/ai-allowance')).json();
  return aiAllowanceSchema.parse(allowance).uses_left;
}

for (const [maker_name, is_search_needed, question] of [
  [MAKER, false, 'searching recreation'],
  [MAKER, true, 'searching recreation'],
  [null, false, 'recreation'],
  [null, true, 'searching recreation'],
] as const) {
  const whose = maker_name === null ? 'nobody’s dish' : 'a maker’s dish';
  const says = is_search_needed ? 'has to be looked up' : 'is known';
  test(`${whose} that the AI says ${says} is written with a ${question}`, async (t) => {
    const { server, ada } = await start(t, { maker_name, is_search_needed });
    const has_search = question === 'searching recreation';

    const { web_search } = await recreatedRecipe(ada, 'Big One');

    assert.deepEqual(askedKinds(server), ['dish', question]);
    assert.deepEqual(web_search, has_search ? WEB_SEARCH : null);
    assert.deepEqual(
      writingsOf(server).map((writing) => writing.has_search),
      [has_search ? 1 : 0],
    );
  });
}

test('a maker’s dish in pictures is searched for too', async (t) => {
  const { server, ada } = await start(t, KNOWN_TO_THE_AI);
  const sent = { id: randomUUID(), pictures: [jpeg()], may_recreate_dish: true };
  const response = await ada.api('POST', '/recipes/from-pictures', sent);
  assert.equal(response.status, 201);
  assert.deepEqual(recreatedRecipeSchema.parse(await response.json()).web_search, WEB_SEARCH);
  assert.deepEqual(askedKinds(server), ['pictures', 'searching recreation']);
});

test('a maker’s dish that the site has is not searched for again', async (t) => {
  const { server, ada } = await start(t, KNOWN_TO_THE_AI);
  await recreatedRecipe(ada, 'Big One');
  server.recipe_ai.asked = [];
  const eve = addMember(server, 'eve@example.test');
  assert.equal((await recreatedRecipe(eve, 'Big One')).web_search, null);
  assert.deepEqual(askedKinds(server), ['dish']);
  assert.equal(writingsOf(server).length, 1);
});

test('a maker’s dish that was not found is refused after its one search', async (t) => {
  const { server, ada } = await start(t, KNOWN_TO_THE_AI);
  server.recipe_ai.invent = async () => ({
    ...{ kind: 'unknown', web_search: null, queries_count: 1, spend: SPEND },
  });
  assert.match(await refusalOf(askForDish(ada, 'Big One'), 422), /could not be identified/);
  assert.deepEqual(askedKinds(server), ['dish', 'searching recreation']);
});

test('a member with no searches left is told so of a maker’s dish, whatever the site has left', async (t) => {
  const { server, ada } = await start(t, KNOWN_TO_THE_AI);
  haveWritten(server, { times: member_searches_per_day, has_search: 1, member_id: ada.id });
  const words = /you have had 5 looked up today.*This took one of your imports\.$/;
  assert.match(await refusalOf(askForDish(ada, 'Big One'), 429), words);
  // The AI does not say that it has to be looked up, and it is known all the same.
  haveWritten(server, { times: site_writings_per_day });
  assert.match(await refusalOf(askForDish(ada, 'Big One'), 429), words);
  assert.equal(await usesLeft(ada), 3);
  assert.deepEqual(askedKinds(server), ['dish', 'dish']);
});

test('a maker’s dish that an admin removed is written anew after a search', async (t) => {
  const { server, ada } = await start(t, KNOWN_TO_THE_AI);
  const first = await recreatedRecipe(ada, 'Big One');
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const path = `/admin/recreations/${first.recreation?.recreation_id}`;
  assert.equal((await admin.api('DELETE', path)).status, 204);
  server.recipe_ai.asked = [];

  const second = await recreatedRecipe(ada, 'Big One');

  assert.notEqual(second.id, first.id);
  assert.notEqual(second.recreation?.recreation_id, first.recreation?.recreation_id);
  assert.deepEqual(second.web_search, WEB_SEARCH);
  assert.deepEqual(askedKinds(server), ['dish', 'searching recreation']);
  assert.equal(await usesLeft(ada), 3);
});
