import { lookup } from 'node:dns/promises';

import { PageError } from './page-reader.ts';
import {
  publicRequest,
  resolvePublicHost,
  type ResolveHost,
  type SendPageRequest,
} from './public-request.ts';
import { failureName } from './send-request.ts';

const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

const resolveWithSystem: ResolveHost = async (host) =>
  (await lookup(host, { all: true })).map(({ address }) => address);

export interface PublicFetchOptions {
  sendRequest?: SendPageRequest;
  resolveHost?: ResolveHost;
  timeout_ms?: number;
}

export interface PublicQuestion {
  headers: Record<string, string>;
  /** Refuses an address, by throwing, before anything is asked of it. `from` led to it, if any did. */
  checkHop: (url: URL, from?: URL) => void;
}

/**
 * Fetches from addresses strangers give, so it goes only to public machines, over HTTPS, and looks
 * at every redirect as it does at the first address.
 */
export function publicFetch({
  resolveHost = resolveWithSystem,
  sendRequest = publicRequest(resolveHost),
}: PublicFetchOptions) {
  return async function follow(
    first_url: string,
    { headers, checkHop }: PublicQuestion,
    signal: AbortSignal,
  ): Promise<{ url: URL; response: Response }> {
    let url = checkUrl(first_url);
    checkHop(url);
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      // The connection checks again, but not an address in place of a name.
      await resolvePublicHost(url.hostname.replace(/^\[|\]$/g, ''), resolveHost);
      const response = await sendRequest(url.href, { headers, signal });
      if (!REDIRECT_STATUSES.includes(response.status)) return { url, response };
      await response.body?.cancel();
      const from = url;
      url = checkUrl(response.headers.get('location') ?? '', from);
      checkHop(url, from);
    }
    throw new PageError('it redirects too many times');
  };
}

/** Gives up on some work once `signal` does. Whatever goes wrong is a `PageError`. */
export async function untilAborted<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  try {
    // Looking up a name cannot be aborted, so the limit is also raced against everything.
    return await Promise.race([work, rejectOnAbort(signal)]);
  } catch (error) {
    if (error instanceof PageError) throw error;
    throw new PageError(`it could not be reached (${failureName(error)})`);
  }
}

function checkUrl(address: string, base?: URL): URL {
  const url = URL.parse(address, base);
  if (!url) throw new PageError('the address cannot be read');
  if (url.protocol !== 'https:') throw new PageError('it is not https');
  if (url.username || url.password) throw new PageError('the address holds a name or password');
  if (url.port) throw new PageError('it is on an unusual port');
  return url;
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}
