import { z } from 'zod';

import type { Ports, Reader, Transaction } from '../ports/index.ts';
import { wholeTextSchema } from '../whole-text.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Then the whole name is looked for again, since Kroger may have begun to sell it. */
const SAVED_FOR_MS = 30 * DAY_MS;
/** So that made-up names cannot fill the disk. */
export const MAX_SAVED_TERMS = 10_000;

const savedRowSchema = z.object({
  place: z.int(),
  found_term: wholeTextSchema,
  expires_at_ms: z.int(),
});

/** A saved term as a search read it. */
export interface SavedTerm {
  found_term: string;
  expires_at_ms: number;
}

/** What a search taught about a whole name: which shorter term found products, or null to forget. */
export type Lesson =
  | { whole_term: string; found_term: string }
  | { whole_term: string; found_term: null; read: SavedTerm };

/**
 * The shorter terms that found products in the last 30 days, each by the whole name's term it is
 * for. Most have none.
 */
export async function findSavedTerms(
  reader: Reader,
  { whole_terms, now_ms }: { whole_terms: string[]; now_ms: number },
): Promise<Map<string | undefined, SavedTerm>> {
  if (whole_terms.length === 0) return new Map();
  const wanted = whole_terms.map((_term, place) => `(${place}, $${place + 2})`).join(', ');
  const rows = await reader.all(
    `WITH wanted (place, whole_term) AS (VALUES ${wanted})
     SELECT wanted.place, CAST(saved.found_term AS BLOB) AS found_term, saved.expires_at_ms
     FROM wanted JOIN kroger_saved_terms AS saved ON saved.whole_term = wanted.whole_term
     WHERE saved.expires_at_ms > $1`,
    ...[now_ms, ...whole_terms],
  );
  return new Map(
    rows.map((row) => {
      const { place, ...saved } = savedRowSchema.parse(row);
      return [whole_terms[place], saved];
    }),
  );
}

/** Deletes the terms saved over 30 days ago. */
export async function deleteExpiredTerms(writer: Transaction, now_ms: number): Promise<void> {
  await writer.run('DELETE FROM kroger_saved_terms WHERE expires_at_ms <= $1', now_ms);
}

/** Keeps what searches taught, and deletes the expired terms and the oldest of too many. */
export async function saveTerms(
  { async_database, clock }: Pick<Ports, 'async_database' | 'clock'>,
  lessons: Lesson[],
): Promise<void> {
  if (lessons.length === 0) return;
  const now_ms = clock.now().getTime();
  await async_database.transaction(async (transaction) => {
    await deleteExpiredTerms(transaction, now_ms);
    for (const lesson of lessons) {
      const { whole_term, found_term } = lesson;
      if (found_term === null) {
        // Only what this search read: another may have saved a term since.
        await transaction.run(
          `DELETE FROM kroger_saved_terms
           WHERE whole_term = $1 AND found_term = $2 AND expires_at_ms = $3`,
          ...[whole_term, lesson.read.found_term, lesson.read.expires_at_ms],
        );
        continue;
      }
      await transaction.run('DELETE FROM kroger_saved_terms WHERE whole_term = $1', whole_term);
      await transaction.run(
        `INSERT INTO kroger_saved_terms (whole_term, found_term, expires_at_ms)
         VALUES ($1, $2, $3)`,
        ...[whole_term, found_term, now_ms + SAVED_FOR_MS],
      );
    }
    await transaction.run(
      `DELETE FROM kroger_saved_terms WHERE whole_term NOT IN (
         SELECT whole_term FROM kroger_saved_terms
         ORDER BY expires_at_ms DESC, whole_term LIMIT $1)`,
      MAX_SAVED_TERMS,
    );
  });
}
