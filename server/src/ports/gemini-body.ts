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
/** Which of these the pictures show comes first, since the rest is empty unless it is a recipe. */
export const PICTURES_SCHEMA = objectSchema({
  seen: { type: 'string', enum: ['written_recipe', 'food', 'not_food', 'unreadable'] },
  dish_name: OPTIONAL_TEXT,
  maker_name: OPTIONAL_TEXT,
  is_search_needed: { type: 'boolean' },
  ...CONTENT_PROPERTIES,
});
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

export type GeminiPart =
  | { text: string }
  /** A video on YouTube has only an address, and one lent through the Files API a type too. */
  | { file_data: { file_uri: string; mime_type?: string } }
  | PicturePart;

/** A picture inside the question. Nothing of it is left at Google's Files API. */
interface PicturePart {
  inline_data: { mime_type: 'image/jpeg'; ['data']: string };
}

export function picturePart(jpeg_base64: string): PicturePart {
  return { inline_data: { mime_type: 'image/jpeg', ['data']: jpeg_base64 } };
}

/** What the model may write for one answer, its thinking included. */
const MAX_OUTPUT_TOKENS = 16_384;

const NAMED_DISH = { dish_name: TEXT, maker_name: OPTIONAL_TEXT };

/** Whether a member's words name a dish comes first, since the rest is empty unless they do. */
export const DISH_SCHEMA = objectSchema({
  names: { type: 'string', enum: ['dish', 'no_food', 'unclear'] },
  ...NAMED_DISH,
  is_search_needed: { type: 'boolean' },
});
export const RECREATION_SCHEMA = objectSchema({
  is_known: { type: 'boolean' },
  ...NAMED_DISH,
  ...CONTENT_PROPERTIES,
});

export interface GeminiQuestion {
  parts: GeminiPart[];
  /** The shape of JSON to answer in. Without one the answer is plain text. */
  json_schema?: object;
  /** Whether the model may search the web with Google, as often as it decides to. */
  may_search?: boolean;
}

/**
 * The body of a `generateContent` request.
 * https://ai.google.dev/gemini-api/docs/structured-output
 * https://aistudio.google.com/docs/google-search
 */
export function geminiBody({ parts, json_schema, may_search = false }: GeminiQuestion): object {
  return {
    contents: [{ role: 'user', parts }],
    ...(may_search && { tools: [{ google_search: {} }] }),
    generationConfig: {
      ...(json_schema && {
        responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: json_schema } },
      }),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      ...resolutionFor(parts),
    },
  };
}

/**
 * How closely Gemini looks, which sets the cost: 1120 tokens at most for a picture at high, enough
 * for small print. https://ai.google.dev/gemini-api/docs/media-resolution
 */
function resolutionFor(parts: GeminiPart[]): { mediaResolution?: string } {
  if (parts.some((part) => 'file_data' in part)) return { mediaResolution: 'MEDIA_RESOLUTION_LOW' };
  if (parts.some((part) => 'inline_data' in part)) {
    return { mediaResolution: 'MEDIA_RESOLUTION_HIGH' };
  }
  return {};
}
