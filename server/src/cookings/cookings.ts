import {
  nextTimeStateSchema,
  verdictSchema,
  type Cooking,
  type CookingList,
  type NextTimeState,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database } from '../ports/index.ts';
import { PAGE_SIZE, pageOf, readTimeCursor, timeCursor } from '../pages.ts';
import type { RecipeKey } from '../recipes/index.ts';
import { ReplyError } from '../reply-error.ts';
import { wholeTextSchema } from '../whole-text.ts';

const cookingRowSchema = z.object({
  id: z.string(),
  recipe_id: z.string(),
  version_id: z.string(),
  version_number: z.int(),
  cooked_at_ms: z.int(),
  utc_offset_mins: z.int(),
  verdict: verdictSchema,
  change_note: wholeTextSchema.nullable(),
  next_time_note: wholeTextSchema.nullable(),
  next_time_state: nextTimeStateSchema,
  new_version_id: z.string().nullable(),
  new_version_number: z.int().nullable(),
  logged_by_member_id: z.string().nullable(),
});

const SELECT_COOKINGS = `
  SELECT cookings.id, cookings.recipe_id, cookings.version_id, cooked.version_number,
    cookings.cooked_at_ms, cookings.utc_offset_mins, cookings.verdict,
    CAST(cookings.change_note AS BLOB) AS change_note,
    CAST(cookings.next_time_note AS BLOB) AS next_time_note,
    cookings.next_time_state, cookings.new_version_id,
    made.version_number AS new_version_number, cookings.logged_by_member_id
  FROM cookings
  JOIN recipe_versions AS cooked
    ON cooked.household_id = cookings.household_id AND cooked.id = cookings.version_id
  LEFT JOIN recipe_versions AS made
    ON made.household_id = cookings.household_id AND made.id = cookings.new_version_id
  WHERE cookings.household_id = ?`;

export function findCooking(
  database: Database,
  household_id: string,
  cooking_id: string,
): Cooking | undefined {
  const row = database.get(`${SELECT_COOKINGS} AND cookings.id = ?`, household_id, cooking_id);
  return row && cookingRowSchema.parse(row);
}

/** One cooking, or a 404 if the household has none by that id. */
export function getCooking(database: Database, household_id: string, cooking_id: string): Cooking {
  const cooking = findCooking(database, household_id, cooking_id);
  if (!cooking) throw cookingNotFound();
  return cooking;
}

export function cookingNotFound(): ReplyError {
  return new ReplyError(404, 'That cooking is not in your recipe box.');
}

/** A page of a recipe's cookings, the latest cooked first. */
export function listCookings(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  cursor: string | undefined,
): CookingList {
  const { at_ms, id } = readTimeCursor(cursor);
  const rows = database.all(
    `${SELECT_COOKINGS} AND cookings.recipe_id = ?
       AND (cookings.cooked_at_ms, cookings.id) < (?, ?)
     ORDER BY cookings.cooked_at_ms DESC, cookings.id DESC LIMIT ?`,
    ...[household_id, recipe_id, at_ms, id, PAGE_SIZE + 1],
  );
  const { page, next_cursor } = pageOf(z.array(cookingRowSchema).parse(rows), (last) =>
    timeCursor({ at_ms: last.cooked_at_ms, id: last.id }),
  );
  return { cookings: page, next_cursor };
}

export type NewCooking = Pick<
  Cooking,
  | 'id'
  | 'recipe_id'
  | 'version_id'
  | 'cooked_at_ms'
  | 'utc_offset_mins'
  | 'verdict'
  | 'change_note'
  | 'next_time_note'
  | 'logged_by_member_id'
>;

export function insertCooking(database: Database, household_id: string, cooking: NewCooking): void {
  const { id, recipe_id, version_id, cooked_at_ms, utc_offset_mins, verdict } = cooking;
  const { change_note, next_time_note, logged_by_member_id } = cooking;
  database.run(
    `INSERT INTO cookings (household_id, id, recipe_id, version_id, cooked_at_ms, utc_offset_mins,
       verdict, change_note, next_time_note, next_time_state, logged_by_member_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ...[household_id, id, recipe_id, version_id, cooked_at_ms, utc_offset_mins, verdict],
    ...[change_note, next_time_note, stateOfNewNote(next_time_note), logged_by_member_id],
  );
}

export function stateOfNewNote(next_time_note: string | null): NextTimeState {
  return next_time_note === null ? 'none' : 'open';
}

export function updateCooking(database: Database, household_id: string, cooking: Cooking): void {
  const { id, cooked_at_ms, utc_offset_mins, verdict } = cooking;
  const { change_note, next_time_note, next_time_state } = cooking;
  database.run(
    `UPDATE cookings SET cooked_at_ms = ?, utc_offset_mins = ?, verdict = ?, change_note = ?,
       next_time_note = ?, next_time_state = ?
     WHERE household_id = ? AND id = ?`,
    ...[cooked_at_ms, utc_offset_mins, verdict, change_note, next_time_note, next_time_state],
    ...[household_id, id],
  );
}
