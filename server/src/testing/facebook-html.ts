/** A video a made-up Facebook page carries. A length that is left out is not on the page. */
export interface FacebookVideo {
  id: string;
  sd_url?: string | null;
  /** A test may give what is no address. */
  hd_url?: unknown;
  duration_ms?: number;
}

export const REEL_ID = '100200300400500';
export const REEL_URL = `https://www.facebook.com/reel/${REEL_ID}`;
export const PAGE_ADDRESS = `https://www.facebook.com/cook.example/videos/lentil-soup/${REEL_ID}/`;
export const REEL_VIDEO_URL =
  'https://video-abc1-1.xx.fbcdn.net/o1/v/t2/f2/m412/reel-sd.mp4?efg=e30%3D&oe=0A0A0A0A';
export const REEL_HD_URL =
  'https://video-abc1-1.xx.fbcdn.net/o1/v/t2/f2/m366/reel-hd.mp4?efg=e30%3D&oe=0A0A0A0A';
export const REEL_VIDEO: FacebookVideo = {
  id: REEL_ID,
  sd_url: REEL_VIDEO_URL,
  hd_url: REEL_HD_URL,
  duration_ms: 61_250,
};

const escapeTag = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('🍲', '&#x1f372;')
    .replaceAll('•', '&#x2022;');
const scriptOf = (value: unknown) =>
  `<script type="application/json" data-sjs>${JSON.stringify(value).replaceAll('<', '\\u003C')}</script>`;

/** The length and the files are in objects apart, each under the video's id. */
function story({ id, sd_url = null, hd_url = null, duration_ms }: FacebookVideo) {
  const files = {
    dash_manifest_xml_string: '<?xml version="1.0"?>\n<MPD></MPD>',
    browser_native_sd_url: sd_url,
    browser_native_hd_url: hd_url,
    id,
  };
  return {
    short_form_video_context: {
      video: { __typename: 'Video', id, playable_duration_in_ms: duration_ms },
      playback_video: { id, captions_url: null, videoDeliveryLegacyFields: files },
    },
  };
}

/**
 * A page of the shape Facebook answered with on 2026-12-25: the reel's own video first, and others
 * to watch next. All of its words are made up.
 */
export function facebookHtml(
  properties: { title?: string; description?: string; url?: string | undefined } = {},
  { owners = [], videos = [] }: { owners?: string[]; videos?: FacebookVideo[] } = {},
): string {
  const tags = Object.entries({ url: PAGE_ADDRESS, ...properties }).map(([name, value]) =>
    value === undefined ? '' : `<meta property="og:${name}" content="${escapeTag(value)}" />`,
  );
  const [own, ...others] = videos.map(story);
  const feed = { edges: others.map((node) => ({ node })) };
  const scripts = [
    ...owners.map((name) => ({
      video_owner: { __typename: 'User', id: '1', __isActor: 'User', name },
    })),
    { require: [['Bbox', { video: { creation_story: own }, viewer: { lasso_blue_feed: feed } }]] },
  ];
  return `<!DOCTYPE html><html><head><title>Facebook</title>${tags.join('')}</head>
    <body><div>Log in</div><script>{"message":"not this"}</script>
    ${scripts.map(scriptOf).join('\n')}</body></html>`;
}
