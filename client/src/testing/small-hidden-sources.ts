import type { HiddenSource, Source } from '@forkthisrecipe/shared';

import { noContent, refusal, type RecordedRequest } from './recorded-server';

const PAGE_SIZE = 50;
const PATH = '/api/admin/hidden-sources';

type Requests = Pick<HiddenSource, 'removal_requests' | 'removal_request_count'>;

/** What the small server knows of removal requests, by the id of their source. */
export type SmallRemovalRequests = Map<string, Requests>;

/** Nothing for a path that is not about hidden sources. The last source is the newest. */
export function answerHiddenSources(
  sources: Source[],
  requests: SmallRemovalRequests,
  { url }: RecordedRequest,
): Response | undefined {
  const { pathname, searchParams } = new URL(url);
  if (!pathname.startsWith(PATH)) return undefined;
  const hidden = sources.filter(({ is_hidden }) => is_hidden).reverse();
  if (pathname === PATH) {
    const start = Number(searchParams.get('cursor') ?? 0);
    const end = start + PAGE_SIZE;
    const hidden_sources = hidden.slice(start, end).map((source): HiddenSource => {
      const { source_id, kind, title, creator_name, creator_url } = source;
      const asked = requests.get(source_id) ?? { removal_requests: [], removal_request_count: 0 };
      return { source_id, kind, url: source.url, title, creator_name, creator_url, ...asked };
    });
    return Response.json({ hidden_sources, next_cursor: end < hidden.length ? String(end) : null });
  }
  const source = hidden.find(({ source_id }) => pathname === `${PATH}/${source_id}/restore`);
  if (!source) return refusal(404, 'There is no such hidden page.');
  source.is_hidden = false;
  return noContent();
}
