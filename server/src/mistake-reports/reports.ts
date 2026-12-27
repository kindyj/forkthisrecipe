import { reportOutcomeSchema, type ReportOutcome } from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database } from '../ports/index.ts';
import type { RecipeKey } from '../recipes/index.ts';

const reportRowSchema = z.object({
  id: z.string(),
  recipe_id: z.string(),
  mistake_key: z.string(),
  outcome: reportOutcomeSchema,
});

export type Report = z.infer<typeof reportRowSchema>;

/** The household's report by that id, or else its report of the same mistake in the recipe. */
export function findReport(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  { id, mistake_key }: Pick<Report, 'id' | 'mistake_key'>,
): Report | undefined {
  const row = database.get(
    `SELECT id, recipe_id, mistake_key, outcome FROM mistake_reports
     WHERE household_id = ? AND (id = ? OR (recipe_id = ? AND mistake_key = ?))
     ORDER BY id = ? DESC LIMIT 1`,
    ...[household_id, id, recipe_id, mistake_key, id],
  );
  return row && reportRowSchema.parse(row);
}

/** Keeps a report before its source is read again. */
export function insertReport(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  report: { id: string; mistake_key: string; member_id: string; now_ms: number },
): void {
  const { id, mistake_key, member_id, now_ms } = report;
  database.run(
    `INSERT INTO mistake_reports (household_id, id, recipe_id, mistake_key, outcome,
       reported_at_ms, reported_by_member_id)
     VALUES (?, ?, ?, ?, 'not_read', ?, ?)`,
    ...[household_id, id, recipe_id, mistake_key, now_ms, member_id],
  );
}

/** Records that a new reading did not bear a report out, unless it was confirmed meanwhile. */
export function setNotConfirmed(database: Database, household_id: string, id: string): void {
  database.run(
    `UPDATE mistake_reports SET outcome = 'not_confirmed'
     WHERE household_id = ? AND id = ? AND outcome <> 'confirmed'`,
    ...[household_id, id],
  );
}

export function findOutcome(
  database: Database,
  household_id: string,
  id: string,
): ReportOutcome | undefined {
  const row = database.get(
    'SELECT outcome FROM mistake_reports WHERE household_id = ? AND id = ?',
    ...[household_id, id],
  );
  return row && z.object({ outcome: reportOutcomeSchema }).parse(row).outcome;
}

interface SharedMistake {
  source_id: string;
  mistake_key: string;
}

/**
 * Whether a second member has reported the same mistake in a source: somebody else, of another
 * household, whose account is still there. This and `confirmReports` look across households, since a
 * source is everybody's. Nothing about the other report leaves here but that there is one.
 */
export function isReportedElsewhere(
  database: Database,
  { source_id, mistake_key }: SharedMistake,
  member: { id: string; household_id: string },
): boolean {
  const row = database.get(
    `SELECT 1 FROM mistake_reports AS reports
     JOIN recipes ON recipes.household_id = reports.household_id AND recipes.id = reports.recipe_id
     WHERE recipes.source_id = ? AND reports.mistake_key = ? AND reports.outcome <> 'confirmed'
       AND reports.household_id <> ? AND reports.reported_by_member_id <> ?
     LIMIT 1`,
    ...[source_id, mistake_key, member.household_id, member.id],
  );
  return row !== undefined;
}

/** Records that a mistake is put right, so that no report of it counts towards another change. */
export function confirmReports(
  database: Database,
  { source_id, mistake_key }: SharedMistake,
): void {
  database.run(
    `UPDATE mistake_reports SET outcome = 'confirmed'
     WHERE mistake_key = ? AND (household_id, recipe_id) IN (
       SELECT household_id, id FROM recipes WHERE source_id = ?)`,
    ...[mistake_key, source_id],
  );
}
