export type ReadableLink = { kind: 'youtube' | 'web'; canonical_url: string };

const VIDEO_ID = /^[\w-]{11}$/;
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];
const NOT_YET_HOSTS = ['tiktok.com', 'instagram.com', 'instagr.am'];
const TRACKING_PARAMETER = /^(?:utm_.*|fbclid|gclid)$/i;

const NOT_A_LINK = 'That is not a link. Paste the whole address, starting with https://.';
const NOT_YET =
  'Links from TikTok and Instagram do not work yet. So far only YouTube and web pages do.';
const NOT_A_VIDEO = 'That YouTube link does not lead to one video. Paste the link of the video.';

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
  if (NOT_YET_HOSTS.some((name) => isWithin(host, name))) return { refusal: NOT_YET };
  if (isWithin(host, 'youtube.com') || isWithin(host, 'youtu.be')) {
    const video_id = findVideoId(url, host);
    if (video_id === undefined) return { refusal: NOT_A_VIDEO };
    return { kind: 'youtube', canonical_url: `https://www.youtube.com/watch?v=${video_id}` };
  }
  url.hostname = host;
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = withoutTracking(url.search);
  return { kind: 'web', canonical_url: url.href };
}

/** Whether every parameter of one address's query, with its value, is also in the other's. */
export function isQueryWithinOther(one_url: string, other_url: string): boolean {
  const [one, other] = [new URL(one_url).searchParams, new URL(other_url).searchParams];
  const isWithinQuery = (inner: URLSearchParams, outer: URLSearchParams) =>
    [...inner].every(([name, value]) => outer.has(name, value));
  return isWithinQuery(one, other) || isWithinQuery(other, one);
}

function isWithin(host: string, name: string): boolean {
  return host === name || host.endsWith(`.${name}`);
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
