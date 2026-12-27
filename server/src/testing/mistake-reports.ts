import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import {
  reportMistakeReplySchema,
  sourceSchema,
  type Ingredient,
  type Mistake,
  type Recipe,
  type RecipeContent,
} from '@forkthisrecipe/shared';

import type { AllowanceLimits } from '../allowance/index.ts';
import { addMember, type TestMember } from './members.ts';
import { PANCAKES, SPEND } from './recipe-ports.ts';
import { importLink, VIDEO_URL } from './recipes.ts';
import { startTestServer, TEST_LIMITS, type TestServer } from './test-server.ts';

/** What the first reading of the pancakes missed, and what it got wrong. */
export const MISSED = {
  kind: 'missed_ingredient',
  ingredient_name: 'eggs',
  quantity_text: '2',
} satisfies Mistake;
export const WRONG = {
  kind: 'wrong_amount',
  ingredient_name: 'flour',
  read_quantity_text: '200 g',
  quantity_text: '300 g',
} satisfies Mistake;

export const line = (quantity_text: string, name: string, note: string | null = null) => ({
  quantity_text,
  name,
  note,
});
export const withLines = (...ingredients: Ingredient[]): RecipeContent => ({
  ...PANCAKES,
  ingredients,
});
export const [FLOUR, SALT] = [line('200 g', 'flour'), line('', 'salt')];
export const EGGS = line('2', 'eggs');

/** What the AI gives when it reads an original from now on. */
export function rereadAs({ recipe_ai }: TestServer, content: RecipeContent): void {
  recipe_ai.read = async () => ({ kind: 'recipe', content, spend: SPEND });
}

/** Ada has the pancakes from a video, and the AI will read the same in it again. */
export async function startWithImport(
  t: TestContext,
  limits: Partial<AllowanceLimits> = {},
  url = VIDEO_URL,
) {
  const server = await startTestServer({}, { allowance_limits: { ...TEST_LIMITS, ...limits } });
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const recipe = await importLink(ada, url);
  server.recipe_ai.asked.length = 0;
  server.database.run('DELETE FROM ai_uses');
  return { server, ada, recipe };
}

export const send = (
  member: TestMember,
  { id: recipe_id }: Pick<Recipe, 'id'>,
  mistake: Mistake,
  id: string = randomUUID(),
) => member.api('POST', `/recipes/${recipe_id}/mistake-reports`, { id, mistake });

export async function report(...sending: Parameters<typeof send>) {
  const response = await send(...sending);
  assert.ok([200, 201].includes(response.status), `reporting answered ${response.status}`);
  return reportMistakeReplySchema.parse(await response.json());
}

/** The ingredients of a recipe's source, as its public page has them. */
export async function sharedLines(server: TestServer, { source }: Recipe) {
  const response = await server.api('GET', `/sources/${source?.source_id}`);
  return sourceSchema.parse(await response.json()).content.ingredients;
}

export const usesIn = ({ database }: TestServer) =>
  database
    .all('SELECT kind, tier, is_site_only FROM ai_uses ORDER BY used_at_ms')
    .map((row) => ({ ...row }));
