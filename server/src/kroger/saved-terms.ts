import { z } from 'zod';

import type { Ports } from '../ports/index.ts';
import { wholeTextSchema } from '../whole-text.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Then the whole name is looked for again, since Kroger may have begun to sell it. */
const SAVED_FOR_MS = 30 * DAY_MS;
/** So that made-up names cannot fill the disk. */
export const MAX_SAVED_TERMS = 10_000;

const savedRowSchema = z.object({ found_term: wholeTextSchema });

type SavingPorts = Pick<Ports, 'database' | 'clock'>;

/** What a search taught about a whole name: which shorter term found products, or null to forget. */
export interface Lesson {
  whole_term: string;
  found_term: string | null;
}

/** The shorter term that found products for a whole name's term in the last 30 days, if any. */
export function savedTerm({ database, clock }: SavingPorts, whole_term: string) {
  const row = database.get(
    `SELECT CAST(found_term AS BLOB) AS found_term FROM kroger_saved_terms
     WHERE whole_term = ? AND expires_at_ms > ?`,
    ...[whole_term, clock.now().getTime()],
  );
  return row && savedRowSchema.parse(row).found_term;
}

/** Deletes the terms saved over 30 days ago. */
export function deleteExpiredTerms({ database, clock }: SavingPorts): void {
  database.run('DELETE FROM kroger_saved_terms WHERE expires_at_ms <= ?', clock.now().getTime());
}

/** Keeps what searches taught, and deletes the expired terms and the oldest of too many. */
export function saveTerms(ports: SavingPorts, lessons: Lesson[]): void {
  if (lessons.length === 0) return;
  const { database, clock } = ports;
  const expires_at_ms = clock.now().getTime() + SAVED_FOR_MS;
  database.transaction(() => {
    deleteExpiredTerms(ports);
    for (const { whole_term, found_term } of lessons) {
      database.run('DELETE FROM kroger_saved_terms WHERE whole_term = ?', whole_term);
      if (found_term === null) continue;
      database.run(
        'INSERT INTO kroger_saved_terms VALUES (?, ?, ?)',
        ...[whole_term, found_term, expires_at_ms],
      );
    }
    database.run(
      `DELETE FROM kroger_saved_terms WHERE whole_term IN (
         SELECT whole_term FROM kroger_saved_terms ORDER BY expires_at_ms DESC LIMIT -1 OFFSET ?)`,
      MAX_SAVED_TERMS,
    );
  });
}
