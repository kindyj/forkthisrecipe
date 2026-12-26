import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { readRecipe, typeRecipe } from '../testing/recipes.ts';
import { startTestServer } from '../testing/test-server.ts';

const [recipe_id, second_id, third_id] = [randomUUID(), randomUUID(), randomUUID()];

/** A recipe of three versions, the last two under ids that the other household uses too. */
async function fillBox(member: TestMember, name: string) {
  const content = (number: number) => ({ ...PANCAKES, title: `${name} ${number}` });
  const recipe = await typeRecipe(member, { id: recipe_id, content: content(1) });
  for (const [index, id] of [second_id, third_id].entries()) {
    const body = { id, content: content(index + 2), change_summary: 'Changed' };
    const response = await member.api('POST', `/recipes/${recipe_id}/versions`, body);
    assert.equal(response.status, 201);
  }
  return recipe;
}

test('making a version current leaves a household with the same ids as it was', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const ada = addMember(server, 'ada@example.test');
  const eve = addMember(server, 'eve@example.test');
  const adas = await fillBox(ada, 'Ada');
  const eves = await fillBox(eve, 'Eve');

  const path = `/recipes/${recipe_id}/current-version`;
  assert.equal((await ada.api('PUT', path, { version_id: second_id })).status, 200);

  const currentOf = async (member: TestMember, recipe: { id: string }) => {
    const { current_version } = await readRecipe(member, recipe);
    return [current_version.id, current_version.content.title];
  };
  assert.deepEqual(await currentOf(ada, adas), [second_id, 'Ada 2']);
  assert.deepEqual(await currentOf(eve, eves), [third_id, 'Eve 3']);
});
