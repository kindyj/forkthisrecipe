import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { krogerTripEndSchema, krogerTripSchema, type KrogerTripEnd } from '@forkthisrecipe/shared';

import { ADAS_ITEM, standInKroger } from './kroger.ts';
import { addMember, type TestMember } from './members.ts';
import { typeRecipe } from './recipes.ts';
import { startTestServer, type TestServer } from './test-server.ts';

export const TEN_MINUTES_MS = 10 * 60 * 1000;
export const KROGER_CODE = 'a-code-from-kroger';

/** A server with Kroger set up, and Ada with a recipe. */
export async function startWithKroger(t: TestContext) {
  const kroger = standInKroger();
  const server = await startTestServer({ kroger });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const recipe = await typeRecipe(ada);
  return { kroger, server, ada, recipe_id: recipe.id };
}

/** Asks for a trip to Kroger of one item, unless the fields say otherwise. */
export const askForTrip = (member: TestMember, recipe_id: string, fields: object = {}) =>
  member.api('POST', '/kroger/trips', {
    ...{ recipe_id, items: [ADAS_ITEM], returns_to: 'website' },
    ...fields,
  });

/** Starts a trip, and gives what the address of Kroger's page holds. */
export async function leaveForKroger(member: TestMember, recipe_id: string, fields?: object) {
  const response = await askForTrip(member, recipe_id, fields);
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

/** Finishes a trip, as the page Kroger's answer is brought to does for whoever is signed in. */
export async function finishTrip(
  member: TestMember,
  brought: { state: string; code?: string; error?: string },
): Promise<KrogerTripEnd> {
  const response = await member.api('POST', '/kroger/trips/finish', brought);
  assert.equal(response.status, 200);
  return krogerTripEndSchema.parse(await response.json());
}

export const tripsIn = ({ database }: TestServer) =>
  database.all('SELECT * FROM kroger_trips').map((row) => ({ ...row }));
