import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { recipeListSchema, versionListSchema } from '@forkthisrecipe/shared';

import { PANCAKES } from '../testing/recipe-ports.ts';
import { start } from '../testing/cooking-server.ts';
import { readRecipe, typeRecipe } from '../testing/recipes.ts';

test('a title with a NUL is whole in the list of recipes and on the recipe', async (t) => {
  const { ada } = await start(t);
  const title = '\u0000Crêpes\u0000 "Suzette"\u0007';

  const typed = await typeRecipe(ada, { content: { ...PANCAKES, title } });

  assert.equal(typed.title, title);
  assert.equal((await readRecipe(ada, typed)).title, title);
  const response = await ada.api('GET', '/recipes');
  const { recipes } = recipeListSchema.parse(await response.json());
  assert.equal(recipes.find(({ id }) => id === typed.id)?.title, title);
});

test("a member's change summary with a NUL is read back whole", async (t) => {
  const { ada, recipe } = await start(t);
  const change_summary = 'Less\u0000 sucre, plus de crème';
  const sent = { id: randomUUID(), content: PANCAKES, change_summary };

  const added = await ada.api('POST', `/recipes/${recipe.id}/versions`, sent);

  assert.equal(added.status, 201);
  const response = await ada.api('GET', `/recipes/${recipe.id}/versions`);
  const { versions } = versionListSchema.parse(await response.json());
  assert.equal(versions[0]?.change_summary, change_summary);
  assert.equal((await readRecipe(ada, recipe)).current_version.change_summary, change_summary);
});
