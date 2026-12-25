import { pageRequestSchema } from '@forkthisrecipe/shared';
import type { Request } from 'express';
import { z } from 'zod';

import { parseAddress, ReplyError } from './reply-error.ts';

export const PAGE_SIZE = 50;

/** The place in a list ordered by a time and then an id. */
export interface TimePlace {
  at_ms: number;
  id: string;
}

const timePlaceSchema = z.object({ at_ms: z.coerce.number().int(), id: z.string() });

/** The cursor a request sent, if any. */
export function sentCursor(request: Request): string | undefined {
  return parseAddress(pageRequestSchema, request.query).cursor;
}

/** Reads a cursor `timeCursor` wrote. Without one, the place before the newest row. */
export function readTimeCursor(cursor: string | undefined): TimePlace {
  if (cursor === undefined) return { at_ms: Number.MAX_SAFE_INTEGER, id: '' };
  const [, at_ms, id] = /^(\d{1,15})_([\w-]+)$/.exec(cursor) ?? [];
  const place = timePlaceSchema.safeParse({ at_ms, id });
  if (!place.success) throw new ReplyError(400, 'cursor: Send back a cursor this list gave.');
  return place.data;
}

export function timeCursor({ at_ms, id }: TimePlace): string {
  return `${at_ms}_${id}`;
}

/**
 * Cuts to a page what was read with one row more than a page holds, which tells whether another
 * page follows.
 */
export function pageOf<Item>(items: Item[], cursorOf: (last: Item) => string) {
  const page = items.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  const next_cursor = items.length > PAGE_SIZE && last !== undefined ? cursorOf(last) : null;
  return { page, next_cursor };
}
