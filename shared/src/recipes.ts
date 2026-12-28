import { z } from 'zod';

import { versionCheckSchema } from './checks.ts';
import { creditSchema } from './sources.ts';
import { cookedSchema, openNextTimeNoteSchema } from './cookings.ts';
import { cursorSchema, recipeContentSchema } from './recipe-content.ts';
import { recreationCreditSchema, webSearchSchema } from './recreations.ts';

/** `import`: from a link, pasted text, pictures or a recreation. `member`: written by hand. `ai`: rewritten after a cooking. */
export const madeBySchema = z.enum(['import', 'member', 'ai']);

const changeSummarySchema = z.string().trim().min(1).max(300);

/** A version as a list shows it, without its content. */
export const versionSummarySchema = z.object({
  id: z.uuid(),
  version_number: z.int().positive(),
  /** What changed from the version before. Null for version 1. */
  change_summary: changeSummarySchema.nullable(),
  made_by: madeBySchema,
  /** Null once that member's account is deleted. */
  made_by_member_id: z.uuid().nullable(),
  created_at_ms: z.int(),
  is_current: z.boolean(),
});

/**
 * What `GET /api/recipes/:recipe_id/versions/:version_id` answers, and
 * `POST /api/recipes/:recipe_id/versions/:version_id/check`, which takes no body.
 */
export const versionSchema = versionSummarySchema.extend({
  content: recipeContentSchema,
  /** Null until a member has the version checked. */
  check: versionCheckSchema.nullable(),
});

/** What `GET /api/recipes/:recipe_id/versions` answers, the newest first. */
export const versionListSchema = z.object({
  versions: z.array(versionSummarySchema),
  next_cursor: cursorSchema.nullable(),
});

/** One recipe in the list of a household's box. */
export const recipeSummarySchema = z.object({
  id: z.uuid(),
  /** The current version's title. */
  title: z.string(),
  current_version_number: z.int().positive(),
  times_cooked: z.int().nonnegative(),
  /** The cooking with the latest time. Null until there is one. */
  last_cooking: cookedSchema.nullable(),
  open_next_time_count: z.int().nonnegative(),
  created_at_ms: z.int(),
});

/** What `GET /api/recipes` answers, the newest first. */
export const recipeListSchema = z.object({
  recipes: z.array(recipeSummarySchema),
  next_cursor: cursorSchema.nullable(),
});

/** What `GET /api/recipes/:recipe_id` answers, and every route that adds or changes a recipe. */
export const recipeSchema = recipeSummarySchema.extend({
  added_by_member_id: z.uuid().nullable(),
  /** Null for a recipe that was typed, pasted or read from pictures. */
  source: creditSchema.nullable(),
  /** The recreation the AI wrote that this recipe began as. Null for any other recipe. */
  recreation: recreationCreditSchema.nullable(),
  /** What the member said of where a recipe read from pictures is from. It is text, never a link. */
  where_from: z.string().nullable(),
  current_version: versionSchema,
  /** The newest page of versions, and where the next page starts. */
  versions: z.array(versionSummarySchema),
  versions_next_cursor: cursorSchema.nullable(),
  /** The 50 newest. `open_next_time_count` has them all. */
  open_next_time_notes: z.array(openNextTimeNoteSchema),
});

/** What `POST /api/recipes/from-dish` answers. */
export const recreatedRecipeSchema = recipeSchema.extend({
  /** To be shown once, to the member who asked. Null if the web was not searched for this answer. */
  web_search: webSearchSchema.nullable(),
});

/** `POST /api/recipes/import` */
export const importRecipeRequestSchema = z.object({
  id: z.uuid(),
  url: z.string().trim().min(1).max(2000),
});

/** `POST /api/recipes` */
export const addRecipeRequestSchema = z.object({ id: z.uuid(), content: recipeContentSchema });

/** `POST /api/recipes/from-text` */
export const pasteRecipeRequestSchema = z.object({
  id: z.uuid(),
  text: z.string().trim().min(1).max(30_000),
});

/** `POST /api/recipes/:recipe_id/versions` */
export const addVersionRequestSchema = z.object({
  id: z.uuid(),
  content: recipeContentSchema,
  change_summary: changeSummarySchema,
  /** The version of this recipe that the new one was written from. An older app leaves it out. */
  made_from_version_id: z.uuid().optional(),
});

/** `PUT /api/recipes/:recipe_id/current-version` */
export const currentVersionRequestSchema = z.object({ version_id: z.uuid() });

export type MadeBy = z.infer<typeof madeBySchema>;
export type VersionSummary = z.infer<typeof versionSummarySchema>;
export type Version = z.infer<typeof versionSchema>;
export type VersionList = z.infer<typeof versionListSchema>;
export type RecipeSummary = z.infer<typeof recipeSummarySchema>;
export type RecipeList = z.infer<typeof recipeListSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type RecreatedRecipe = z.infer<typeof recreatedRecipeSchema>;
export type ImportRecipeRequest = z.infer<typeof importRecipeRequestSchema>;
export type AddRecipeRequest = z.input<typeof addRecipeRequestSchema>;
export type PasteRecipeRequest = z.infer<typeof pasteRecipeRequestSchema>;
export type AddVersionRequest = z.input<typeof addVersionRequestSchema>;
export type CurrentVersionRequest = z.infer<typeof currentVersionRequestSchema>;
