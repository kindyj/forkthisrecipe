import { z } from 'zod';

/**
 * Text selected as a blob, which keeps what follows a NUL: SQLite reads text only up to one. The
 * query says `CAST(column AS BLOB)`.
 */
export const wholeTextSchema = z
  .instanceof(Uint8Array)
  .transform((bytes) => Buffer.from(bytes).toString('utf8'));
