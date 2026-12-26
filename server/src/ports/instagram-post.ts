import { z } from 'zod';

import type { PageVideo } from './page-reader.ts';
import { httpsAddress } from './page-recipe.ts';
import { findInScripts } from './script-data.ts';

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
  for (const node of findInScripts(html, 'code', code)) {
    full_name ??= namedSchema.safeParse(node).data?.user.full_name ?? null;
    video ??= readVideo(node);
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
