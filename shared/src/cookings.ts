import { z } from 'zod';

import { cursorSchema, optionalText } from './recipe-content.ts';

export const verdictSchema = z.enum(['make_again', 'fine', 'never_again']);

/** `none`: the cooking has no next-time note. */
export const nextTimeStateSchema = z.enum(['none', 'open', 'done', 'dismissed']);

/** Text that is left as it is when left out, and removed by null or blank. */
const editedTextSchema = z
  .string()
  .trim()
  .max(2000)
  .transform((text) => text || null)
  .nullable()
  .optional();

const LAST_MS_OF_2099 = Date.UTC(2100, 0, 1) - 1;
const whenSchema = {
  cooked_at_ms: z.int().min(0).max(LAST_MS_OF_2099),
  /** How far the cook's clock was ahead of UTC, so the day can be shown as it was for them. */
  utc_offset_mins: z.int().min(-720).max(840),
};

/** When a recipe was cooked and how it went. */
export const cookedSchema = z.object({ ...whenSchema, verdict: verdictSchema });

export const openNextTimeNoteSchema = z.object({
  cooking_id: z.uuid(),
  next_time_note: z.string(),
  cooked_at_ms: z.int(),
  utc_offset_mins: z.int(),
});

/** One time the household cooked a version. */
export const cookingSchema = cookedSchema.extend({
  id: z.uuid(),
  recipe_id: z.uuid(),
  /** The version that was cooked. */
  version_id: z.uuid(),
  version_number: z.int().positive(),
  change_note: z.string().nullable(),
  next_time_note: z.string().nullable(),
  next_time_state: nextTimeStateSchema,
  /** The version made from the change note. Null when none was. */
  new_version_id: z.uuid().nullable(),
  new_version_number: z.int().positive().nullable(),
  logged_by_member_id: z.uuid().nullable(),
});

/** What `GET /api/recipes/:recipe_id/cookings` answers, the latest cooked first. */
export const cookingListSchema = z.object({
  cookings: z.array(cookingSchema),
  next_cursor: cursorSchema.nullable(),
});

/** `POST /api/recipes/:recipe_id/cookings` */
export const logCookingRequestSchema = cookedSchema.extend({
  id: z.uuid(),
  version_id: z.uuid(),
  change_note: optionalText(2000),
  next_time_note: optionalText(2000),
});

/** What became of the change note. Only `made` comes with a new version. */
export const versionOutcomeSchema = z.enum([
  'made',
  'no_change_note',
  'no_change_found',
  'ai_not_set_up',
  'out_of_allowance',
  'too_many_attempts',
  'ai_failed',
  'already_logged',
]);

/** What `POST /api/recipes/:recipe_id/cookings` answers. The cooking is saved whatever the outcome. */
export const logCookingReplySchema = z.object({
  cooking: cookingSchema,
  version_outcome: versionOutcomeSchema,
  /** A sentence to show. Null for `made` and `no_change_note`. */
  message: z.string().nullable(),
});

/** `PATCH /api/cookings/:cooking_id`. A field that is left out stays as it is. */
export const editCookingRequestSchema = z.object({
  cooked_at_ms: whenSchema.cooked_at_ms.optional(),
  utc_offset_mins: whenSchema.utc_offset_mins.optional(),
  verdict: verdictSchema.optional(),
  change_note: editedTextSchema,
  next_time_note: editedTextSchema,
});

/** `PUT /api/cookings/:cooking_id/next-time-state` */
export const nextTimeStateRequestSchema = z.object({
  state: nextTimeStateSchema.exclude(['none']),
});

export type Verdict = z.infer<typeof verdictSchema>;
export type NextTimeState = z.infer<typeof nextTimeStateSchema>;
export type OpenNextTimeNote = z.infer<typeof openNextTimeNoteSchema>;
export type Cooking = z.infer<typeof cookingSchema>;
export type CookingList = z.infer<typeof cookingListSchema>;
export type LogCookingRequest = z.input<typeof logCookingRequestSchema>;
export type LogCookingReply = z.infer<typeof logCookingReplySchema>;
export type VersionOutcome = z.infer<typeof versionOutcomeSchema>;
export type EditCookingRequest = z.input<typeof editCookingRequestSchema>;
export type NextTimeStateRequest = z.infer<typeof nextTimeStateRequestSchema>;
