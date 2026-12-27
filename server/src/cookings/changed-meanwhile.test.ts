import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { logCookingReplySchema } from '@forkthisrecipe/shared';

import { cookingsOf, start } from '../testing/cooking-server.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { cookingOf, readRecipe, refusalOf } from '../testing/recipes.ts';

const NOT_IN_BOX = 'That cooking is not in your recipe box.';
const findsNothing = async () => ({ kind: 'no_change' as const, spend: SPEND });
const fails = async () => {
  throw new Error('it answered 500');
};

for (const { does, revise } of [
  { does: 'finds nothing to change', revise: findsNothing },
  { does: 'fails', revise: fails },
]) {
  test(`a cooking deleted while the AI works, and the AI ${does}`, async (t) => {
    const { server, ada, recipe } = await start(t);
    const sent = cookingOf(recipe, { change_note: 'Half the salt' });
    server.recipe_ai.revise = async () => {
      await ada.api('DELETE', `/cookings/${sent.id}`);
      return revise();
    };

    const answer = ada.api('POST', `/recipes/${recipe.id}/cookings`, sent);

    assert.equal(await refusalOf(answer, 404), NOT_IN_BOX);
    assert.deepEqual((await cookingsOf(ada, recipe)).cookings, []);
    assert.equal((await readRecipe(ada, recipe)).versions.length, 1);
  });
}

for (const { does, revise, status, version_outcome } of [
  { does: 'writes a version', revise: null, status: 404, version_outcome: null },
  {
    does: 'finds nothing to change',
    revise: findsNothing,
    status: 201,
    version_outcome: 'no_change_found',
  },
  { does: 'fails', revise: fails, status: 201, version_outcome: 'ai_failed' },
]) {
  test(`a cooking put back with another version while the AI works, and the AI ${does}`, async (t) => {
    const { server, ada, recipe } = await start(t);
    const { content } = recipe.current_version;
    const by_hand = { id: randomUUID(), content, change_summary: 'Again' };
    await ada.api('POST', `/recipes/${recipe.id}/versions`, by_hand);
    const path = `/recipes/${recipe.id}/cookings`;
    const sent = cookingOf(recipe, { change_note: 'Half the salt' });
    const answer = revise ?? server.recipe_ai.revise;
    server.recipe_ai.revise = async (...asked) => {
      await ada.api('DELETE', `/cookings/${sent.id}`);
      await ada.api('POST', path, { ...sent, version_id: by_hand.id, change_note: null });
      return answer(...asked);
    };

    const response = await ada.api('POST', path, sent);

    assert.equal(response.status, status);
    const [cooking] = (await cookingsOf(ada, recipe)).cookings;
    assert.deepEqual([cooking?.version_id, cooking?.new_version_id], [by_hand.id, null]);
    assert.equal((await readRecipe(ada, recipe)).versions.length, 2);
    const body: unknown = await response.json();
    if (version_outcome === null) {
      assert.deepEqual(body, { error: NOT_IN_BOX });
    } else {
      const reply = logCookingReplySchema.parse(body);
      assert.equal(reply.version_outcome, version_outcome);
      assert.deepEqual(reply.cooking, cooking);
    }
  });
}
