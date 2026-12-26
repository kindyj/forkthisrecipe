import { z } from 'zod';

import type { PageVideo } from './page-reader.ts';
import { httpsAddress } from './page-recipe.ts';
import { findInScripts } from './script-data.ts';

/**
 * Both are the same whole video, an MP4 with its sound. The manifest beside them lists the picture
 * and the sound as files apart, so it is not used.
 */
const filesSchema = z.object({
  browser_native_sd_url: z.unknown().optional(),
  browser_native_hd_url: z.unknown().optional(),
});
const playedSchema = z.object({ playable_duration_in_ms: z.number().positive() });

/**
 * Finds a reel's video in the JSON the page carries for its scripts, by the reel's id. The same page
 * holds other videos to watch next, each under its own id. The files and the length are in objects
 * apart, both with the id. The smaller file is taken when there is one.
 */
export function findReelVideo(html: string, reel_id: string): PageVideo | null {
  let url: string | null = null;
  let duration_secs: number | null = null;
  for (const node of findInScripts(html, 'id', reel_id)) {
    const files = filesSchema.safeParse(node).data;
    url ??=
      httpsAddress(files?.browser_native_sd_url) ?? httpsAddress(files?.browser_native_hd_url);
    const played = playedSchema.safeParse(node).data;
    if (played) duration_secs ??= played.playable_duration_in_ms / 1000;
  }
  return url === null ? null : { url, duration_secs };
}
