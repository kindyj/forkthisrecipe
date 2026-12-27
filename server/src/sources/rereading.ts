import type { Source } from '@forkthisrecipe/shared';

import { PageError, type ReadOutcome } from '../ports/index.ts';
import { readLink } from './links.ts';
import { askAboutPage, type UnwatchedOutcome } from './post-reading.ts';
import { unreadable, type SourceReaderOptions } from './reading.ts';

export type RereadOutcome = ReadOutcome | UnwatchedOutcome;

/**
 * Has the AI read a source's original again, as it was read the first time. It is told nothing of
 * what the site has, so its answer is its own. Call it within a use.
 */
export async function rereadSource(
  options: SourceReaderOptions,
  { kind, url }: Source,
): Promise<RereadOutcome> {
  if (kind === 'youtube') return options.recipe_ai.readVideo(url);
  const link = { kind, canonical_url: url };
  const page = await options.page_reader.readPage(url).catch((error: unknown) => {
    throw error instanceof PageError ? unreadable(link) : error;
  });
  // An address that has come to lead elsewhere is not the original any more.
  const final_link = readLink(page.url);
  if ('refusal' in final_link || final_link.canonical_url !== url) throw unreadable(link);
  return askAboutPage(options, page);
}
