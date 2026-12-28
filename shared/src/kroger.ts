import { z } from 'zod';

import { ingredientSchema } from './recipe-content.ts';

/** How many of a recipe's ingredients are looked for at Kroger, and so how many products one trip adds. */
export const MAX_KROGER_INGREDIENTS = 40;

/** `GET /api/kroger/setup` */
export const krogerSetupSchema = z.object({
  /** Whether the server has what Kroger asks of a site. Without it nothing about Kroger is shown. */
  is_set_up: z.boolean(),
});

/** Kroger's own number for a product. */
const upcSchema = z.string().regex(/^\d{1,14}$/);

/** Kroger's own id for a store. The member's device keeps the one they chose, and the server none. */
export const krogerStoreIdSchema = z.string().regex(/^[0-9A-Za-z]{8}$/);

/** `POST /api/kroger/stores`. In the body, because an address ends up in logs. */
export const findKrogerStoresRequestSchema = z.object({
  zip_code: z.string().regex(/^\d{5}$/, 'must be 5 digits'),
});

/** A store in Kroger's own words. */
export const krogerStoreSchema = z.object({
  id: krogerStoreIdSchema,
  name: z.string(),
  chain: z.string().nullable(),
  /** The street, the city, the state and the ZIP code, as many as Kroger gives. */
  address_parts: z.array(z.string()),
});

/** What `POST /api/kroger/stores` answers. */
export const krogerStoresSchema = z.object({ stores: z.array(krogerStoreSchema) });

/** How the member gets what is in their cart, in Kroger's own words. */
export const krogerModalitySchema = z.enum(['PICKUP', 'DELIVERY']);

/** What Kroger says of a product at one store. A null is what it does not say. */
export const krogerProductAtStoreSchema = z.object({
  regular_price_usd: z.number().positive().nullable(),
  promo_price_usd: z.number().positive().nullable(),
  stock_level: z.enum(['HIGH', 'LOW', 'TEMPORARILY_OUT_OF_STOCK']).nullable(),
  /** Whether the store sells it that way at all, which does not say that it is in stock. */
  is_for_pickup: z.boolean().nullable(),
  is_for_delivery: z.boolean().nullable(),
});

/** A product in Kroger's own words, which its terms say must be shown as they are. */
export const krogerProductSchema = z.object({
  upc: upcSchema,
  description: z.string(),
  brand: z.string().nullable(),
  size_text: z.string().nullable(),
  /** The device loads the picture from Kroger itself, so no other host is let through. */
  picture_url: z.url().startsWith('https://www.kroger.com/').nullable(),
  /** Null when no store was named. */
  at_store: krogerProductAtStoreSchema.nullable(),
});

/** `POST /api/recipes/:recipe_id/versions/:version_id/kroger-products`, which may have no body. */
export const findKrogerProductsRequestSchema = z.object({
  /** The store chosen on the device. Without one there are no prices. */
  store_id: krogerStoreIdSchema.optional(),
});

/** What `POST /api/recipes/:recipe_id/versions/:version_id/kroger-products` answers. */
export const krogerProductsSchema = z.object({
  /** In the order of the recipe. The best match comes first, and there may be none. */
  ingredients: z.array(
    ingredientSchema.extend({
      products: z.array(krogerProductSchema),
      /** Kroger looks for nothing shorter than three characters. */
      is_name_too_short: z.boolean(),
      /**
       * The fewer words of the name that found the products, when the whole name found none. Null
       * when the whole name found them, and when nothing did.
       */
      shorter_term: z.string().nullable(),
    }),
  ),
  /** The names of the ingredients past the first `MAX_KROGER_INGREDIENTS`. */
  not_searched: z.array(z.string()),
  /** Whether Kroger does not know the store that was named. Then nothing was found. */
  is_store_refused: z.boolean(),
});

export const krogerItemSchema = z.object({
  upc: upcSchema,
  quantity: z.int().min(1).max(MAX_KROGER_INGREDIENTS),
});

/** `POST /api/kroger/trips` */
export const startKrogerTripRequestSchema = z.object({
  /** The recipe to come back to. */
  recipe_id: z.uuid(),
  items: z.array(krogerItemSchema).min(1).max(MAX_KROGER_INGREDIENTS),
  /** How the member chose to get them. A page from before there was a choice does not say. */
  modality: krogerModalitySchema.optional(),
  /** Where the member is, and so where the browser is sent in the end. */
  returns_to: z.enum(['website', 'app']),
});

/** What `POST /api/kroger/trips` answers: Kroger's page, where the member signs in and agrees. */
export const krogerTripSchema = z.object({
  address: z.url().startsWith('https://api.kroger.com/'),
});

/** How a trip to Kroger ended. `unsure` is when Kroger did not say whether it added the products. */
export const krogerOutcomeSchema = z.enum([
  'added',
  'declined',
  'expired',
  'sign_in_failed',
  'not_added',
  'unsure',
]);

/** The page of the website, and the screen of the app, that Kroger's answer is brought to. */
export const KROGER_RETURN_PATH = '/kroger-return';

/** `POST /api/kroger/trips/finish`: what Kroger sent the browser back with. */
export const finishKrogerTripRequestSchema = z.object({
  /** Names the trip, which is finished by the signed-in member who started it. */
  state: z.string().min(1).max(200),
  code: z.string().max(4000).optional(),
  error: z.string().max(200).optional(),
});

/** What `POST /api/kroger/trips/finish` answers. */
export const krogerTripEndSchema = z.object({
  outcome: krogerOutcomeSchema,
  /** How many items were added, or null when none were or nobody can tell. */
  items_count: z.int().positive().nullable(),
  /** What they were added for, or null when none were or the trip did not say. */
  modality: krogerModalitySchema.nullable(),
  /** The recipe the trip was for, or null when the trip is unknown or the recipe has been removed. */
  recipe_id: z.uuid().nullable(),
});

export type KrogerSetup = z.infer<typeof krogerSetupSchema>;
export type FindKrogerStoresRequest = z.infer<typeof findKrogerStoresRequestSchema>;
export type KrogerStore = z.infer<typeof krogerStoreSchema>;
export type KrogerStores = z.infer<typeof krogerStoresSchema>;
export type KrogerModality = z.infer<typeof krogerModalitySchema>;
export type KrogerProductAtStore = z.infer<typeof krogerProductAtStoreSchema>;
export type FindKrogerProductsRequest = z.infer<typeof findKrogerProductsRequestSchema>;
export type KrogerProduct = z.infer<typeof krogerProductSchema>;
export type KrogerProducts = z.infer<typeof krogerProductsSchema>;
export type KrogerItem = z.infer<typeof krogerItemSchema>;
export type StartKrogerTripRequest = z.infer<typeof startKrogerTripRequestSchema>;
export type KrogerTrip = z.infer<typeof krogerTripSchema>;
export type KrogerOutcome = z.infer<typeof krogerOutcomeSchema>;
export type FinishKrogerTripRequest = z.infer<typeof finishKrogerTripRequestSchema>;
export type KrogerTripEnd = z.infer<typeof krogerTripEndSchema>;
