import { createHash } from 'node:crypto';

import {
  startKrogerTripRequestSchema,
  type KrogerSetup,
  type KrogerTrip,
} from '@forkthisrecipe/shared';
import { Router } from 'express';

import { signedIn } from '../auth/index.ts';
import type { Ports } from '../ports/index.ts';
import { getVersion, hasRecipe, recipeNotFound } from '../recipes/index.ts';
import { parseBody } from '../reply-error.ts';
import { tripFinisher } from './returning.ts';
import { productFinder } from './searching.ts';
import { startTrip } from './trips.ts';

/** Where Kroger sends the browser back to. The site's application at Kroger must name it exactly. */
const CALLBACK_PATH = '/kroger/callback';

interface KrogerOptions extends Pick<Ports, 'database' | 'clock' | 'kroger'> {
  public_url: string;
  log_error: (error: unknown) => void;
}

/** Adding a recipe's ingredients to a Kroger cart. See docs/decisions/0010-kroger-cart.md. */
export function krogerRoutes(options: KrogerOptions): Router {
  const { database, clock, kroger, public_url } = options;
  const router = Router();

  router.get(
    '/kroger/setup',
    signedIn(options, (_member, _request, response) => {
      const reply: KrogerSetup = { is_set_up: kroger !== undefined };
      response.json(reply);
    }),
  );
  if (!kroger) return router;

  const redirect_uri = `${public_url}/api${CALLBACK_PATH}`;
  const findProducts = productFinder({ ...options, kroger });
  const finishTrip = tripFinisher({ ...options, kroger, redirect_uri });

  router.post(
    '/recipes/:recipe_id/versions/:version_id/kroger-products',
    signedIn(options, async ({ id, household_id }, { params }, response) => {
      const key = { household_id, recipe_id: String(params.recipe_id) };
      const { content } = getVersion(database, key, String(params.version_id));
      response.json(await findProducts(id, content.ingredients));
    }),
  );

  router.post(
    '/kroger/trips',
    signedIn(options, ({ id: member_id, household_id }, request, response) => {
      const asked = parseBody(startKrogerTripRequestSchema, request.body);
      if (!hasRecipe(database, { household_id, recipe_id: asked.recipe_id })) {
        throw recipeNotFound();
      }
      const now_ms = clock.now().getTime();
      const { state, code_verifier } = startTrip(database, { ...asked, member_id, now_ms });
      const code_challenge = createHash('sha256').update(code_verifier).digest('base64url');
      const reply: KrogerTrip = {
        address: kroger.signInAddress({ state, code_challenge, redirect_uri }),
      };
      response.status(201).json(reply);
    }),
  );

  // Not wrapped in `signedIn`: Kroger sends the browser here, and a browser adds no bearer token.
  router.get(CALLBACK_PATH, async ({ query }, response) => {
    // The address of this request holds a code, which is for no other site to see.
    response.set('Referrer-Policy', 'no-referrer');
    const address = await finishTrip(query);
    response.status(302).set('Location', address).end();
  });

  return router;
}
