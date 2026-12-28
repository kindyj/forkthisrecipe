import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { aiAllowanceSchema, recipeSchema, recreationSchema } from '@forkthisrecipe/shared';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { addMember } from '../testing/members.ts';
import { readRecipe, refusalOf } from '../testing/recipes.ts';
import { askForDish, recreate, recreatedRecipe } from '../testing/recreations.ts';
import { startTestServer, TEST_ADMIN_EMAIL } from '../testing/test-server.ts';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const eve = addMember(server, 'eve@example.test');
  const recipe = await recreatedRecipe(ada, 'Omelette');
  const recreation_id = recipe.recreation?.recreation_id ?? assert.fail();
  return { server, ada, eve, recipe, recreation_id };
}

test('anybody can open a recreation, which says what it is modelled on and nothing else', async (t) => {
  const { server, recipe, recreation_id } = await start(t);
  const response = await server.api('GET', `/recreations/${recreation_id}`);
  assert.equal(response.status, 200);
  assert.deepEqual(recreationSchema.strict().parse(await response.json()), {
    ...{ recreation_id, dish_name: 'Omelette', maker_name: null },
    content: recipe.current_version.content,
  });
});

test('the database does not say which member a recreation was written for', async (t) => {
  const { server } = await start(t);
  const columns = server.database.all("SELECT name FROM pragma_table_info('recreations')");
  assert.deepEqual(
    columns.map(({ name }) => name),
    ['id', 'maker_name', 'dish_name', 'content', 'is_removed', 'created_at_ms'],
  );
});

test('there is no page for an id that is no recreation, and nobody can try many', async (t) => {
  const { server, recipe } = await start(t);
  for (const id of [recipe.id, randomUUID(), 'x']) {
    const refusal = await refusalOf(server.api('GET', `/recreations/${id}`), 404);
    assert.equal(refusal, 'There is no such recipe.');
  }
  const { max_attempts } = ATTEMPT_LIMITS.source;
  for (let made = 3; made < max_attempts; made += 1) await server.api('GET', '/recreations/x');
  assert.match(await refusalOf(server.api('GET', '/recreations/x'), 429), /^Too many attempts/);
});

test('a member saves a recreation from its page with no use and no question to the AI', async (t) => {
  const { server, eve, recipe, recreation_id } = await start(t);
  server.recipe_ai.asked = [];
  const save = (id = randomUUID()) =>
    eve.api('POST', '/recipes/from-recreation', { id, recreation_id });

  const saved = await save();

  assert.equal(saved.status, 201);
  const copy = recipeSchema.parse(await saved.json());
  assert.deepEqual(copy.recreation, recipe.recreation);
  assert.deepEqual(copy.current_version.content, recipe.current_version.content);
  assert.deepEqual(server.recipe_ai.asked, []);
  const allowance = await (await eve.api('GET', '/ai-allowance')).json();
  assert.equal(aiAllowanceSchema.parse(allowance).uses_left, 5);
  // Once more gives the copy the household has.
  const again = await save();
  assert.equal(again.status, 200);
  assert.equal(recipeSchema.parse(await again.json()).id, copy.id);
});

test('an admin removes a recreation: its page goes, the copies stay, and the dish can be written anew', async (t) => {
  const { server, ada, eve, recipe, recreation_id } = await start(t);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const path = `/admin/recreations/${recreation_id}`;

  assert.equal((await admin.api('DELETE', path)).status, 204);

  await refusalOf(server.api('GET', `/recreations/${recreation_id}`), 404);
  const save = eve.api('POST', '/recipes/from-recreation', { id: randomUUID(), recreation_id });
  await refusalOf(save, 404);
  const copy = await readRecipe(ada, recipe);
  assert.equal(copy.recreation?.is_removed, true);
  assert.equal(copy.recreation?.dish_name, 'Omelette');
  assert.deepEqual(copy.current_version, recipe.current_version);
  // The site itself keeps nothing of the recipe.
  const kept = server.database.get('SELECT * FROM recreations WHERE id = ?', recreation_id);
  assert.deepEqual([kept?.content, kept?.is_removed], [null, 1]);

  const anew = await recreate(eve, 'Omelette');
  assert.notEqual(anew, recreation_id);
  // Removing the old one again leaves the new one be.
  assert.equal((await admin.api('DELETE', path)).status, 204);
  assert.equal((await server.api('GET', `/recreations/${anew}`)).status, 200);
});

test('nobody else can remove one, and an admin is told when there is none', async (t) => {
  const { server, ada, recreation_id } = await start(t);
  const path = `/admin/recreations/${recreation_id}`;
  assert.equal(await refusalOf(ada.api('DELETE', path), 403), 'Only an admin can do that.');
  assert.equal((await server.api('GET', `/recreations/${recreation_id}`)).status, 200);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  await refusalOf(admin.api('DELETE', `/admin/recreations/${randomUUID()}`), 404);
});

test('a removal request, which anybody can send, does not reach a recreation', async (t) => {
  const { server, recreation_id } = await start(t);
  for (const address of [
    `https://site.example.test/recreations/${recreation_id}`,
    `https://site.example.test/r/${recreation_id}`,
  ]) {
    const body = { address, reason: 'No.' };
    await refusalOf(server.api('POST', '/removal-requests', { body }), 404);
  }
  assert.equal((await server.api('GET', `/recreations/${recreation_id}`)).status, 200);
});

test('a household that has the dish and asks again after a removal gets the new one beside it', async (t) => {
  const { server, ada, recipe, recreation_id } = await start(t);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  await admin.api('DELETE', `/admin/recreations/${recreation_id}`);
  const response = await askForDish(ada, 'Omelette');
  assert.equal(response.status, 201);
  assert.notEqual(recipeSchema.parse(await response.json()).id, recipe.id);
});
