import {
  findingSchema,
  MAX_FINDINGS,
  recipeContentSchema,
  versionFindingsSchema,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

const tokenCountSchema = z.int().nonnegative().optional().catch(undefined);

const MAX_QUERY_LENGTH = 200;
/** Far more than the row of links it is. */
const MAX_SUGGESTIONS_LENGTH = 100_000;
/** What a searching answer says of its searches. https://ai.google.dev/gemini-api/docs/google-search */
const groundingSchema = z.object({
  webSearchQueries: z
    .array(z.string().transform((query) => query.slice(0, MAX_QUERY_LENGTH)))
    .default([]),
  searchEntryPoint: z
    .object({
      renderedContent: z.string().min(1).max(MAX_SUGGESTIONS_LENGTH).optional().catch(undefined),
    })
    .optional(),
});

export const answerSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().default(''), thought: z.boolean().optional() }))
              .default([]),
          })
          .optional(),
        groundingMetadata: groundingSchema.optional().catch(undefined),
      }),
    )
    .default([]),
  usageMetadata: z
    .object({
      promptTokenCount: tokenCountSchema,
      candidatesTokenCount: tokenCountSchema,
      // Thinking is billed as output, and is not in the count above.
      thoughtsTokenCount: tokenCountSchema,
    })
    .default({}),
});

export const readAnswerSchema = z.union([
  z.object({ is_recipe: z.literal(false) }),
  recipeContentSchema.extend({ is_recipe: z.literal(true) }),
]);
/** `seen` says which of four things the pictures show. */
export const picturesAnswerSchema = z.union([
  z.object({ seen: z.enum(['food', 'not_food', 'unreadable']) }),
  recipeContentSchema.extend({ seen: z.literal('written_recipe') }),
]);
const dishNameSchema = z.string().trim().min(1).max(120);
/** Text for none, such as an empty one, is none. */
const makerNameSchema = z
  .string()
  .trim()
  .max(100)
  .nullable()
  .transform((name) => name || null);
const namedDishAnswer = { dish_name: dishNameSchema, maker_name: makerNameSchema };

export const dishAnswerSchema = z.union([
  z.object({ names: z.enum(['no_food', 'unclear']) }),
  z.object({ names: z.literal('dish'), ...namedDishAnswer, is_search_needed: z.boolean() }),
]);
export const recreationAnswerSchema = z.union([
  z.object({ is_known: z.literal(false) }),
  recipeContentSchema.extend({
    is_known: z.literal(true),
    ...namedDishAnswer,
    other_names: z.array(z.string().trim().max(120)).transform((names) => names.slice(0, 5)),
  }),
]);
export const rewriteAnswerSchema = z.union([
  z.object({ is_changed: z.literal(false) }),
  recipeContentSchema.extend({
    is_changed: z.literal(true),
    change_summary: z.string().trim().min(1).max(300),
  }),
]);

/** Takes any step number, so that a wrong one is dropped without the rest of the answer. */
export const checkAnswerSchema = versionFindingsSchema.extend({
  findings: z.array(findingSchema.extend({ step_number: z.int().nullable() })).max(MAX_FINDINGS),
});
