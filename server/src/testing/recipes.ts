import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import {
  logCookingReplySchema,
  recipeSchema,
  type Recipe,
  type RecipeContentInput,
} from '@forkthisrecipe/shared';

import type { TestMember } from './members.ts';
import { PANCAKES } from './recipe-ports.ts';

export const VIDEO_URL = 'https://www.youtube.com/watch?v=abcdefghijk';
export const PAGE_URL = 'https://blog.example.com/pancakes';

/** Adds a recipe by hand, through the route. */
export async function typeRecipe(
  member: TestMember,
  { id = randomUUID(), content = PANCAKES }: { id?: string; content?: RecipeContentInput } = {},
): Promise<Recipe> {
  const response = await member.api('POST', '/recipes', { id, content });
  assert.equal(response.status, 201);
  return recipeSchema.parse(await response.json());
}

export async function importLink(member: TestMember, url = VIDEO_URL): Promise<Recipe> {
  const response = await member.api('POST', '/recipes/import', { id: randomUUID(), url });
  assert.ok([200, 201].includes(response.status), `import answered ${response.status}`);
  return recipeSchema.parse(await response.json());
}

export async function readRecipe(member: TestMember, { id }: { id: string }): Promise<Recipe> {
  const response = await member.api('GET', `/recipes/${id}`);
  assert.equal(response.status, 200);
  return recipeSchema.parse(await response.json());
}

/** A request to log a cooking of a recipe's current version, half an hour after 1970 began. */
export function cookingOf(recipe: Recipe, fields: object = {}) {
  return {
    id: randomUUID(),
    version_id: recipe.current_version.id,
    cooked_at_ms: 1_800_000,
    utc_offset_mins: -300,
    verdict: 'make_again',
    ...fields,
  };
}

export async function cook(member: TestMember, recipe: Recipe, fields: object = {}) {
  const path = `/recipes/${recipe.id}/cookings`;
  const response = await member.api('POST', path, cookingOf(recipe, fields));
  assert.equal(response.status, 201);
  return logCookingReplySchema.parse(await response.json());
}

/** The sentence an answer refuses with, after checking its status. */
export async function refusalOf(answer: Promise<Response>, status: number): Promise<string> {
  const response = await answer;
  assert.equal(response.status, status);
  const { error } = (await response.json()) as { error: string };
  return error;
}
