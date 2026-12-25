import {
  editCookingRequestSchema,
  logCookingRequestSchema,
  nextTimeStateRequestSchema,
} from '@forkthisrecipe/shared';
import { Router } from 'express';

import type { AllowanceOptions } from '../allowance/index.ts';
import { signedIn, type CountAttempt } from '../auth/index.ts';
import type { Ports } from '../ports/index.ts';
import { sentCursor } from '../pages.ts';
import { hasRecipe, recipeNotFound } from '../recipes/index.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import {
  cookingNotFound,
  getCooking,
  listCookings,
  stateOfNewNote,
  updateCooking,
} from './cookings.ts';
import { logCooking } from './logging.ts';

interface CookingOptions extends Ports, AllowanceOptions {
  countAttempt: CountAttempt;
}

export function cookingRoutes(options: CookingOptions): Router {
  const { database, countAttempt } = options;
  const router = Router();

  router.get(
    '/recipes/:recipe_id/cookings',
    signedIn(options, ({ household_id }, request, response) => {
      const key = { household_id, recipe_id: String(request.params.recipe_id) };
      const cursor = sentCursor(request);
      if (!hasRecipe(database, key)) throw recipeNotFound();
      response.json(listCookings(database, key, cursor));
    }),
  );

  router.post(
    '/recipes/:recipe_id/cookings',
    signedIn(options, async (member, request, response) => {
      const recipe_id = String(request.params.recipe_id);
      const sent = parseBody(logCookingRequestSchema, request.body);
      const countRewrite = () => countAttempt('cooking_rewrite', request);
      const { reply, is_new } = await logCooking(
        { ...options, countRewrite },
        { member, recipe_id, sent },
      );
      response.status(is_new ? 201 : 200).json(reply);
    }),
  );

  router.patch(
    '/cookings/:cooking_id',
    signedIn(options, ({ household_id }, request, response) => {
      const cooking_id = String(request.params.cooking_id);
      const sent = parseBody(editCookingRequestSchema, request.body);
      const cooking = getCooking(database, household_id, cooking_id);
      const { next_time_note = cooking.next_time_note } = sent;
      // A note that says something else has not been tried yet.
      const next_time_state =
        next_time_note === cooking.next_time_note
          ? cooking.next_time_state
          : stateOfNewNote(next_time_note);
      updateCooking(database, household_id, {
        ...cooking,
        cooked_at_ms: sent.cooked_at_ms ?? cooking.cooked_at_ms,
        utc_offset_mins: sent.utc_offset_mins ?? cooking.utc_offset_mins,
        verdict: sent.verdict ?? cooking.verdict,
        change_note: sent.change_note === undefined ? cooking.change_note : sent.change_note,
        next_time_note,
        next_time_state,
      });
      response.json(getCooking(database, household_id, cooking_id));
    }),
  );

  router.delete(
    '/cookings/:cooking_id',
    signedIn(options, ({ household_id }, request, response) => {
      const { changed_rows } = database.run(
        'DELETE FROM cookings WHERE household_id = ? AND id = ?',
        ...[household_id, String(request.params.cooking_id)],
      );
      if (changed_rows === 0) throw cookingNotFound();
      response.status(204).end();
    }),
  );

  router.put(
    '/cookings/:cooking_id/next-time-state',
    signedIn(options, ({ household_id }, request, response) => {
      const cooking_id = String(request.params.cooking_id);
      const { state } = parseBody(nextTimeStateRequestSchema, request.body);
      const cooking = getCooking(database, household_id, cooking_id);
      if (cooking.next_time_state === 'none') {
        throw new ReplyError(409, 'That cooking has no note for next time.');
      }
      updateCooking(database, household_id, { ...cooking, next_time_state: state });
      response.json(getCooking(database, household_id, cooking_id));
    }),
  );

  return router;
}
