import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { recreatedRecipeSchema, type RecreatedRecipe } from '@forkthisrecipe/shared';

import type { TestMember } from './members.ts';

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
