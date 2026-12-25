import { readBoundedBody } from './bounded-body.ts';
import { PageError, type Page, type PageContent, type PageReader } from './page-reader.ts';
import { findPageSite } from './page-site.ts';
import { pageFromHtml, pageFromPlainText } from './page-text.ts';
import {
  publicFetch,
  untilAborted,
  type PublicFetchOptions,
  type PublicQuestion,
} from './public-fetch.ts';

const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10_000;

const QUESTION: PublicQuestion = {
  headers: {
    accept: 'text/html, text/plain;q=0.9',
    'user-agent': 'forkthisrecipe',
  },
  checkHop(url, from) {
    const site = from && findPageSite(from.hostname);
    if (site && findPageSite(url.hostname) !== site) throw new PageError('it leaves its site');
  },
};

/** Reads pages at addresses strangers type. */
export function httpsPageReader({
  timeout_ms = TIMEOUT_MS,
  ...options
}: PublicFetchOptions & { timeout_ms?: number } = {}): PageReader {
  const follow = publicFetch(options);

  async function read(first_url: string, signal: AbortSignal): Promise<Page> {
    const { url, response } = await follow(first_url, QUESTION, signal);
    return { url: url.href, ...(await readAnswer(response, url, signal)) };
  }

  return {
    readPage(url) {
      const signal = AbortSignal.timeout(timeout_ms);
      return untilAborted(signal, read(url, signal));
    },
  };
}

async function readAnswer(
  response: Response,
  { hostname, href: url }: URL,
  signal: AbortSignal,
): Promise<PageContent> {
  const site = findPageSite(hostname);
  const content_type = response.headers.get('content-type') ?? '';
  const media_type = content_type.split(';')[0]?.trim().toLowerCase();
  const is_html = media_type === 'text/html';
  if (!response.ok || !(is_html || (!site && media_type === 'text/plain'))) {
    await response.body?.cancel();
    throw new PageError(
      response.ok ? 'it is not a page of text' : `it answered ${response.status}`,
    );
  }
  const { bytes } = await readBoundedBody(response, MAX_BYTES, signal);
  const text = decoderFor(content_type).decode(bytes);
  const page = is_html
    ? (site ?? { pageFromHtml }).pageFromHtml(text, url)
    : pageFromPlainText(text);
  if (!page.text && !page.video) throw new PageError('it has no text');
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
