import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { recreatedRecipeSchema, type RecreatedRecipe } from '@forkthisrecipe/shared';

import type { TestMember } from './members.ts';
import type { TestServer } from './test-server.ts';

export const askForDish = (member: TestMember, dish_text: string, id = randomUUID()) =>
  member.api('POST', '/recipes/from-dish', { id, dish_text });

/** Asks for a dish by name and gives the recipe that was added. */
export async function recreatedRecipe(
  member: TestMember,
  dish_text: string,
): Promise<RecreatedRecipe> {
  const response = await askForDish(member, dish_text);
  assert.equal(response.status, 201);
  return recreatedRecipeSchema.parse(await response.json());
}

/** Asks for a dish by name and gives the id of the recreation the site keeps. */
export async function recreate(member: TestMember, dish_text: string): Promise<string> {
  const { recreation } = await recreatedRecipe(member, dish_text);
  assert.ok(recreation);
  return recreation.recreation_id;
}

/** Has the AI say of every dish that it has to be looked up. */
export function needSearches({ recipe_ai }: TestServer) {
  const { identify } = recipe_ai;
  recipe_ai.identify = async (dish_text) => ({
    ...(await identify(dish_text)),
    is_search_needed: true,
  });
}

/** Puts dishes of today in the database, as other members would have made them. */
export function haveWritten(
  { database, clock }: TestServer,
  written: {
    times: number;
    has_search?: number;
    queries_count?: number | null;
    member_id?: string;
  },
) {
  const { times, has_search = 0, queries_count = 0, member_id = null } = written;
  for (let made = 0; made < times; made += 1) {
    database.run(
      `INSERT INTO recreation_writings (id, member_id, has_search, queries_count, asked_at_ms)
       VALUES (?, ?, ?, ?, ?)`,
      ...[`${times}-${has_search}-${made}`, member_id, has_search, queries_count],
      clock.now().getTime(),
    );
  }
}

/** The dishes that count for the limits. */
export const writingsOf = ({ database }: TestServer) =>
  database
    .all('SELECT member_id, has_search, queries_count FROM recreation_writings')
    .map((row) => ({ ...row }));
