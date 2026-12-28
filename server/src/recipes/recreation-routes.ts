import {
  recreateDishRequestSchema,
  saveRecreationRequestSchema,
  type RecreatedRecipe,
} from '@forkthisrecipe/shared';
import { Router, type Response } from 'express';

import { signedIn } from '../auth/index.ts';
import { findRecreation } from '../recreations/index.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { dishRecreator, type Added } from './adding.ts';
import { addRecipe } from './recipes.ts';
import { answerAdded, type RecipeOptions } from './routes.ts';

/** The two ways a recreation gets into a household's box. */
export function recreationRecipeRoutes(options: RecipeOptions): Router {
  const { database, clock, countAttempt } = options;
  const recreateDish = dishRecreator(options);
  const router = Router();

  router.post(
    '/recipes/from-dish',
    signedIn(options, async (member, request, response) => {
      const sent = parseBody(recreateDishRequestSchema, request.body);
      countAttempt('recipe_import', request);
      const free = takePlace(member.id);
      try {
        answerRecreated(response, await recreateDish(member, sent));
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
      if (!kept) throw new ReplyError(404, 'There is no such recipe.');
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

/** The recipe, and what was searched for it, which this member alone is shown. */
export function answerRecreated(
  response: Response,
  { recipe, is_new, web_search = null }: Added,
): void {
  const reply: RecreatedRecipe = { ...recipe, web_search };
  answerAdded(response, { recipe: reply, is_new });
}
