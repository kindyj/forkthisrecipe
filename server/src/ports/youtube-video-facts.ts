import { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import { httpsAddress } from './page-recipe.ts';
import { failureName, type SendRequest } from './send-request.ts';
import type { VideoFactsReader } from './video-facts.ts';

const OEMBED_URL = 'https://www.youtube.com/oembed';
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 100 * 1024;

const shortTextSchema = z
  .string()
  .transform((text) => text.trim().slice(0, 300) || null)
  .nullable()
  .catch(null);
const factsSchema = z.object({
  title: shortTextSchema,
  author_name: shortTextSchema,
  author_url: z.unknown(),
});

/** Asks YouTube whose a video is, through https://oembed.com. It needs no key. */
export function youtubeVideoFacts({
  sendRequest = fetch,
}: { sendRequest?: SendRequest } = {}): VideoFactsReader {
  return {
    async readFacts(watch_url) {
      const query = new URLSearchParams({ url: watch_url, format: 'json' });
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      let response: Response;
      try {
        response = await sendRequest(`${OEMBED_URL}?${query}`, {
          redirect: 'error',
          signal,
        });
      } catch (error) {
        throw failure(`it could not be reached (${failureName(error)})`);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw failure(`it answered ${response.status}`);
      }
      const answer = await readBoundedJson(response, MAX_BYTES, signal).catch(() => undefined);
      const facts = factsSchema.safeParse(answer);
      if (!facts.success) throw failure('its answer could not be read');
      const { title, author_name, author_url } = facts.data;
      return { title, creator_name: author_name, creator_url: httpsAddress(author_url) };
    },
  };
}

function failure(reason: string): Error {
  return new Error(`YouTube did not say whose a video is: ${reason}.`);
}
