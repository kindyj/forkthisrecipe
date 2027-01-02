const PAGE_SIZE = 50;

/** A cursor here is the place of the page's first item. */
export function pageOf<Item>(items: Item[], cursor: string | null) {
  const start = Number(cursor ?? 0);
  const end = start + PAGE_SIZE;
  return { items: items.slice(start, end), next_cursor: end < items.length ? String(end) : null };
}
