import { versionCheckSchema, type VersionCheck } from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database } from '../ports/index.ts';
import type { RecipeKey } from './versions.ts';

const checkRowSchema = z
  .object({ summary: z.string(), findings: z.string(), checked_at_ms: z.int() })
  .transform(({ findings, ...columns }) =>
    versionCheckSchema.parse({ ...columns, findings: JSON.parse(findings) }),
  );

/** The latest check of a version, or null if it has had none. */
export function findCheck(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version_id: string,
): VersionCheck | null {
  const row = database.get(
    `SELECT summary, findings, checked_at_ms FROM version_checks
     WHERE household_id = ? AND recipe_id = ? AND version_id = ?`,
    ...[household_id, recipe_id, version_id],
  );
  return row ? checkRowSchema.parse(row) : null;
}

/** Keeps a version's check in place of the one before. */
export function saveCheck(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version_id: string,
  { summary, findings, checked_at_ms }: VersionCheck,
): void {
  database.run(
    `INSERT INTO version_checks
       (household_id, version_id, recipe_id, summary, findings, checked_at_ms)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (household_id, version_id) DO UPDATE SET
       summary = excluded.summary,
       findings = excluded.findings,
       checked_at_ms = excluded.checked_at_ms`,
    ...[household_id, version_id, recipe_id, summary, JSON.stringify(findings), checked_at_ms],
  );
}
