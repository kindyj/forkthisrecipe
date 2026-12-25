import { lookup } from 'node:dns/promises';

import { readBoundedBody } from './bounded-body.ts';
import { PageError, type Page, type PageContent, type PageReader } from './page-reader.ts';
import { findPageSite, type PageSite } from './page-site.ts';
import { pageFromHtml, pageFromPlainText } from './page-text.ts';
import {
  publicRequest,
  resolvePublicHost,
  type ResolveHost,
  type SendPageRequest,
} from './public-request.ts';
import { failureName } from './send-request.ts';

const MAX_REDIRECTS = 3;
const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10_000;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

const resolveWithSystem: ResolveHost = async (host) =>
  (await lookup(host, { all: true })).map(({ address }) => address);

interface PageReaderOptions {
  sendRequest?: SendPageRequest;
  resolveHost?: ResolveHost;
  timeout_ms?: number;
}

/** Reads pages at addresses strangers type, so it goes only to public machines, over HTTPS. */
export function httpsPageReader({
  resolveHost = resolveWithSystem,
  sendRequest = publicRequest(resolveHost),
  timeout_ms = TIMEOUT_MS,
}: PageReaderOptions = {}): PageReader {
  async function follow(first_url: string, signal: AbortSignal): Promise<Page> {
    let url = checkUrl(first_url);
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const site = findPageSite(url.hostname);
      // The connection checks again, but not an address in place of a name.
      await resolvePublicHost(url.hostname.replace(/^\[|\]$/g, ''), resolveHost);
      const response = await sendRequest(url.href, {
        headers: {
          accept: 'text/html, text/plain;q=0.9',
          'user-agent': 'forkthisrecipe',
        },
        signal,
      });
      if (!REDIRECT_STATUSES.includes(response.status)) {
        return { url: url.href, ...(await readAnswer(response, site)) };
      }
      await response.body?.cancel();
      url = checkUrl(response.headers.get('location') ?? '', url);
      if (site && findPageSite(url.hostname) !== site) throw new PageError('it leaves its site');
    }
    throw new PageError('it redirects too many times');
  }

  return {
    async readPage(url) {
      const signal = AbortSignal.timeout(timeout_ms);
      try {
        // Looking up a name cannot be aborted, so the limit is also raced against everything.
        return await Promise.race([follow(url, signal), rejectOnAbort(signal)]);
      } catch (error) {
        if (error instanceof PageError) throw error;
        throw new PageError(`it could not be reached (${failureName(error)})`);
      }
    },
  };
}

function checkUrl(address: string, base?: URL): URL {
  const url = URL.parse(address, base);
  if (!url) throw new PageError('the address cannot be read');
  if (url.protocol !== 'https:') throw new PageError('it is not https');
  if (url.username || url.password) throw new PageError('the address holds a name or password');
  if (url.port) throw new PageError('it is on an unusual port');
  return url;
}

async function readAnswer(response: Response, site?: PageSite): Promise<PageContent> {
  const content_type = response.headers.get('content-type') ?? '';
  const media_type = content_type.split(';')[0]?.trim().toLowerCase();
  const is_html = media_type === 'text/html';
  if (!response.ok || !(is_html || (!site && media_type === 'text/plain'))) {
    await response.body?.cancel();
    throw new PageError(
      response.ok ? 'it is not a page of text' : `it answered ${response.status}`,
    );
  }
  const { bytes } = await readBoundedBody(response, MAX_BYTES);
  const text = decoderFor(content_type).decode(bytes);
  const page = is_html ? (site ?? { pageFromHtml }).pageFromHtml(text) : pageFromPlainText(text);
  if (!page.text) throw new PageError('it has no text');
  return page;
}

function decoderFor(content_type: string): TextDecoder {
  const charset = /charset="?([\w-]+)/i.exec(content_type)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset);
  } catch {
    return new TextDecoder();
  }
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}
