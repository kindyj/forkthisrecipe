import { z } from 'zod';

import { cursorSchema, recipeContentSchema } from './recipe-content.ts';

/** How long what a member types to name a dish may be. A recipe that is pasted is longer. */
export const MAX_DISH_TEXT_LENGTH = 120;

/** What a recreation is modelled on: a dish, and who makes it where it is somebody's own. */
export const namedDishSchema = z.object({
  dish_name: z.string(),
  /** Such as a restaurant or a brand. Null for a dish that is nobody's, such as an omelette. */
  maker_name: z.string().nullable(),
});

/** Which recreation a household's recipe is from. Shown wherever that recipe is. */
export const recreationCreditSchema = namedDishSchema.extend({
  /** The public page is `/recreations/<recreation_id>`. */
  recreation_id: z.uuid(),
  /** A removed one has no public page. A household that saved it keeps its copy. */
  is_removed: z.boolean(),
});

/** What `GET /api/recreations/:recreation_id` answers, signed in or not. */
export const recreationSchema = namedDishSchema.extend({
  recreation_id: z.uuid(),
  content: recipeContentSchema,
});

/** One recreation in the list an admin reads. It says nothing of who asked for it. */
export const recreationSummarySchema = namedDishSchema.extend({
  recreation_id: z.uuid(),
  created_at_ms: z.int(),
});

/** What `GET /api/admin/recreations` answers, the newest first. Removed ones are left out. */
export const recreationListSchema = z.object({
  recreations: z.array(recreationSummarySchema),
  next_cursor: cursorSchema.nullable(),
});

/** `POST /api/recipes/from-dish` */
export const recreateDishRequestSchema = z.object({
  id: z.uuid(),
  /** One line with a letter in it. */
  dish_text: z
    .string()
    .trim()
    .min(2)
    .max(MAX_DISH_TEXT_LENGTH)
    .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u)
    .regex(/\p{L}/u),
});

/** `POST /api/recipes/from-recreation` */
export const saveRecreationRequestSchema = z.object({ id: z.uuid(), recreation_id: z.uuid() });

/** What the AI looked for on the web for one answer. */
export const webSearchSchema = z.object({
  /** The search provider's own HTML, to be shown apart from the page. Null if it gave none. */
  suggestions_html: z.string().nullable(),
  queries: z.array(z.string()),
});

export type NamedDish = z.infer<typeof namedDishSchema>;
export type RecreationCredit = z.infer<typeof recreationCreditSchema>;
export type Recreation = z.infer<typeof recreationSchema>;
export type RecreationSummary = z.infer<typeof recreationSummarySchema>;
export type RecreationList = z.infer<typeof recreationListSchema>;
export type RecreateDishRequest = z.infer<typeof recreateDishRequestSchema>;
export type SaveRecreationRequest = z.infer<typeof saveRecreationRequestSchema>;
export type WebSearch = z.infer<typeof webSearchSchema>;
