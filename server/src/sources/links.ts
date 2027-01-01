import { isDeepStrictEqual } from 'node:util';

import { FACEBOOK_HOSTS, findReelId, INSTAGRAM_HOSTS, isWithinAny } from '../ports/index.ts';

export type ReadableLink = { kind: 'youtube' | 'web'; canonical_url: string };

const VIDEO_ID = /^[\w-]{11}$/;
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];
const SHARE_CODE = /^[\w-]{1,100}$/;
const FB_WATCH_PATH = /^(?:v\/)?[\w-]{2,100}$/;
const REEL_START = 'https://www.facebook.com/reel/';
/** Eleven characters for a public post, fewer for the oldest and more for a private one. */
const POST_CODE = /^[\w-]{5,40}$/;
const POST_KINDS = ['p', 'reel', 'reels', 'tv'];
const INSTAGRAM_NAME = /^[\w.]{1,30}$/;
/** Instagram's own words in a path, which are no creator and no code. */
const INSTAGRAM_WORDS = [
  ...['about', 'accounts', 'api', 'audio', 'challenge', 'developer', 'direct', 'emails', 'explore'],
  ...['graphql', 'highlights', 'legal', 'locations', 'oauth', 'popular', 'press', 'session'],
  ...['share', 'stories', 'tags', 'topics', 'web', ...POST_KINDS],
];
const INSTAGRAM_START = 'https://www.instagram.com/';
const POST_START = `${INSTAGRAM_START}p/`;
const NOT_YET_HOSTS = ['tiktok.com'];
const TRACKING_PARAMETER = /^(?:utm_.*|fbclid|gclid)$/i;

const NOT_A_LINK = 'That is not a link. Paste the whole address, starting with https://.';
const NOT_YET = 'Links from TikTok do not work yet.';
const NOT_A_VIDEO = 'That YouTube link does not lead to one video. Paste the link of the video.';
const NOT_A_REEL =
  'That Facebook link does not lead to one reel or video. Paste the link of the reel.';
const NOT_A_POST =
  'That Instagram link does not lead to one post or reel. Paste the link of the post.';

/**
 * Reads a link somebody pasted. Links to the same video or page come out the same, which is how one
 * reading of it serves everybody. A link that cannot be read gives the reason to show.
 */
export function readLink(text: string): ReadableLink | { refusal: string } {
  const url = URL.parse(text.trim());
  if (url?.protocol !== 'https:' || url.username || url.password || url.port) {
    return { refusal: NOT_A_LINK };
  }
  const host = url.hostname.replace(/\.$/, '');
  if (isWithinAny(host, NOT_YET_HOSTS)) return { refusal: NOT_YET };
  if (isWithinAny(host, ['youtube.com', 'youtu.be'])) {
    const video_id = findVideoId(url, host);
    if (video_id === undefined) return { refusal: NOT_A_VIDEO };
    return { kind: 'youtube', canonical_url: `https://www.youtube.com/watch?v=${video_id}` };
  }
  if (isFacebookHost(host)) {
    const canonical_url = findReelUrl(url, host);
    return canonical_url === undefined ? { refusal: NOT_A_REEL } : { kind: 'web', canonical_url };
  }
  if (isInstagramHost(host)) {
    const canonical_url = findPostUrl(url);
    return canonical_url === undefined ? { refusal: NOT_A_POST } : { kind: 'web', canonical_url };
  }
  url.hostname = host;
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = withoutTracking(url.search);
  return { kind: 'web', canonical_url: url.href };
}

/**
 * Whether every parameter of one address's query is also in the other's, with the same values. The
 * parameters may be in any order, but the values of a repeated one may not: a site can read the
 * first or the last.
 */
export function isQueryWithinOther(one_url: string, other_url: string): boolean {
  const [one, other] = [valuesByName(one_url), valuesByName(other_url)];
  const isWithinQuery = (inner: Map<string, string[]>, outer: Map<string, string[]>) =>
    [...inner].every(([name, values]) => isDeepStrictEqual(values, outer.get(name)));
  return isWithinQuery(one, other) || isWithinQuery(other, one);
}

/** The values of each parameter in an address's query, in their order, as `decodeToBytes` has them. */
function valuesByName(address: string): Map<string, string[]> {
  const values_by_name = new Map<string, string[]>();
  for (const parameter of new URL(address).search.slice(1).split('&').filter(Boolean)) {
    const [name = '', ...value_parts] = parameter.split('=').map(decodeToBytes);
    const values = values_by_name.get(name) ?? [];
    values.push(value_parts.join('='));
    values_by_name.set(name, values);
  }
  return values_by_name;
}

/**
 * Decodes a part of a query to one character for each byte. `URLSearchParams` decodes to text, where
 * all bytes that are not valid UTF-8 become the same character.
 */
function decodeToBytes(encoded: string): string {
  return encoded
    .replaceAll('+', ' ')
    .replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** A site whose posts can be videos, as the member is told of it. */
export interface PostSite {
  /** What one of its posts is called. */
  post_name: string;
  /** Whether each post is a video, so that a page without one has left it out. */
  is_always_video: boolean;
}

/** The site of the post at an address, if it is on one. */
export function findPostSite(address: string): PostSite | undefined {
  const host = new URL(address).hostname;
  if (isFacebookHost(host)) return { post_name: 'Facebook reel', is_always_video: true };
  if (isInstagramHost(host)) return { post_name: 'Instagram post', is_always_video: false };
  return undefined;
}

function isFacebookHost(host: string): boolean {
  return isWithinAny(host, FACEBOOK_HOSTS);
}

function isInstagramHost(host: string): boolean {
  return isWithinAny(host, INSTAGRAM_HOSTS);
}

/** Whether an address is a share link on Facebook or Instagram, which only leads to a post's own. */
export function isShareLink({ canonical_url }: ReadableLink): boolean {
  const host = new URL(canonical_url).hostname;
  if (isFacebookHost(host)) return !canonical_url.startsWith(REEL_START);
  return isInstagramHost(host) && !canonical_url.startsWith(POST_START);
}

/**
 * The one address of an Instagram post, or of the share link that leads to it. Instagram answers for
 * a reel under `/p/` too, so a post needs no other form.
 */
function findPostUrl(url: URL): string | undefined {
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'share') {
    const [code = '', ...kinds] = parts.slice(1).reverse();
    const is_share = SHARE_CODE.test(code) && ['', 'p', 'reel'].includes(kinds.join('/'));
    // `/share/p` and `/share/reel` have lost their code.
    if (!is_share || (kinds.length === 0 && POST_KINDS.includes(code))) return undefined;
    return `${INSTAGRAM_START}${parts.join('/')}`;
  }
  // `/<creator>/reel/<code>` or without the creator.
  const is_word = (part: string) => INSTAGRAM_WORDS.includes(part.toLowerCase());
  const [creator] = parts.length === 3 ? parts.splice(0, 1) : [];
  if (creator !== undefined && (is_word(creator) || !INSTAGRAM_NAME.test(creator))) {
    return undefined;
  }
  const [kind = '', code = ''] = parts;
  if (is_word(code)) return undefined;
  const is_post = parts.length === 2 && POST_KINDS.includes(kind) && POST_CODE.test(code);
  return is_post ? `${POST_START}${code}` : undefined;
}

/**
 * The one address of a reel or video, which Facebook answers for both, or of the short link that
 * leads to it. Its mobile site is left out, because it asks every visitor to sign in.
 */
function findReelUrl(url: URL, host: string): string | undefined {
  const parts = url.pathname.split('/').filter(Boolean);
  const [first = '', second = '', third = ''] = parts;
  if (isWithinAny(host, ['fb.watch'])) {
    const path = parts.join('/');
    return FB_WATCH_PATH.test(path) ? `https://fb.watch/${path}` : undefined;
  }
  if (first === 'share') {
    const is_video = ['r', 'v'].includes(second) && SHARE_CODE.test(third);
    return is_video ? `https://www.facebook.com/share/${second}/${third}` : undefined;
  }
  const reel_id = findReelId(url.href);
  return reel_id && `${REEL_START}${reel_id}`;
}

function findVideoId(url: URL, host: string): string | undefined {
  const [, first = '', second = ''] = url.pathname.split('/');
  let video_id: string | null = null;
  if (host === 'youtu.be') video_id = first;
  else if (YOUTUBE_HOSTS.includes(host)) {
    if (first === 'watch') video_id = url.searchParams.get('v');
    if (first === 'shorts') video_id = second;
  }
  return video_id !== null && VIDEO_ID.test(video_id) ? video_id : undefined;
}

/** Works on the text, so that the parameters that stay keep their spelling. */
function withoutTracking(search: string): string {
  return search
    .slice(1)
    .split('&')
    .filter((parameter) => !TRACKING_PARAMETER.test(parameter.split('=')[0] ?? ''))
    .join('&');
}
