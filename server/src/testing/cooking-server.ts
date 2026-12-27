import type { TestContext } from 'node:test';

import { cookingListSchema } from '@forkthisrecipe/shared';

import { addMember, type TestMember } from './members.ts';
import { typeRecipe } from './recipes.ts';
import { startTestServer } from './test-server.ts';

/** A test server with one member and one recipe in their box, stopped when the test ends. */
export async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  return { server, ada, recipe: await typeRecipe(ada) };
}

export async function cookingsOf(member: TestMember, { id }: { id: string }, query = '') {
  const response = await member.api('GET', `/recipes/${id}/cookings${query}`);
  return cookingListSchema.parse(await response.json());
}
