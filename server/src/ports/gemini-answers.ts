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
/** `queries_count` is null when what is said of the searches cannot be read. */
export interface Grounding {
  queries_count: number | null;
  queries: string[];
  suggestions_html: string | null;
}

/**
 * What a searching answer says of its searches. A query that cannot be read is counted all the same.
 * https://aistudio.google.com/docs/google-search
 */
const groundingSchema = z
  .looseObject({
    webSearchQueries: z.array(z.unknown()).default([]),
    searchEntryPoint: z
      .object({
        renderedContent: z.string().min(1).max(MAX_SUGGESTIONS_LENGTH).optional().catch(undefined),
      })
      .optional(),
  })
  .transform(({ webSearchQueries, searchEntryPoint, ...others }): Grounding => ({
    queries_count: webSearchQueries.length || (hasMore(searchEntryPoint, others) ? null : 0),
    queries: webSearchQueries
      .filter((query) => typeof query === 'string')
      .map((query) => query.slice(0, MAX_QUERY_LENGTH)),
    suggestions_html: searchEntryPoint?.renderedContent ?? null,
  }));

/** Whether something else tells of a search. */
const hasMore = (searchEntryPoint: object | undefined, others: object) =>
  searchEntryPoint !== undefined || Object.keys(others).length > 0;

const UNREADABLE_GROUNDING: Grounding = {
  queries_count: null,
  queries: [],
  suggestions_html: null,
};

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
        groundingMetadata: groundingSchema.optional().catch(UNREADABLE_GROUNDING),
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
const dishNameSchema = z.string().trim().min(1).max(120);
/** Text for none, such as an empty one, is none. */
const makerNameSchema = z
  .string()
  .trim()
  .max(100)
  .nullable()
  .transform((name) => name || null);
const namedDishAnswer = { dish_name: dishNameSchema, maker_name: makerNameSchema };

/** `seen` says which of four things the pictures show. Food without a name is a dish nobody can recreate. */
export const picturesAnswerSchema = z.union([
  z.object({ seen: z.literal('food'), ...namedDishAnswer, is_search_needed: z.boolean() }),
  z.object({ seen: z.enum(['food', 'not_food', 'unreadable']) }),
  recipeContentSchema.extend({ seen: z.literal('written_recipe') }),
]);

export const dishAnswerSchema = z.union([
  z.object({ names: z.enum(['no_food', 'unclear']) }),
  z.object({ names: z.literal('dish'), ...namedDishAnswer, is_search_needed: z.boolean() }),
]);
export const recreationAnswerSchema = z.union([
  z.object({ is_known: z.literal(false) }),
  recipeContentSchema.extend({
    is_known: z.literal(true),
    ...namedDishAnswer,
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
