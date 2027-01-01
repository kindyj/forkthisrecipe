import { randomUUID } from 'node:crypto';

import {
  verdictSchema,
  type MadeBy,
  type Recipe,
  type RecipeContent,
  type RecipeList,
  type RecipeSummary,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import type { Database } from '../ports/index.ts';
import { PAGE_SIZE, pageOf, readTimeCursor, timeCursor } from '../pages.ts';
import { ReplyError } from '../reply-error.ts';
import { findRecreationCredit } from '../recreations/index.ts';
import { findCredit, hiddenPageCondition, isQueryWithinOther } from '../sources/index.ts';
import { wholeTextSchema } from '../whole-text.ts';
import { getVersion, insertVersion, listVersions, type RecipeKey } from './versions.ts';

const summaryColumnsSchema = z.object({
  id: z.string(),
  title: wholeTextSchema,
  current_version_number: z.int(),
  times_cooked: z.int(),
  open_next_time_count: z.int(),
  created_at_ms: z.int(),
  cooked_at_ms: z.int().nullable(),
  utc_offset_mins: z.int().nullable(),
  verdict: verdictSchema.nullable(),
});

function toSummary(columns: z.infer<typeof summaryColumnsSchema>): RecipeSummary {
  const { cooked_at_ms, utc_offset_mins, verdict, ...summary } = columns;
  const last_cooking =
    cooked_at_ms !== null && utc_offset_mins !== null && verdict !== null
      ? { cooked_at_ms, utc_offset_mins, verdict }
      : null;
  return { ...summary, last_cooking };
}

const recipeRowSchema = summaryColumnsSchema.extend({
  source_id: z.string().nullable(),
  where_from: wholeTextSchema.nullable(),
  recreation_id: z.string().nullable(),
  current_version_id: z.string(),
  added_by_member_id: z.string().nullable(),
});

const SELECT_RECIPES = `
  SELECT recipes.id, recipes.created_at_ms, recipes.source_id,
    CAST(recipes.where_from AS BLOB) AS where_from,
    recipes.recreation_id, recipes.current_version_id, recipes.added_by_member_id,
    versions.version_number AS current_version_number,
    CAST(json_extract(versions.content, '$.title') AS BLOB) AS title,
    (SELECT count(*) FROM cookings
     WHERE cookings.household_id = recipes.household_id AND cookings.recipe_id = recipes.id
    ) AS times_cooked,
    (SELECT count(*) FROM cookings
     WHERE cookings.household_id = recipes.household_id AND cookings.recipe_id = recipes.id
       AND cookings.next_time_state = 'open'
    ) AS open_next_time_count,
    latest.cooked_at_ms, latest.utc_offset_mins, latest.verdict
  FROM recipes
  JOIN recipe_versions AS versions
    ON versions.household_id = recipes.household_id AND versions.id = recipes.current_version_id
  LEFT JOIN cookings AS latest
    ON latest.household_id = recipes.household_id AND latest.id = (
      SELECT id FROM cookings
      WHERE cookings.household_id = recipes.household_id AND cookings.recipe_id = recipes.id
      ORDER BY cooked_at_ms DESC, id DESC LIMIT 1)
  WHERE recipes.household_id = ?`;

/** A page of the household's box, the newest recipe first. */
export function listRecipes(
  database: Database,
  household_id: string,
  cursor: string | undefined,
): RecipeList {
  const { at_ms, id } = readTimeCursor(cursor);
  const rows = database.all(
    `${SELECT_RECIPES} AND (recipes.created_at_ms, recipes.id) < (?, ?)
     ORDER BY recipes.created_at_ms DESC, recipes.id DESC LIMIT ?`,
    ...[household_id, at_ms, id, PAGE_SIZE + 1],
  );
  const recipes = z.array(summaryColumnsSchema).parse(rows).map(toSummary);
  const { page, next_cursor } = pageOf(recipes, (last) =>
    timeCursor({ at_ms: last.created_at_ms, id: last.id }),
  );
  return { recipes: page, next_cursor };
}

export function hasRecipe(database: Database, { household_id, recipe_id }: RecipeKey): boolean {
  const row = database.get(
    'SELECT id FROM recipes WHERE household_id = ? AND id = ?',
    ...[household_id, recipe_id],
  );
  return row !== undefined;
}

/** One recipe with everything its screen shows, or a 404 if the household has none by that id. */
export function getRecipe(database: Database, key: RecipeKey): Recipe {
  const { household_id, recipe_id } = key;
  const row = database.get(`${SELECT_RECIPES} AND recipes.id = ?`, household_id, recipe_id);
  if (!row) throw recipeNotFound();
  const { source_id, recreation_id, where_from, current_version_id, ...others } =
    recipeRowSchema.parse(row);
  const { added_by_member_id, ...columns } = others;
  const { versions, next_cursor } = listVersions(database, key);
  return {
    ...toSummary(columns),
    added_by_member_id,
    source: (source_id !== null && findCredit(database, source_id)) || null,
    recreation: (recreation_id !== null && findRecreationCredit(database, recreation_id)) || null,
    where_from,
    current_version: getVersion(database, key, current_version_id),
    versions,
    versions_next_cursor: next_cursor,
    open_next_time_notes: listOpenNotes(database, key),
  };
}

export function recipeNotFound(): ReplyError {
  return new ReplyError(404, 'That recipe is not in your recipe box.');
}

const openNoteRowsSchema = z.array(
  z.object({
    cooking_id: z.string(),
    next_time_note: wholeTextSchema,
    cooked_at_ms: z.int(),
    utc_offset_mins: z.int(),
  }),
);

function listOpenNotes(database: Database, { household_id, recipe_id }: RecipeKey) {
  const rows = database.all(
    `SELECT id AS cooking_id, CAST(next_time_note AS BLOB) AS next_time_note, cooked_at_ms,
       utc_offset_mins FROM cookings
     WHERE household_id = ? AND recipe_id = ? AND next_time_state = 'open'
     ORDER BY cooked_at_ms DESC, id DESC LIMIT ?`,
    ...[household_id, recipe_id, PAGE_SIZE],
  );
  return openNoteRowsSchema.parse(rows);
}

/** The household's recipe from a source, if it saved one. */
export function findRecipeFromSource(
  database: Database,
  household_id: string,
  canonical_url: string,
): string | undefined {
  const row = database.get(
    `SELECT recipes.id FROM recipes JOIN sources ON sources.id = recipes.source_id
     WHERE recipes.household_id = ? AND sources.canonical_url = ?`,
    ...[household_id, canonical_url],
  );
  return row && z.object({ id: z.string() }).parse(row).id;
}

/**
 * The household's recipe from a source that is refused as hidden, if it saved one: from the address
 * itself, or else from the hidden address of the same page that shares the most parameters with it,
 * the newest where several share as many. Two queries that each have a parameter the other lacks may
 * name two recipes, so such an address does not count.
 */
export function findRecipeFromHidden(
  database: Database,
  household_id: string,
  canonical_url: string,
): string | undefined {
  const kept_id = findRecipeFromSource(database, household_id, canonical_url);
  const hidden = hiddenPageCondition(canonical_url);
  if (kept_id !== undefined || !hidden) return kept_id;
  const rows = database.all(
    `SELECT recipes.id, sources.canonical_url
     FROM recipes JOIN sources ON sources.id = recipes.source_id
     WHERE recipes.household_id = ? AND ${hidden.condition}
     ORDER BY recipes.created_at_ms DESC, recipes.id DESC`,
    ...[household_id, ...hidden.values],
  );
  const copies = z.array(z.object({ id: z.string(), canonical_url: z.string() })).parse(rows);
  const countParameters = (address: string) => new URL(address).searchParams.size;
  // One query is within the other, so what they share is all of the shorter one.
  const countShared = (copy: { canonical_url: string }) =>
    Math.min(countParameters(copy.canonical_url), countParameters(canonical_url));
  const [closest] = copies
    .filter((copy) => isQueryWithinOther(copy.canonical_url, canonical_url))
    .sort((one, other) => countShared(other) - countShared(one));
  return closest?.id;
}

/** The household's recipe from a recreation, if it saved one. */
function findRecipeFromRecreation(
  database: Database,
  household_id: string,
  recreation_id: string,
): string | undefined {
  const row = database.get(
    'SELECT id FROM recipes WHERE household_id = ? AND recreation_id = ?',
    ...[household_id, recreation_id],
  );
  return row && z.object({ id: z.string() }).parse(row).id;
}

/** Never two of them: what is read from pictures has no source and so no public page. */
export type Origin =
  | { kind: 'source'; source_id: string; url: string }
  | { kind: 'recreation'; recreation_id: string }
  | { kind: 'pictures'; where_from: string | null };

interface NewRecipe {
  id: string;
  content: RecipeContent;
  made_by: MadeBy;
  /** Null for what a member typed or pasted. */
  origin: Origin | null;
}

/**
 * Puts a recipe in the member's box with its first version. A request sent twice adds one recipe,
 * and so does a source or recreation the household already has: the answer then holds the one that was there.
 */
export function addRecipe(
  database: Database,
  { member, now_ms }: { member: SignedInMember; now_ms: number },
  { id, content, made_by, origin }: NewRecipe,
): { recipe: Recipe; is_new: boolean } {
  const { household_id } = member;
  const source = origin?.kind === 'source' ? origin : null;
  const pictures = origin?.kind === 'pictures' ? origin : null;
  const recreation = origin?.kind === 'recreation' ? origin : null;
  return database.transaction(() => {
    checkStillInHousehold(database, member);
    const kept_id =
      (source && findRecipeFromSource(database, household_id, source.url)) ??
      (recreation && findRecipeFromRecreation(database, household_id, recreation.recreation_id));
    const key = { household_id, recipe_id: kept_id ?? id };
    if (hasRecipe(database, key)) return { recipe: getRecipe(database, key), is_new: false };

    const version_id = randomUUID();
    database.run(
      `INSERT INTO recipes
         (household_id, id, source_id, current_version_id, created_at_ms, added_by_member_id,
          is_from_pictures, where_from, recreation_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...[household_id, id, source?.source_id ?? null, version_id, now_ms, member.id],
      ...[pictures ? 1 : 0, pictures?.where_from ?? null, recreation?.recreation_id ?? null],
    );
    insertVersion(database, key, {
      id: version_id,
      ...{ content, change_summary: null, made_by, made_from_version_id: null },
      ...{ member_id: member.id, now_ms },
    });
    return { recipe: getRecipe(database, key), is_new: true };
  });
}
