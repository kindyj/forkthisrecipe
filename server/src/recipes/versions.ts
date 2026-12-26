import {
  madeBySchema,
  recipeContentSchema,
  type MadeBy,
  type RecipeContent,
  type Version,
  type VersionList,
  type VersionSummary,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database } from '../ports/index.ts';
import { PAGE_SIZE, pageOf } from '../pages.ts';
import { ReplyError } from '../reply-error.ts';
import { findCheck } from './checks.ts';

/** Names one recipe. An id alone names nothing: two households may have the same one. */
export interface RecipeKey {
  household_id: string;
  recipe_id: string;
}

/** Text selected as a blob, which keeps what follows a NUL: SQLite reads text only up to one. */
const wholeTextSchema = z
  .instanceof(Uint8Array)
  .transform((bytes) => Buffer.from(bytes).toString('utf8'));

const summaryColumnsSchema = z.object({
  id: z.string(),
  version_number: z.int(),
  change_summary: wholeTextSchema.nullable(),
  made_by: madeBySchema,
  made_by_member_id: z.string().nullable(),
  created_at_ms: z.int(),
  is_current: z.int(),
});
const summaryRowSchema = summaryColumnsSchema.transform(
  ({ is_current, ...columns }): VersionSummary => ({ ...columns, is_current: is_current === 1 }),
);
const storedContentSchema = z
  .string()
  .transform((content) => recipeContentSchema.parse(JSON.parse(content)));
const contentRowSchema = z.object({ content: storedContentSchema });
const versionRowSchema = summaryColumnsSchema
  .extend({ content: storedContentSchema })
  .transform(({ is_current, ...columns }) => ({ ...columns, is_current: is_current === 1 }));

const SUMMARY_COLUMNS = `versions.id, versions.version_number,
  CAST(versions.change_summary AS BLOB) AS change_summary,
  versions.made_by, versions.made_by_member_id, versions.created_at_ms,
  versions.id = recipes.current_version_id AS is_current`;
const FROM_VERSIONS = `FROM recipe_versions AS versions
  JOIN recipes ON recipes.household_id = versions.household_id AND recipes.id = versions.recipe_id
  WHERE versions.household_id = ? AND versions.recipe_id = ?`;

/** A version with its content and check, or a 404 if the household's recipe has none by that id. */
export function getVersion(database: Database, key: RecipeKey, version_id: string): Version {
  const { household_id, recipe_id } = key;
  const row = database.get(
    `SELECT ${SUMMARY_COLUMNS}, versions.content ${FROM_VERSIONS} AND versions.id = ?`,
    ...[household_id, recipe_id, version_id],
  );
  if (!row) throw versionNotFound();
  return { ...versionRowSchema.parse(row), check: findCheck(database, key, version_id) };
}

export function versionNotFound(): ReplyError {
  return new ReplyError(404, 'That version is not in your recipe box.');
}

/**
 * What the recipe said before a version was made: the version it was made from. Where that was not
 * recorded, it is the version that was cooked, if a cooking made this one and is still there, or
 * else the one numbered before it. Null for a recipe's first.
 */
export function findEarlierContent(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  { id, version_number }: Pick<Version, 'id' | 'version_number'>,
): RecipeContent | null {
  const row = database.get(
    `SELECT content FROM recipe_versions
     WHERE household_id = ? AND recipe_id = ? AND id = coalesce(
       (SELECT made_from_version_id FROM recipe_versions
        WHERE household_id = ? AND recipe_id = ? AND id = ?),
       (SELECT version_id FROM cookings
        WHERE household_id = ? AND recipe_id = ? AND new_version_id = ?),
       (SELECT id FROM recipe_versions
        WHERE household_id = ? AND recipe_id = ? AND version_number = ?))`,
    ...[household_id, recipe_id, household_id, recipe_id, id],
    ...[household_id, recipe_id, id, household_id, recipe_id, version_number - 1],
  );
  return row ? contentRowSchema.parse(row).content : null;
}

/**
 * Whether the recipe has that version already, as when a request is sent twice. An id that another
 * of the household's recipes uses is answered with a 409.
 */
export function hasVersion(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version_id: string,
): boolean {
  const row = database.get(
    'SELECT recipe_id FROM recipe_versions WHERE household_id = ? AND id = ?',
    ...[household_id, version_id],
  );
  if (row && row.recipe_id !== recipe_id) {
    throw new ReplyError(409, 'That id belongs to a version of another recipe.');
  }
  return row !== undefined;
}

/** A page of a recipe's versions, the newest first. The cursor is the last number shown. */
export function listVersions(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  cursor?: string,
): VersionList {
  if (cursor !== undefined && !/^\d{1,9}$/.test(cursor)) {
    throw new ReplyError(400, 'cursor: Send back a cursor this list gave.');
  }
  const rows = database.all(
    `SELECT ${SUMMARY_COLUMNS} ${FROM_VERSIONS} AND versions.version_number < ?
     ORDER BY versions.version_number DESC LIMIT ?`,
    ...[household_id, recipe_id, Number(cursor ?? Number.MAX_SAFE_INTEGER), PAGE_SIZE + 1],
  );
  const { page, next_cursor } = pageOf(z.array(summaryRowSchema).parse(rows), (last) =>
    String(last.version_number),
  );
  return { versions: page, next_cursor };
}

export interface NewVersion {
  id: string;
  content: RecipeContent;
  /** Null for a recipe's first version only. */
  change_summary: string | null;
  made_by: MadeBy;
  /** Null for a recipe's first version, and where the device did not say. */
  made_from_version_id: string | null;
  member_id: string;
  now_ms: number;
}

/** Adds a version after the last. It is not current yet. Call it inside a transaction. */
export function insertVersion(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version: NewVersion,
): void {
  const { id, content, change_summary, made_by, made_from_version_id, member_id, now_ms } = version;
  database.run(
    `INSERT INTO recipe_versions (household_id, id, recipe_id, version_number, content,
       change_summary, made_by, created_at_ms, made_by_member_id, made_from_version_id)
     VALUES (?, ?, ?,
       (SELECT coalesce(max(version_number), 0) + 1 FROM recipe_versions
        WHERE household_id = ? AND recipe_id = ?),
       ?, ?, ?, ?, ?, ?)`,
    ...[household_id, id, recipe_id, household_id, recipe_id],
    ...[JSON.stringify(content), change_summary, made_by, now_ms, member_id, made_from_version_id],
  );
}

/** Adds a version and makes it the current one. Call it inside a transaction. */
export function addCurrentVersion(database: Database, key: RecipeKey, version: NewVersion): void {
  insertVersion(database, key, version);
  setCurrentVersion(database, key, version.id);
}

export function setCurrentVersion(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version_id: string,
): void {
  database.run(
    'UPDATE recipes SET current_version_id = ? WHERE household_id = ? AND id = ?',
    ...[version_id, household_id, recipe_id],
  );
}
