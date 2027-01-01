import {
  MAX_SHOWN_REMOVAL_REQUESTS,
  type HiddenSource,
  type HiddenSourceList,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import { PAGE_SIZE, pageOf, readTimeCursor, timeCursor } from '../pages.ts';
import type { Database } from '../ports/index.ts';
import { wholeTextSchema } from '../whole-text.ts';

const hiddenRowsSchema = z.array(
  z.object({
    source_id: z.string(),
    kind: z.enum(['youtube', 'web']),
    url: z.string(),
    title: wholeTextSchema,
    creator_name: wholeTextSchema.nullable(),
    creator_url: z.string().nullable(),
    last_requested_at_ms: z.int(),
  }),
);

const requestRowsSchema = z.array(
  z.object({
    source_id: z.string(),
    reason: wholeTextSchema,
    requested_at_ms: z.int(),
    request_count: z.int(),
  }),
);

/**
 * A page of the hidden sources, the one asked about last first, each with its removal requests. One
 * that was hidden without a request comes after all others.
 */
export function listHiddenSources(
  database: Database,
  cursor: string | undefined,
): HiddenSourceList {
  const { at_ms, id } = readTimeCursor(cursor);
  const rows = database.all(
    `SELECT id AS source_id, kind, canonical_url AS url, CAST(title AS BLOB) AS title,
       CAST(creator_name AS BLOB) AS creator_name, creator_url, last_requested_at_ms
     FROM (SELECT sources.*, COALESCE((SELECT MAX(requested_at_ms) FROM removal_requests
         WHERE removal_requests.source_id = sources.id), 0) AS last_requested_at_ms
       FROM sources WHERE is_hidden = 1) AS hidden
     WHERE (last_requested_at_ms, id) < (?, ?)
     ORDER BY last_requested_at_ms DESC, id DESC LIMIT ?`,
    ...[at_ms, id, PAGE_SIZE + 1],
  );
  const { page, next_cursor } = pageOf(hiddenRowsSchema.parse(rows), (last) =>
    timeCursor({ at_ms: last.last_requested_at_ms, id: last.source_id }),
  );
  const requests = readNewestRequests(
    database,
    page.map(({ source_id }) => source_id),
  );
  const hidden_sources = page.map(({ last_requested_at_ms: _at_ms, ...source }): HiddenSource => {
    const own = requests.filter(({ source_id }) => source_id === source.source_id);
    return {
      ...source,
      removal_requests: own.map(({ reason, requested_at_ms }) => ({ reason, requested_at_ms })),
      removal_request_count: own[0]?.request_count ?? 0,
    };
  });
  return { hidden_sources, next_cursor };
}

/** The newest few requests of each source, each with how many its source has in all. */
function readNewestRequests(database: Database, source_ids: string[]) {
  if (source_ids.length === 0) return [];
  const rows = database.all(
    `SELECT source_id, CAST(reason AS BLOB) AS reason, requested_at_ms, request_count
     FROM (SELECT id, source_id, reason, requested_at_ms,
         ROW_NUMBER() OVER (PARTITION BY source_id ORDER BY requested_at_ms DESC, id DESC) AS place,
         COUNT(*) OVER (PARTITION BY source_id) AS request_count
       FROM removal_requests WHERE source_id IN (${source_ids.map(() => '?').join(', ')})) AS placed
     WHERE place <= ?
     ORDER BY requested_at_ms DESC, id DESC`,
    ...[...source_ids, MAX_SHOWN_REMOVAL_REQUESTS],
  );
  return requestRowsSchema.parse(rows);
}

/**
 * Undoes the hiding of a source and nothing else: its removal requests stay. Says whether there was
 * a hidden one by that id.
 */
export function restoreSource(database: Database, source_id: string): boolean {
  return database.transaction(() => {
    const hidden = database.get('SELECT id FROM sources WHERE id = ? AND is_hidden = 1', source_id);
    if (!hidden) return false;
    database.run('UPDATE sources SET is_hidden = 0 WHERE id = ?', source_id);
    return true;
  });
}
