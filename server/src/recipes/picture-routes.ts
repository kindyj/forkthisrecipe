import { Router } from 'express';

import { signedIn } from '../auth/index.ts';
import { pictureReader } from './adding.ts';
import { picturePlaces } from './picture-places.ts';
import { readSentPictures, UnfinishedRequestError } from './picture-request.ts';
import { answerRecreated } from './recreation-routes.ts';
import type { RecipeOptions } from './routes.ts';

/**
 * From the arrival of the request to the last answer of the AI. Cloudflare waits 125 seconds for the
 * server, and up to 60 of these go by while the pictures arrive.
 */
const PICTURES_ANSWER_TIMEOUT_MS = 115_000;

/**
 * Apart from the other recipe routes, because it reads its own body, which may be far larger than
 * theirs. Nothing of that is read before the sender is known and has a place.
 */
export function pictureRoutes(options: RecipeOptions): Router {
  const readPictures = pictureReader(options);
  const takePlace = picturePlaces();
  const router = Router();

  router.post(
    '/recipes/from-pictures',
    signedIn(options, async (member, request, response) => {
      options.countAttempt('recipe_import', request);
      const free = takePlace(member.id);
      const signal = AbortSignal.timeout(PICTURES_ANSWER_TIMEOUT_MS);
      try {
        const sent = await readSentPictures(request);
        answerRecreated(response, await readPictures(member, { ...sent, signal }));
      } catch (error) {
        // Express's own answer to the error then closes the connection behind it.
        if (error instanceof UnfinishedRequestError) response.set('Connection', 'close');
        throw error;
      } finally {
        free();
      }
    }),
  );

  return router;
}
