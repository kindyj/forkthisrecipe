/** What a made-up Instagram page says. The defaults are a reel by Cook Example. */
export interface InstagramPost {
  code?: string;
  caption?: string;
  full_name?: string;
  username?: string;
  /** Absent for a photo. */
  video_url?: string;
  duration?: string;
  /** The Open Graph tags, in place of those that go with the rest. Undefined leaves one out. */
  tags?: Partial<Record<'title' | 'description' | 'url', string | undefined>>;
  /** Whether the page carries the post in the data for its scripts. */
  has_script_data?: boolean;
}

export const POST_CODE = 'AbC-12_xYz9';
export const POST_VIDEO_URL =
  'https://scontent-abc1-1.cdninstagram.com/o1/v/t16/reel.mp4?efg=e30%3D&oe=0A0A0A0A';

const escapeTag = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('@', '&#064;');
const escapeScript = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003C');

function scriptData({ code, caption, full_name, username, video_url, duration }: InstagramPost) {
  const user = { pk: '1', username };
  const other_post = {
    code: 'OtherPost_1',
    media_type: 2,
    user,
    caption: { text: 'Another post: 1 kg of nothing.' },
  };
  const post = {
    user: { ...user, full_name },
    code,
    media_type: video_url ? 2 : 1,
    caption: caption === '' ? null : { text: caption },
    polaris_ordered_timeline_connection: { edges: [{ node: other_post }] },
    ...(video_url && {
      has_audio: true,
      video_dash_manifest: `<?xml version="1.0"?>\n<MPD type="static" mediaPresentationDuration="${duration}"><Period></Period></MPD>`,
      video_versions: [101, 102, 103].map((type) => ({ type, url: video_url })),
    }),
  };
  const media = { __typename: 'Media', code, if_not_gated_logged_out: post };
  const answer = { __bbox: { complete: true, answer: { xig_polaris_media: media } } };
  return {
    require: [['ScheduledServerJS', 'handle', null, [{ __bbox: { require: [answer] } }]]],
  };
}

/** A page of the shape Instagram answered with on 2026-12-25. All of its words are made up. */
export function instagramHtml(given: InstagramPost = {}): string {
  const post = {
    code: POST_CODE,
    caption: 'Toast.',
    full_name: 'Cook Example',
    username: 'cook.example',
    duration: 'PT61.25S',
    ...given,
  };
  const { code, caption, full_name, username, video_url, tags, has_script_data = true } = post;
  const quoted = caption && `: "${caption}"`;
  const properties = {
    title: `${full_name} on Instagram${quoted}`,
    description: `1,200 likes, 34 comments - ${username} on June 1, 2026${quoted}. `,
    url: `https://www.instagram.com/${username}/${video_url ? 'reel' : 'p'}/${code}/`,
    ...tags,
  };
  const meta = Object.entries(properties).map(([name, value]) =>
    value === undefined ? '' : `<meta property="og:${name}" content="${escapeTag(value)}" />`,
  );
  const scripts = [{ require: [['Other', { code: 'en_US' }]] }];
  const all = has_script_data ? [...scripts, scriptData(post)] : scripts;
  return `<!DOCTYPE html><html><head><title>Instagram</title>${meta.join('\n')}</head><body>
    ${all.map((value) => `<script type="application/json" data-sjs>${escapeScript(value)}</script>`).join('\n')}
    <div>Log in</div></body></html>`;
}
