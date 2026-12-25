import { findReelVideo } from './facebook-video.ts';
import { isWithinAny } from './host-names.ts';
import { readOpenGraph } from './open-graph.ts';
import type { PageContent } from './page-reader.ts';
import { decodeEntities, MAX_TEXT_LENGTH, tidy } from './page-text.ts';

export const FACEBOOK_HOSTS = ['facebook.com', 'fb.com', 'fb.watch'];

const MAX_NAME_LENGTH = 200;
const VIDEO_ID = /^[1-9]\d{4,19}$/;
const CREATOR_ADDRESS = /^https:\/\/www\.facebook\.com\/([\w.-]+)\/videos\//;
/**
 * Who posted a video, in the data the page carries for its scripts. Facebook leaves it out for a
 * request without an `Accept` header, which the page reader sends.
 */
const VIDEO_OWNER = /"video_owner":\{[^{}]{0,300}?"name":("(?:[^"\\]|\\.){1,400}")/g;

const NOTHING: PageContent = {
  ...{ text: '', title: null, author_name: null, author_url: null },
  video: null,
};

/**
 * Reads a reel or video from the page's Open Graph tags (https://ogp.me). The title is
 * `<counts of views and reactions> | <the whole caption> | <the creator>`, where the counts can be
 * missing. The description is the start of the caption, so it shows where the caption begins in any
 * language, and without one there is no caption. The video is in the data the page carries for its
 * scripts. A page that does not say which reel it is, such as a sign-in page, or that says another
 * than its address names, gives no text and no video.
 */
export function pageFromFacebook(html: string, url?: string): PageContent {
  const properties = readOpenGraph(html);
  const own_address = decodeEntities(properties.get('og:url') ?? '').trim();
  const reel_id = findReelId(own_address);
  const asked_id = url && findReelId(url);
  if (!reel_id || (asked_id && asked_id !== reel_id)) return NOTHING;

  const title = tidy(properties.get('og:title') ?? '');
  const caption_start = tidy(properties.get('og:description') ?? '').replace(/\s*(?:\.{3}|…)$/, '');
  const video = findReelVideo(html, reel_id);
  const parts = splitTitle(html, title, caption_start);
  // A title may not have the caption. The description is then what there is of it, though on a page
  // without the reel's video it can be Facebook's own words, asking for a sign-in.
  const caption = parts.caption || (video ? caption_start : '');
  const { author_name } = parts;
  const creator_path = CREATOR_ADDRESS.exec(own_address)?.[1];
  return {
    text: caption.trim().slice(0, MAX_TEXT_LENGTH),
    // A reel has no title of its own, and its caption is the creator's wording.
    title: null,
    author_name: author_name?.slice(0, MAX_NAME_LENGTH) ?? null,
    author_url: creator_path === undefined ? null : `https://www.facebook.com/${creator_path}`,
    video,
  };
}

/** The id in the address of a reel or video on Facebook, in any of the forms it has. */
export function findReelId(address: string): string | undefined {
  const url = URL.parse(address);
  if (!url || !isWithinAny(url.hostname, FACEBOOK_HOSTS)) return undefined;
  const [first, second, third, fourth] = url.pathname.split('/').filter(Boolean);
  let video_id: string | null | undefined;
  if (first === 'reel' || first === 'reels') video_id = second;
  else if (first === 'watch' || first === 'video.php') video_id = url.searchParams.get('v');
  // `/<creator>/videos/<id>`, or with words from the caption before the id.
  else if (second === 'videos') video_id = fourth ?? third;
  return video_id && VIDEO_ID.test(video_id) ? video_id : undefined;
}

function splitTitle(
  html: string,
  title: string,
  caption_start: string,
): { caption: string; author_name: string | null } {
  const start = caption_start ? title.indexOf(caption_start) : -1;
  // Without the caption to tell where the counts end, only a name the page gives elsewhere is sure.
  if (start === -1) return { caption: '', author_name: findOwnerName(html, title, 0) };
  const rest = title.slice(start);
  const author_name =
    findOwnerName(html, rest, caption_start.length) ?? findLastName(rest, caption_start.length);
  return {
    caption: author_name === null ? rest : rest.slice(0, -author_name.length - 3),
    author_name,
  };
}

/**
 * The creator's name, which ends the title after a `|`, where the page gives it elsewhere too. The
 * caption and the name can have a `|` themselves, so this counts before what follows the last one.
 */
function findOwnerName(html: string, title_end: string, min_length: number): string | null {
  let owner_name = '';
  for (const [, quoted = ''] of html.matchAll(VIDEO_OWNER)) {
    const name = tidy(parseName(quoted));
    if (name.length > owner_name.length && isNameAtEnd(title_end, name, min_length)) {
      owner_name = name;
    }
  }
  return owner_name || null;
}

function findLastName(title_end: string, min_length: number): string | null {
  const last_name = title_end.slice(title_end.lastIndexOf('| ') + 2);
  return isNameAtEnd(title_end, last_name, min_length) ? last_name : null;
}

/** Whether a name ends the title. What is before it is at least so long, and may end in a line break. */
function isNameAtEnd(title_end: string, name: string, min_length: number): boolean {
  const mark = title_end.length - name.length - 3;
  return (
    mark >= min_length &&
    title_end.endsWith(name) &&
    /^\s\| $/.test(title_end.slice(mark, mark + 3))
  );
}

function parseName(quoted: string): string {
  try {
    return String(JSON.parse(quoted));
  } catch {
    return '';
  }
}
