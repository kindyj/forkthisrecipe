import {
  findingSchema,
  MAX_FINDINGS,
  recipeContentSchema,
  versionFindingsSchema,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

const tokenCountSchema = z.int().nonnegative().optional().catch(undefined);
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
