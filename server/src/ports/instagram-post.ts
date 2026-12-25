import { z } from 'zod';

import type { PageVideo } from './page-reader.ts';
import { httpsAddress } from './page-recipe.ts';

export interface PostFacts {
  full_name: string | null;
  /** The post's own video, or null when it has none. */
  video: PageVideo | null;
}

const PLAYING_TIME =
  /\smediaPresentationDuration="PT(?:(\d{1,3})H)?(?:(\d{1,4})M)?(?:(\d{1,6}(?:\.\d{1,20})?)S)?"/;

const namedSchema = z.object({ user: z.object({ full_name: z.string().min(1) }) });
/**
 * Every version is the same whole file, an MP4 with its sound. The manifest beside them lists the
 * picture and the sound as files apart, so only the length is taken from it.
 */
const videoSchema = z.object({
  video_versions: z.array(z.object({ url: z.string() })).min(1),
  video_dash_manifest: z.string().nullish(),
});

/**
 * Finds what the page says of a post in the JSON it carries for its scripts, by the post's code. The
 * same page holds other posts of the creator, each under its own code.
 */
export function findPostFacts(html: string, code: string): PostFacts {
  let full_name: string | null = null;
  let video: PageVideo | null = null;
  for (const block of jsonBlocks(html)) {
    if (!block.includes(`"${code}"`)) continue;
    for (const node of nodesOf(parseJson(block))) {
      if (!('code' in node) || node.code !== code) continue;
      full_name ??= namedSchema.safeParse(node).data?.user.full_name ?? null;
      video ??= readVideo(node);
    }
  }
  return { full_name, video };
}

function readVideo(node: object): PageVideo | null {
  const { video_versions, video_dash_manifest } = videoSchema.safeParse(node).data ?? {};
  const url = httpsAddress(video_versions?.[0]?.url);
  return url === null ? null : { url, duration_secs: playingTime(video_dash_manifest ?? '') };
}

function playingTime(manifest: string): number | null {
  const [, hours = 0, mins = 0, secs = 0] = PLAYING_TIME.exec(manifest) ?? [];
  return Number(hours) * 3600 + Number(mins) * 60 + Number(secs) || null;
}

/** What is in each `<script type="application/json">`. One that never closes ends the search. */
function* jsonBlocks(html: string): Generator<string> {
  const opening_tag = /<script\s[^<>]*>/gi;
  for (let tag = opening_tag.exec(html); tag; tag = opening_tag.exec(html)) {
    const end = html.indexOf('</script', opening_tag.lastIndex);
    if (end === -1) return;
    if (tag[0].includes('type="application/json"')) yield html.slice(opening_tag.lastIndex, end);
    opening_tag.lastIndex = end;
  }
}

/** Every object in a value, from the outside in, however deep it goes. */
function* nodesOf(root: unknown): Generator<object> {
  let level = [root];
  while (level.length > 0) {
    const next_level: unknown[] = [];
    for (const value of level) {
      if (typeof value !== 'object' || value === null) continue;
      if (!Array.isArray(value)) yield value;
      for (const child of Object.values(value)) next_level.push(child);
    }
    level = next_level;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
