import type { RecipeContent, Source } from '@forkthisrecipe/shared';

import { useAi, type AllowanceOptions } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { PageError, type Page, type Ports, type ReadOutcome } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { readLink, type ReadableLink } from './links.ts';
import { findSourceByUrl, insertSource } from './sources.ts';

export type SourceReaderOptions = Ports & AllowanceOptions;

export type ReadSource = (link: ReadableLink, member: SignedInMember) => Promise<Source>;

/** The reading and whose it is, with null for what is not known. */
interface CreditedReading {
  outcome: ReadOutcome;
  title: string | null;
  creator_name: string | null;
  creator_url: string | null;
}

/** Reads a link a member sent, or answers 400 with what is wrong with it. */
export function parseLink(url: string): ReadableLink {
  const link = readLink(url);
  if ('refusal' in link) throw new ReplyError(400, link.refusal);
  return link;
}

/**
 * Gives the source for a link: the one the site has, or a new one read with one of the member's
 * uses. Requests for a link that is being read wait for that reading instead of paying for another.
 */
export function sourceReader(options: SourceReaderOptions): ReadSource {
  const { database, clock } = options;
  const readings = new Map<string, Promise<Source>>();

  async function read(link: ReadableLink, member: SignedInMember): Promise<Source> {
    const { outcome, ...credit } = await useCredited(options, link, member);
    const content = recipeOf(outcome);
    const now_ms = clock.now().getTime();
    const source = { ...credit, title: credit.title ?? content.title, link, content, now_ms };
    // Another process, such as the one a deploy replaces, may have kept it meanwhile.
    return (
      findSourceByUrl(database, link.canonical_url) ?? insertSource(database, source, member.id)
    );
  }

  return async (link, member) => {
    const { canonical_url } = link;
    const kept = findSourceByUrl(database, canonical_url);
    if (kept?.is_hidden) {
      throw new ReplyError(
        410,
        'This recipe was taken off the site on request, so it cannot be added.',
      );
    }
    if (kept) return kept;

    let reading = readings.get(canonical_url);
    if (!reading) {
      reading = read(link, member).finally(() => readings.delete(canonical_url));
      readings.set(canonical_url, reading);
    }
    return reading;
  };
}

async function useCredited(
  options: SourceReaderOptions,
  { kind, canonical_url }: ReadableLink,
  member: SignedInMember,
): Promise<CreditedReading> {
  const { recipe_ai, video_facts, page_reader, log_error } = options;
  if (kind === 'youtube') {
    const [outcome, facts] = await Promise.all([
      useAi(options, { member, kind: 'link' }, () => recipe_ai.readVideo(canonical_url)),
      // A recipe without its creator's name still credits them by its link.
      video_facts.readFacts(canonical_url).catch(log_error),
    ]);
    const { title = null, creator_name = null, creator_url = null } = facts ?? {};
    return { outcome, title, creator_name, creator_url };
  }
  let page: Page | undefined;
  const outcome = await useAi(options, { member, kind: 'link' }, async () => {
    page = await page_reader.readPage(canonical_url).catch(refusePage);
    return recipe_ai.readText(page.text);
  });
  return {
    outcome,
    title: page?.title ?? null,
    creator_name: page?.author_name ?? null,
    creator_url: page?.author_url ?? null,
  };
}

/** One answer for every reason, so that it tells nothing about what is at the address. */
function refusePage(error: unknown): never {
  if (!(error instanceof PageError)) throw error;
  throw new ReplyError(
    422,
    'That page could not be read. Check the link, or paste the recipe as text instead.',
  );
}

/** The recipe the AI read, or a 422 when there was none. */
export function recipeOf(outcome: ReadOutcome): RecipeContent {
  if (outcome.kind === 'recipe') return outcome.content;
  throw new ReplyError(422, 'No recipe was found there. You can type it in instead.');
}
