import { z } from 'zod';

import { ingredientSchema } from './recipe-content.ts';
import { recipeSchema } from './recipes.ts';

const { name: nameSchema, quantity_text: quantitySchema } = ingredientSchema.shape;

/** What was read wrong in a source, by the member who reports it. */
export const mistakeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('missed_ingredient'),
    ingredient_name: nameSchema,
    /** Empty when the member gives no amount. */
    quantity_text: quantitySchema,
  }),
  z.object({
    kind: z.literal('wrong_amount'),
    /** An ingredient the source lists, as it names it. */
    ingredient_name: nameSchema,
    /** The amount the source gives now, which is wrong. */
    read_quantity_text: quantitySchema,
    /** The right one. */
    quantity_text: z.string().trim().min(1).max(100),
  }),
]);

/** `POST /api/recipes/:recipe_id/mistake-reports` */
export const reportMistakeRequestSchema = z.object({ id: z.uuid(), mistake: mistakeSchema });

/**
 * `confirmed`: the source is corrected. `not_confirmed`: it was read again and the mistake was not
 * found. `not_read`: it could not be read again, or the source could not take the correction by then.
 * Sent again, such a report is tried again.
 */
export const reportOutcomeSchema = z.enum(['confirmed', 'not_confirmed', 'not_read']);

/** The household's own recipe is corrected whatever the outcome. */
export const reportMistakeReplySchema = z.object({
  outcome: reportOutcomeSchema,
  /** What happened, to show as it is. */
  message: z.string(),
  recipe: recipeSchema,
});

export type Mistake = z.infer<typeof mistakeSchema>;
export type ReportMistakeRequest = z.input<typeof reportMistakeRequestSchema>;
export type ReportOutcome = z.infer<typeof reportOutcomeSchema>;
export type ReportMistakeReply = z.infer<typeof reportMistakeReplySchema>;
