import { Router } from 'express';

import { signedIn } from '../auth/index.ts';
import { pictureReader } from './adding.ts';
import { picturePlaces } from './picture-places.ts';
import { readSentPictures, UnfinishedRequestError } from './picture-request.ts';
import { answerAdded, type RecipeOptions } from './routes.ts';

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
      try {
        const sent = await readSentPictures(request);
        answerAdded(response, await readPictures(member, sent));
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
