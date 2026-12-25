import type { PageContent } from './page-reader.ts';
import { MAX_TEXT_LENGTH, tidy } from './page-text.ts';

export const FACEBOOK_HOSTS = ['facebook.com', 'fb.com', 'fb.watch'];

const MAX_NAME_LENGTH = 200;
const CREATOR_ADDRESS = /^https:\/\/www\.facebook\.com\/([\w.-]+)\/videos\//;
/**
 * Who posted a video, in the data the page carries for its scripts. Facebook leaves it out for a
 * request without an `Accept` header, which the page reader sends.
 */
const VIDEO_OWNER = /"video_owner":\{[^{}]{0,300}?"name":("(?:[^"\\]|\\.){1,400}")/g;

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
  const author_name = findCreatorName(html, rest, caption_start.length);
  const caption = author_name === null ? rest : rest.slice(0, -author_name.length - 3);
  const creator_path = CREATOR_ADDRESS.exec(tidy(properties.get('og:url') ?? ''))?.[1];
  return {
    text: caption.trim().slice(0, MAX_TEXT_LENGTH),
    // A reel has no title of its own, and its caption is the creator's wording.
    title: null,
    author_name: author_name?.slice(0, MAX_NAME_LENGTH) ?? null,
    author_url: creator_path === undefined ? null : `https://www.facebook.com/${creator_path}`,
  };
}

/**
 * The creator's name, which ends the title after a `|`. The caption and the name can have one too,
 * so a name the page gives elsewhere counts first, and otherwise what follows the last one. The
 * caption is at least `min_length` long, and may end in a line break.
 */
function findCreatorName(html: string, title_end: string, min_length: number): string | null {
  const isNameThere = (name: string) => {
    const mark = title_end.length - name.length - 3;
    return mark >= min_length && /^\s\| $/.test(title_end.slice(mark, mark + 3));
  };
  let owner_name = '';
  for (const [, quoted = ''] of html.matchAll(VIDEO_OWNER)) {
    const name = tidy(parseName(quoted));
    if (name.length > owner_name.length && title_end.endsWith(name) && isNameThere(name)) {
      owner_name = name;
    }
  }
  if (owner_name) return owner_name;
  const last_name = title_end.slice(title_end.lastIndexOf('| ') + 2);
  return isNameThere(last_name) ? last_name : null;
}

function parseName(quoted: string): string {
  try {
    return String(JSON.parse(quoted));
  } catch {
    return '';
  }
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
