import type { PageContent } from './page-reader.ts';
import { MAX_TEXT_LENGTH, tidy } from './page-text.ts';

export const FACEBOOK_HOSTS = ['facebook.com', 'fb.watch'];

const MAX_NAME_LENGTH = 200;
const CREATOR_ADDRESS = /^https:\/\/www\.facebook\.com\/([\w.-]+)\/videos\//;

/**
 * Reads the caption of a reel or video from the page's Open Graph tags (https://ogp.me). The title
 * is `<counts of views and reactions> | <the whole caption> | <the creator>`, where the counts can
 * be missing. The description is the start of the caption, so it shows where the caption begins in
 * any language. A page without one, such as a sign-in page, gives no text.
 */
export function pageFromFacebook(html: string): PageContent {
  const properties = readOpenGraph(html);
  const title = tidy(properties.get('og:title') ?? '');
  const caption_start = tidy(properties.get('og:description') ?? '').replace(/\s*(?:\.{3}|…)$/, '');
  const start = caption_start ? title.indexOf(caption_start) : -1;
  if (start === -1) return { text: '', title: null, author_name: null, author_url: null };

  const rest = title.slice(start);
  const end = rest.lastIndexOf(' | ');
  const creator_path = CREATOR_ADDRESS.exec(tidy(properties.get('og:url') ?? ''))?.[1];
  return {
    text: (end === -1 ? rest : rest.slice(0, end)).slice(0, MAX_TEXT_LENGTH),
    // A reel has no title of its own, and its caption is the creator's wording.
    title: null,
    author_name: end === -1 ? null : rest.slice(end + 3).slice(0, MAX_NAME_LENGTH) || null,
    author_url: creator_path === undefined ? null : `https://www.facebook.com/${creator_path}`,
  };
}

/** The first of each `og:` property, as it is written in the page. */
function readOpenGraph(html: string): Map<string, string> {
  const properties = new Map<string, string>();
  // A tag ends at the next `<` too, so that the time this takes grows only with the page's length.
  for (const [tag] of html.matchAll(/<meta\s[^<>]*>/gi)) {
    const name = /\sproperty="(og:[a-z:_]+)"/i.exec(tag)?.[1];
    const content = /\scontent="([^"]*)"/i.exec(tag)?.[1];
    if (name && content !== undefined && !properties.has(name)) properties.set(name, content);
  }
  return properties;
}
