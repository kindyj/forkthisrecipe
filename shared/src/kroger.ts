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

/** A product in Kroger's own words, which its terms say must be shown as they are. */
export const krogerProductSchema = z.object({
  upc: upcSchema,
  description: z.string(),
  brand: z.string().nullable(),
  size_text: z.string().nullable(),
});

/** What `POST /api/recipes/:recipe_id/versions/:version_id/kroger-products` answers. It takes no body. */
export const krogerProductsSchema = z.object({
  /** In the order of the recipe. The best match comes first, and there may be none. */
  ingredients: z.array(ingredientSchema.extend({ products: z.array(krogerProductSchema) })),
  /** The names of the ingredients past the first `MAX_KROGER_INGREDIENTS`. */
  not_searched: z.array(z.string()),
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

/** What follows the `?` in the address that a trip to Kroger ends at. */
export const krogerReturnSchema = z.object({
  kroger_outcome: krogerOutcomeSchema,
  /** How many items were added, once some were. */
  kroger_items: z.coerce.number().int().positive().optional(),
});

export type KrogerSetup = z.infer<typeof krogerSetupSchema>;
export type KrogerProduct = z.infer<typeof krogerProductSchema>;
export type KrogerProducts = z.infer<typeof krogerProductsSchema>;
export type KrogerItem = z.infer<typeof krogerItemSchema>;
export type StartKrogerTripRequest = z.infer<typeof startKrogerTripRequestSchema>;
export type KrogerTrip = z.infer<typeof krogerTripSchema>;
export type KrogerOutcome = z.infer<typeof krogerOutcomeSchema>;
export type KrogerReturn = z.infer<typeof krogerReturnSchema>;
