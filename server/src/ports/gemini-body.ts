import { findingKindSchema } from '@forkthisrecipe/shared';

const TEXT = { type: 'string' };
const OPTIONAL_TEXT = { type: ['string', 'null'] };
const OPTIONAL_MINUTES = { type: ['integer', 'null'] };

const CONTENT_PROPERTIES = {
  title: TEXT,
  description: OPTIONAL_TEXT,
  servings_text: OPTIONAL_TEXT,
  prep_mins: OPTIONAL_MINUTES,
  cook_mins: OPTIONAL_MINUTES,
  ingredients: {
    type: 'array',
    items: {
      type: 'object',
      properties: { quantity_text: TEXT, name: TEXT, note: OPTIONAL_TEXT },
      required: ['quantity_text', 'name', 'note'],
    },
  },
  steps: { type: 'array', items: TEXT },
  notes: OPTIONAL_TEXT,
};

function objectSchema(properties: object) {
  return { type: 'object', properties, required: Object.keys(properties) };
}

/** The shapes the model answers in. They mirror `recipeContentSchema`, which checks the answer. */
export const READ_SCHEMA = objectSchema({ is_recipe: { type: 'boolean' }, ...CONTENT_PROPERTIES });
export const REWRITE_SCHEMA = objectSchema({
  is_changed: { type: 'boolean' },
  change_summary: TEXT,
  ...CONTENT_PROPERTIES,
});

/** Mirrors `versionFindingsSchema`. The summary comes last, once the findings are written. */
export const CHECK_SCHEMA = objectSchema({
  findings: {
    type: 'array',
    items: objectSchema({
      kind: { type: 'string', enum: findingKindSchema.options },
      text: TEXT,
      step_number: { type: ['integer', 'null'] },
      ingredient_name: OPTIONAL_TEXT,
    }),
  },
  summary: TEXT,
});

/** A video on YouTube has only an address, and one lent through the Files API a type too. */
export type GeminiPart = { text: string } | { file_data: { file_uri: string; mime_type?: string } };

const MAX_OUTPUT_TOKENS = 16_384;

/**
 * The body of a `generateContent` request that is answered with JSON.
 * https://ai.google.dev/gemini-api/docs/structured-output
 */
export function geminiBody(parts: GeminiPart[], schema: object): object {
  const is_video = parts.some((part) => 'file_data' in part);
  return {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } },
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      ...(is_video ? { mediaResolution: 'MEDIA_RESOLUTION_LOW' } : {}),
    },
  };
}
