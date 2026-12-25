import { randomUUID } from 'node:crypto';

import {
  recipeContentSchema,
  type Credit,
  type RecipeContent,
  type Source,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database, Row } from '../ports/index.ts';
import type { ReadableLink } from './links.ts';

const sourceRowSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['youtube', 'web']),
    canonical_url: z.string(),
    title: z.string(),
    creator_name: z.string().nullable(),
    creator_url: z.string().nullable(),
    content: z.string(),
    is_hidden: z.int(),
    created_at_ms: z.int(),
  })
  .transform(({ id, canonical_url, content, is_hidden, ...columns }): Source => ({
    ...columns,
    source_id: id,
    url: canonical_url,
    content: recipeContentSchema.parse(JSON.parse(content)),
    is_hidden: is_hidden === 1,
  }));

const SELECT_SOURCE = `SELECT id, kind, canonical_url, title, creator_name, creator_url, content,
  is_hidden, created_at_ms FROM sources`;

function parseSource(row: Row | undefined): Source | undefined {
  return row && sourceRowSchema.parse(row);
}

export function findSource(database: Database, source_id: string): Source | undefined {
  return parseSource(database.get(`${SELECT_SOURCE} WHERE id = ?`, source_id));
}

export function findSourceByUrl(database: Database, canonical_url: string): Source | undefined {
  return parseSource(database.get(`${SELECT_SOURCE} WHERE canonical_url = ?`, canonical_url));
}

export function findCredit(database: Database, source_id: string): Credit | undefined {
  const source = findSource(database, source_id);
  if (!source) return undefined;
  const { kind, url, title, creator_name, creator_url, is_hidden } = source;
  return { source_id, kind, url, title, creator_name, creator_url, is_hidden };
}

export interface NewSource {
  link: ReadableLink;
  title: string;
  creator_name: string | null;
  creator_url: string | null;
  content: RecipeContent;
  now_ms: number;
}

/** Keeps a source. `member_id` may name somebody whose account was deleted while it was read. */
export function insertSource(database: Database, source: NewSource, member_id: string): Source {
  const id = randomUUID();
  const { link, title, creator_name, creator_url, content, now_ms } = source;
  database.run(
    `INSERT INTO sources (id, kind, canonical_url, title, creator_name, creator_url, content,
       created_at_ms, imported_by_member_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM members WHERE id = ?))`,
    ...[id, link.kind, link.canonical_url, title, creator_name, creator_url],
    ...[JSON.stringify(content), now_ms, member_id],
  );
  return {
    source_id: id,
    kind: link.kind,
    url: link.canonical_url,
    ...{ title, creator_name, creator_url, content },
    is_hidden: false,
    created_at_ms: now_ms,
  };
}
