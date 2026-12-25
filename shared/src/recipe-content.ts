import { z } from 'zod';

/** Text that may be left out. Left out, null and blank are all null once parsed. */
export function optionalText(max_length: number) {
  return z
    .string()
    .trim()
    .max(max_length)
    .nullable()
    .default(null)
    .transform((text) => text || null);
}

const optionalMinutesSchema = z.int().min(0).max(100_000).nullable().default(null);

/** One ingredient. Its quantity is text, exactly as given, and empty when none was given. */
export const ingredientSchema = z.object({
  quantity_text: z.string().trim().max(100).default(''),
  name: z.string().trim().min(1).max(200),
  note: optionalText(300),
});

/** What a recipe says. A version holds one, and so does a source. */
export const recipeContentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalText(1000),
  servings_text: optionalText(100),
  prep_mins: optionalMinutesSchema,
  cook_mins: optionalMinutesSchema,
  ingredients: z.array(ingredientSchema).min(1).max(200),
  steps: z.array(z.string().trim().min(1).max(2000)).min(1).max(200),
  notes: optionalText(2000),
});

/** Where the next page of a list starts. Send it back as `?cursor=`; do not read anything into it. */
export const cursorSchema = z.string().min(1).max(400);

/** The query of every route that answers a page of a list. */
export const pageRequestSchema = z.object({ cursor: cursorSchema.optional() });

export type Ingredient = z.infer<typeof ingredientSchema>;
export type RecipeContent = z.infer<typeof recipeContentSchema>;
/** What a form may send: anything optional can be left out. */
export type RecipeContentInput = z.input<typeof recipeContentSchema>;
