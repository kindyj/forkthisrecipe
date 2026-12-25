import { versionCheckSchema, type VersionCheck } from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database } from '../ports/index.ts';
import type { RecipeKey } from './versions.ts';

const checkRowSchema = z
  .object({ findings: z.string(), checked_at_ms: z.int() })
  .transform(({ findings, checked_at_ms }): VersionCheck | null => {
    const check = versionCheckSchema.safeParse({ ...parseObject(findings), checked_at_ms });
    return check.success ? check.data : null;
  });

function parseObject(text: string): object | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The latest check of a version, or null if it has had none. One that the schema no longer takes
 * counts as none, so that the version can still be read and checked again.
 */
export function findCheck(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version_id: string,
): VersionCheck | null {
  const row = database.get(
    `SELECT findings, checked_at_ms FROM version_checks
     WHERE household_id = ? AND recipe_id = ? AND version_id = ?`,
    ...[household_id, recipe_id, version_id],
  );
  return row ? checkRowSchema.parse(row) : null;
}

/**
 * Keeps a version's check in place of the one before. The AI's words are kept as JSON, which holds
 * every character: SQLite reads a text column only up to a NUL.
 */
export function saveCheck(
  database: Database,
  { household_id, recipe_id }: RecipeKey,
  version_id: string,
  { checked_at_ms, ...findings }: VersionCheck,
): void {
  database.run(
    `INSERT INTO version_checks (household_id, version_id, recipe_id, findings, checked_at_ms)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (household_id, version_id) DO UPDATE SET
       findings = excluded.findings,
       checked_at_ms = excluded.checked_at_ms`,
    ...[household_id, version_id, recipe_id, JSON.stringify(findings), checked_at_ms],
  );
}
