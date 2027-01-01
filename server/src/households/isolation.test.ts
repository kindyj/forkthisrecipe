import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import type { Recipe } from '@forkthisrecipe/shared';

import { apiRoutes } from '../testing/app-routes.ts';
import { ADAS_ITEM, standInKroger } from '../testing/kroger.ts';
import { addMember, mailedToken, type TestMember } from '../testing/members.ts';
import { MISSED, report } from '../testing/mistake-reports.ts';
import { FINDINGS, PANCAKES } from '../testing/recipe-ports.ts';
import { jpeg } from '../testing/pictures.ts';
import { cook, importLink, PAGE_URL, typeRecipe } from '../testing/recipes.ts';
import { householdTables } from '../testing/schema-walk.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';

// One household cannot read or change another's. A feature extends this by adding, for each table,
// a row to SEEDS, and for each route that needs a member, a row to ROUTES.

/** The household under test: two members, and what the seeds recorded in it. */
interface Neighbours {
  server: TestServer;
  kroger: ReturnType<typeof standInKroger>;
  ada: TestMember;
  bob: TestMember;
  /** Ada's recipe, with one version and one cooking. */
  recipe: Recipe;
  cooking_id: string;
}

/** What the seeds wrote that no answer to another household may hold. */
const SEEDED_TEXTS = [
  'invited@example.test',
  'bobs-google-account',
  'Ada family pancakes',
  'Ada used less salt',
  'Ada wants more milk',
  'The book of Ada’s aunt',
  FINDINGS.summary,
  ADAS_ITEM.upc,
  'ada vanilla',
];

/** Puts at least one row of the neighbours' into a table. */
const SEEDS: Record<string, (neighbours: Neighbours) => Promise<unknown>> = {
  households: async ({ ada }) => ada.household_id,
  members: async ({ bob }) => bob.id,
  sessions: async ({ bob }) => bob.token,
  google_identities: async ({ server, bob }) =>
    server.database.run("INSERT INTO google_identities VALUES ('bobs-google-account', ?)", bob.id),
  password_resets: ({ server, ada }) =>
    server.api('POST', '/password-reset', { body: { email: ada.email } }),
  invitations: ({ ada }) =>
    ada.api('POST', '/household/invitations', { email: 'invited@example.test' }),
  // `startNeighbours` adds a recipe, its version and its cooking, since the paths in ROUTES name them.
  // A second one, since only a recipe read from pictures says where it is from.
  recipes: ({ ada }) =>
    ada.api('POST', '/recipes/from-pictures', {
      ...{ id: randomUUID(), pictures: [jpeg()], where_from: 'The book of Ada’s aunt' },
    }),
  recipe_versions: async ({ recipe }) => recipe.current_version.id,
  cookings: async ({ cooking_id }) => cooking_id,
  version_checks: ({ ada, recipe }) =>
    ada.api('POST', `/recipes/${recipe.id}/versions/${recipe.current_version.id}/check`),
  mistake_reports: async ({ ada }) =>
    report(ada, await importLink(ada), { ...MISSED, ingredient_name: 'ada vanilla' }),
  kroger_trips: ({ ada, recipe }) => ada.api('POST', '/kroger/trips', krogerTripTo(recipe)),
};

const krogerTripTo = ({ id }: Recipe) => ({
  recipe_id: id,
  items: [ADAS_ITEM],
  returns_to: 'website',
});

/** What somebody who knows every id of the neighbours' sends, to see whether it reaches theirs. */
const EVES_CONTENT = { ...PANCAKES, title: 'Eve was here' };
const eves_version = { id: randomUUID(), content: EVES_CONTENT, change_summary: 'Mine now' };
const eves_cooking = { cooked_at_ms: 1, utc_offset_mins: 0, verdict: 'never_again' };

interface RouteCase {
  method: string;
  path: string;
  body?: (neighbours: Neighbours) => unknown;
  /** What a member of another household gets: their own household's answer, or a refusal. */
  status: number;
}

const ROUTES: RouteCase[] = [
  { method: 'POST', path: '/sign-out', status: 204 },
  { method: 'DELETE', path: '/account', status: 204 },
  { method: 'GET', path: '/household', status: 200 },
  {
    method: 'POST',
    path: '/household/invitations',
    body: ({ ada }) => ({ email: 'eve-friend@example.test', household_id: ada.household_id }),
    status: 204,
  },
  { method: 'POST', path: '/household/leave', status: 409 },
  { method: 'DELETE', path: '/household/members/:bob_id', status: 404 },
  {
    method: 'POST',
    path: '/invitations/accept',
    body: ({ server }) => ({
      token: mailedToken(server, 'invited@example.test'),
      is_household_deletion_confirmed: true,
    }),
    status: 403,
  },
  { method: 'GET', path: '/recipes', status: 200 },
  {
    method: 'POST',
    path: '/recipes',
    // The id is a recipe's of the neighbours, and means nothing in another household.
    body: ({ recipe }) => ({ id: recipe.id, content: EVES_CONTENT }),
    status: 201,
  },
  {
    method: 'POST',
    path: '/recipes/import',
    body: ({ recipe }) => ({ id: recipe.id, url: PAGE_URL }),
    status: 201,
  },
  {
    method: 'POST',
    path: '/recipes/from-text',
    body: ({ recipe }) => ({ id: recipe.id, text: 'Mix and fry.' }),
    status: 201,
  },
  {
    method: 'POST',
    path: '/recipes/from-pictures',
    body: ({ recipe }) => ({ id: recipe.id, pictures: [jpeg()] }),
    status: 201,
  },
  {
    method: 'POST',
    path: '/recipes/from-dish',
    body: ({ recipe }) => ({ id: recipe.id, dish_text: 'Omelette' }),
    status: 201,
  },
  {
    method: 'POST',
    path: '/recipes/from-recreation',
    // A recipe's id is no recreation's.
    body: ({ recipe }) => ({ id: recipe.id, recreation_id: recipe.id }),
    status: 404,
  },
  { method: 'GET', path: '/recipes/:recipe_id', status: 404 },
  { method: 'DELETE', path: '/recipes/:recipe_id', status: 404 },
  { method: 'GET', path: '/recipes/:recipe_id/versions', status: 404 },
  { method: 'GET', path: '/recipes/:recipe_id/versions/:version_id', status: 404 },
  { method: 'POST', path: '/recipes/:recipe_id/versions/:version_id/check', status: 404 },
  {
    method: 'POST',
    path: '/recipes/:recipe_id/versions',
    body: ({ recipe }) => ({ ...eves_version, made_from_version_id: recipe.current_version.id }),
    status: 404,
  },
  {
    method: 'PUT',
    path: '/recipes/:recipe_id/current-version',
    body: ({ recipe }) => ({ version_id: recipe.current_version.id }),
    status: 404,
  },
  { method: 'GET', path: '/recipes/:recipe_id/cookings', status: 404 },
  {
    method: 'POST',
    path: '/recipes/:recipe_id/cookings',
    body: ({ recipe }) => ({
      ...eves_cooking,
      id: randomUUID(),
      version_id: recipe.current_version.id,
    }),
    status: 404,
  },
  {
    method: 'PATCH',
    path: '/cookings/:cooking_id',
    body: () => ({ verdict: 'never_again', next_time_note: null }),
    status: 404,
  },
  { method: 'DELETE', path: '/cookings/:cooking_id', status: 404 },
  {
    method: 'PUT',
    path: '/cookings/:cooking_id/next-time-state',
    body: () => ({ state: 'done' }),
    status: 404,
  },
  {
    method: 'POST',
    path: '/recipes/:recipe_id/mistake-reports',
    body: () => ({ id: randomUUID(), mistake: MISSED }),
    status: 404,
  },
  { method: 'GET', path: '/kroger/setup', status: 200 },
  {
    method: 'POST',
    path: '/kroger/stores',
    body: () => ({ zip_code: '45501' }),
    status: 200,
  },
  {
    method: 'POST',
    path: '/recipes/:recipe_id/versions/:version_id/kroger-products',
    status: 404,
  },
  {
    method: 'POST',
    path: '/kroger/trips',
    body: ({ recipe }) => krogerTripTo(recipe),
    status: 404,
  },
  {
    method: 'POST',
    path: '/kroger/trips/finish',
    // Ada's own trip, which in another household is nobody's.
    body: ({ kroger }) => ({ state: kroger.states.at(-1), code: 'a-code' }),
    status: 200,
  },
  { method: 'GET', path: '/ai-allowance', status: 200 },
  { method: 'GET', path: '/admin/recreations', status: 403 },
  { method: 'DELETE', path: '/admin/recreations/:recipe_id', status: 403 },
  { method: 'GET', path: '/admin/hidden-sources', status: 403 },
  { method: 'POST', path: '/admin/hidden-sources/:recipe_id/restore', status: 403 },
  { method: 'GET', path: '/admin/beta-testers', status: 403 },
  {
    method: 'PUT',
    path: '/admin/beta-testers',
    body: () => ({ email: 'invited@example.test' }),
    status: 403,
  },
  {
    method: 'DELETE',
    path: '/admin/beta-testers',
    body: () => ({ email: 'invited@example.test' }),
    status: 403,
  },
];

async function startNeighbours(t: TestContext): Promise<Neighbours> {
  const kroger = standInKroger();
  const server = await startTestServer({ kroger });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const recipe = await typeRecipe(ada, { content: { ...PANCAKES, title: 'Ada family pancakes' } });
  const notes = { change_note: 'Ada used less salt', next_time_note: 'Ada wants more milk' };
  const { cooking } = await cook(ada, recipe, notes);
  const neighbours = { server, kroger, ada, bob, recipe, cooking_id: cooking.id };
  for (const seed of Object.values(SEEDS)) await seed(neighbours);
  return neighbours;
}

/** Every row of one household, by table. */
function rowsOf({ database }: TestServer, household_id: string) {
  const ownerColumn = (table: string) => {
    if (table === 'households') return 'id';
    const columns = database.all('SELECT name FROM pragma_table_info(?)', table);
    const names = columns.map(({ name }) => name);
    return names.includes('household_id') ? 'household_id' : 'member_id';
  };
  return Object.fromEntries(
    householdTables(database).map((table) => {
      const column = ownerColumn(table);
      const owner =
        column === 'member_id' ? '(SELECT id FROM members WHERE household_id = ?)' : '(?)';
      return [
        table,
        database.all(`SELECT * FROM ${table} WHERE ${column} IN ${owner}`, household_id),
      ];
    }),
  );
}

test('the neighbours have a row in every table that holds household data', async (t) => {
  const { server, ada } = await startNeighbours(t);
  for (const [table, rows] of Object.entries(rowsOf(server, ada.household_id))) {
    assert.ok(rows.length > 0, `add ${table} to SEEDS`);
  }
});

/** A path from ROUTES with the neighbours' ids in place of their names. */
function filledPath(path: string, { bob, recipe, cooking_id }: Neighbours) {
  return path
    .replace(':bob_id', bob.id)
    .replace(':recipe_id', recipe.id)
    .replace(':version_id', recipe.current_version.id)
    .replace(':cooking_id', cooking_id);
}

for (const { method, path, body, status } of ROUTES) {
  test(`${method} ${path}: one household cannot read or change another's`, async (t) => {
    const neighbours = await startNeighbours(t);
    const { server, ada, bob } = neighbours;
    const eve = addMember(server, 'eve@example.test');
    const target = filledPath(path, neighbours);
    const before = rowsOf(server, ada.household_id);

    const unsigned = await server.api(method, target, { body: body?.(neighbours) });
    assert.equal(unsigned.status, 401);
    const response = await eve.api(method, target, body?.(neighbours));

    assert.equal(response.status, status);
    const reply = await response.text();
    const { household_id } = ada;
    for (const secret of [household_id, ada.id, ada.email, bob.id, bob.email, ...SEEDED_TEXTS]) {
      assert.ok(!reply.includes(secret), reply);
    }
    assert.deepEqual(rowsOf(server, ada.household_id), before);
  });
}

for (const { method, path, body } of ROUTES) {
  test(`${method} ${path}: the answer says no-store, signed in or out`, async (t) => {
    const neighbours = await startNeighbours(t);
    const { server, ada } = neighbours;
    const target = filledPath(path, neighbours);

    const unsigned = await server.api(method, target, { body: body?.(neighbours) });
    assert.equal(unsigned.status, 401);
    assert.equal(unsigned.headers.get('cache-control'), 'no-store');

    const signed = await ada.api(method, target, body?.(neighbours));
    assert.notEqual(signed.status, 401);
    assert.equal(signed.headers.get('cache-control'), 'no-store');
  });
}

test("a member's own recipe takes no version of another household's", async (t) => {
  const { server, ada, recipe } = await startNeighbours(t);
  const eve = addMember(server, 'eve@example.test');
  const own = await typeRecipe(eve);
  const version_id = recipe.current_version.id;
  const households = [ada.household_id, eve.household_id];
  const before = households.map((household_id) => rowsOf(server, household_id));

  for (const [method, path, body] of [
    ['PUT', 'current-version', { version_id }],
    ['POST', 'cookings', { ...eves_cooking, id: randomUUID(), version_id }],
    ['POST', 'versions', { ...eves_version, made_from_version_id: version_id }],
  ] as const) {
    const response = await eve.api(method, `/recipes/${own.id}/${path}`, body);
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), {
      error: 'That version is not in your recipe box.',
    });
  }

  assert.deepEqual(
    households.map((household_id) => rowsOf(server, household_id)),
    before,
  );
});

test('every route that needs a member is in ROUTES', async (t) => {
  const { server } = await startNeighbours(t);
  // The two name the same parameter differently.
  const named = (method: string, path: string) => `${method} ${path.replaceAll(/:\w+/g, ':id')}`;
  const listed = new Set(ROUTES.map(({ method, path }) => named(method, path)));

  const signed_in = [];
  for (const { method, path } of apiRoutes(server.app)) {
    const { status } = await server.api(method, path);
    if (status === 401) signed_in.push(named(method, path));
  }

  assert.deepEqual(new Set(signed_in), listed);
});
