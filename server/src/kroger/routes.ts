import { createHash } from 'node:crypto';

import {
  findKrogerProductsRequestSchema,
  findKrogerStoresRequestSchema,
  finishKrogerTripRequestSchema,
  startKrogerTripRequestSchema,
  type KrogerSetup,
  type KrogerTrip,
} from '@forkthisrecipe/shared';
import { Router } from 'express';

import { signedIn } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import type { Ports } from '../ports/index.ts';
import { getVersion, hasRecipe, recipeNotFound } from '../recipes/index.ts';
import { parseBody } from '../reply-error.ts';
import { cartCalls, tripFinishes, tripStarts } from './limits.ts';
import { returnAddress, tripFinisher } from './returning.ts';
import { productFinder } from './searching.ts';
import { storeFinder } from './stores.ts';
import { mergeItems, startTrip } from './trips.ts';

/** Where Kroger sends the browser back to. The site's application at Kroger must name it exactly. */
const CALLBACK_PATH = '/kroger/callback';

interface KrogerOptions extends Pick<Ports, 'database' | 'async_database' | 'clock' | 'kroger'> {
  public_url: string;
  log_error: (error: unknown) => void;
}

/** Adding a recipe's ingredients to a Kroger cart. See docs/decisions/0010-kroger-cart.md. */
export function krogerRoutes(options: KrogerOptions): Router {
  const { database, async_database, clock, kroger, public_url } = options;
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
  const findStores = storeFinder({ ...options, kroger });
  const cart_calls = cartCalls(clock);
  const trip_starts = tripStarts(clock);
  const finishTrip = tripFinisher({
    ...options,
    kroger,
    cart_calls,
    trip_finishes: tripFinishes(clock),
    redirect_uri,
  });

  router.post(
    '/kroger/stores',
    signedIn(options, async ({ id }, { body }, response) => {
      const { zip_code } = parseBody(findKrogerStoresRequestSchema, body);
      response.json(await findStores(id, zip_code));
    }),
  );

  router.post(
    '/recipes/:recipe_id/versions/:version_id/kroger-products',
    signedIn(options, async ({ id, household_id }, { params, body }, response) => {
      const key = { household_id, recipe_id: String(params.recipe_id) };
      const { content } = getVersion(database, key, String(params.version_id));
      const { store_id } = parseBody(findKrogerProductsRequestSchema, body ?? {});
      const { ingredients } = content;
      response.json(await findProducts({ member_id: id, ingredients, store_id }));
    }),
  );

  router.post(
    '/kroger/trips',
    signedIn(options, async (member, request, response) => {
      const { id: member_id, household_id } = member;
      const { items: chosen, ...asked } = parseBody(startKrogerTripRequestSchema, request.body);
      const items = mergeItems(chosen);
      const { state, code_verifier } = await async_database.transaction(async (transaction) => {
        checkStillInHousehold(database, member);
        if (!hasRecipe(database, { household_id, recipe_id: asked.recipe_id })) {
          throw recipeNotFound();
        }
        // Before the member goes to sign in at Kroger for nothing.
        cart_calls.check(1);
        trip_starts.add(member_id);
        const now_ms = clock.now().getTime();
        return await startTrip(transaction, { ...asked, items, member_id, household_id, now_ms });
      });
      const code_challenge = createHash('sha256').update(code_verifier).digest('base64url');
      const reply: KrogerTrip = {
        address: kroger.signInAddress({ state, code_challenge, redirect_uri }),
      };
      response.status(201).json(reply);
    }),
  );

  // Kroger sends the browser here, and a browser adds no bearer token. So this only passes on what
  // it brought, to our own page, which finishes the trip as the signed-in member.
  router.get(CALLBACK_PATH, async ({ query }, response) => {
    // Both addresses hold a code, which is for no other site to see.
    response.set('Referrer-Policy', 'no-referrer');
    const address = await returnAddress(options, query);
    response.status(302).set('Location', address).end();
  });

  router.post(
    '/kroger/trips/finish',
    signedIn(options, async (member, request, response) => {
      const brought = parseBody(finishKrogerTripRequestSchema, request.body);
      response.json(await finishTrip(member, brought));
    }),
  );

  return router;
}
