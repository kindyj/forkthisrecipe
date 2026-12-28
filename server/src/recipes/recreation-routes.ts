import {
  recreateDishRequestSchema,
  saveRecreationRequestSchema,
  type RecreatedRecipe,
} from '@forkthisrecipe/shared';
import { Router } from 'express';

import { signedIn } from '../auth/index.ts';
import { findRecreation, recreationPlaces } from '../recreations/index.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { dishRecreator } from './adding.ts';
import { addRecipe } from './recipes.ts';
import { answerAdded, type RecipeOptions } from './routes.ts';

/** The two ways a recreation gets into a household's box. */
export function recreationRecipeRoutes(options: RecipeOptions): Router {
  const { database, clock, countAttempt } = options;
  const recreateDish = dishRecreator(options);
  const takePlace = recreationPlaces();
  const router = Router();

  router.post(
    '/recipes/from-dish',
    signedIn(options, async (member, request, response) => {
      const sent = parseBody(recreateDishRequestSchema, request.body);
      countAttempt('recipe_import', request);
      const free = takePlace(member.id);
      try {
        const { recipe, is_new, web_search = null } = await recreateDish(member, sent);
        const reply: RecreatedRecipe = { ...recipe, web_search };
        response.status(is_new ? 201 : 200).json(reply);
      } finally {
        free();
      }
    }),
  );

  /** Saves the recreation of a public page, which is there already and so costs no use. */
  router.post(
    '/recipes/from-recreation',
    signedIn(options, (member, request, response) => {
      const { id, recreation_id } = parseBody(saveRecreationRequestSchema, request.body);
      const kept = findRecreation(database, recreation_id);
      if (!kept || kept.is_removed) throw new ReplyError(404, 'There is no such recipe.');
      const adding = { member, now_ms: clock.now().getTime() };
      const origin = { kind: 'recreation' as const, recreation_id };
      const { content } = kept;
      answerAdded(
        response,
        addRecipe(database, adding, { id, content, made_by: 'import', origin }),
      );
    }),
  );

  return router;
}
