import { useCallback, useRef, useState } from 'react';

import { useLoaded } from './use-loaded';

/** A page of a list, and the cursor of the one after it. */
export interface ListPage<Item> {
  items: Item[];
  next_cursor: string | null;
}

/**
 * A list read a page at a time, and read again whole while the screen is looked at, so that what
 * another member added shows. Memoise `readPage`: a new one starts afresh.
 */
export function usePages<Item>(readPage: (cursor?: string) => Promise<ListPage<Item>>) {
  const pages_wanted = useRef(1);
  const [is_reading_more, setIsReadingMore] = useState(false);

  const load = useCallback(async (): Promise<ListPage<Item>> => {
    let { items, next_cursor } = await readPage();
    for (let pages_read = 1; pages_read < pages_wanted.current && next_cursor; pages_read += 1) {
      const page: ListPage<Item> = await readPage(next_cursor);
      items = [...items, ...page.items];
      next_cursor = page.next_cursor;
    }
    return { items, next_cursor };
  }, [readPage]);
  const { loaded, problem, reload } = useLoaded(load);

  async function readMore() {
    pages_wanted.current += 1;
    setIsReadingMore(true);
    await reload();
    setIsReadingMore(false);
  }

  const has_more = loaded !== undefined && loaded.next_cursor !== null;
  return { items: loaded?.items, has_more, is_reading_more, readMore, problem, reload };
}
