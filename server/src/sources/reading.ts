import type { RecipeContent, Source } from '@forkthisrecipe/shared';

import { OutOfAllowanceError, useAi, type AllowanceOptions } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { LeftHouseholdError } from '../households/index.ts';
import {
  PageError,
  type Database,
  type Page,
  type Ports,
  type ReadOutcome,
} from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import {
  isFacebookHost,
  isInstagramHost,
  isShareLink,
  readLink,
  type ReadableLink,
} from './links.ts';
import { askAboutPage } from './post-reading.ts';
import { findSourceByUrl, insertSource, isPageHidden } from './sources.ts';
import { videoSlots, type VideoSlots } from './video-slots.ts';

export type SourceReaderOptions = Ports & AllowanceOptions;

export type ReadSource = (link: ReadableLink, member: SignedInMember) => Promise<Source>;

/** The reading and whose it is, with null for what is not known. */
interface CreditedReading {
  outcome: ReadOutcome;
  title: string | null;
  creator_name: string | null;
  creator_url: string | null;
}

/** Has the AI read a link with one of a member's uses. */
type AskAi = (member: SignedInMember) => Promise<CreditedReading>;

/** Answers 410 for a source that is hidden, or a page that is, and says which address it was. */
export class HiddenSourceError extends ReplyError {
  readonly canonical_url: string;

  constructor(canonical_url: string) {
    super(410, 'This recipe was taken off the site on request, so it cannot be added.');
    this.canonical_url = canonical_url;
  }
}

/** Reads a link a member sent, or answers 400 with what is wrong with it. */
export function parseLink(url: string): ReadableLink {
  const link = readLink(url);
  if ('refusal' in link) throw new ReplyError(400, link.refusal);
  return link;
}

/** The source the site has for a link, if any. A hidden one, or one of a hidden page, is a 410. */
function findKept(database: Database, { kind, canonical_url }: ReadableLink): Source | undefined {
  const kept = findSourceByUrl(database, canonical_url);
  if (kept && !kept.is_hidden) return kept;
  if (kept || (kind === 'web' && isPageHidden(database, canonical_url))) {
    throw new HiddenSourceError(canonical_url);
  }
  return undefined;
}

/**
 * Gives the source for a link: the one the site has, or a new one read with one of the member's
 * uses. A web link is followed first, and the source is the one of the address it leads to.
 */
export function sourceReader(options: SourceReaderOptions): ReadSource {
  const { database, clock, page_reader } = options;
  const readings = new Map<string, Promise<Source>>();
  const page_options = { ...options, video_slots: videoSlots() };

  async function read(link: ReadableLink, member: SignedInMember, askAi: AskAi): Promise<Source> {
    const { outcome, ...credit } = await askAi(member);
    const content = recipeOf(outcome);
    const now_ms = clock.now().getTime();
    const source = { ...credit, title: credit.title ?? content.title, link, content, now_ms };
    // It may have been kept or hidden meanwhile.
    return findKept(database, link) ?? insertSource(database, source, member.id);
  }

  /** Requests for a link that is being read wait for that reading instead of paying for another. */
  async function readOnce(
    link: ReadableLink,
    member: SignedInMember,
    askAi: AskAi,
  ): Promise<Source> {
    const { canonical_url } = link;
    const others_reading = readings.get(canonical_url);
    if (others_reading) {
      try {
        return await others_reading;
      } catch (error) {
        // Whoever began it had no uses left, or is gone. This member may have some, and be here.
        const is_theirs_alone =
          error instanceof OutOfAllowanceError || error instanceof LeftHouseholdError;
        if (!is_theirs_alone) throw error;
        return readOnce(link, member, askAi);
      }
    }
    const reading = read(link, member, askAi).finally(() => readings.delete(canonical_url));
    readings.set(canonical_url, reading);
    return reading;
  }

  return async function readSource(link, member) {
    const kept = findKept(database, link);
    if (kept) return kept;
    if (link.kind === 'youtube') return readOnce(link, member, videoAsker(options, link));

    const page = await page_reader.readPage(link.canonical_url).catch((error: unknown) => {
      throw error instanceof PageError ? unreadable(link) : error;
    });
    const final_link = parseLink(page.url);
    if (final_link.kind === 'youtube') return readSource(final_link, member);
    // A reel or post is kept under its own address only, so that every link to it shares one source.
    if (isShareLink(final_link)) throw unreadable(final_link);
    return (
      findKept(database, final_link) ?? readOnce(final_link, member, pageAsker(page_options, page))
    );
  };
}

function videoAsker(options: SourceReaderOptions, { canonical_url }: ReadableLink): AskAi {
  const { recipe_ai, video_facts, log_error } = options;
  return async (member) => {
    const [outcome, facts] = await Promise.all([
      useAi(options, { member, kind: 'link' }, () => recipe_ai.readVideo(canonical_url)),
      // A recipe without its creator's name still credits them by its link.
      video_facts.readFacts(canonical_url).catch(log_error),
    ]);
    const { title = null, creator_name = null, creator_url = null } = facts ?? {};
    return { outcome, title, creator_name, creator_url };
  };
}

function pageAsker(options: SourceReaderOptions & { video_slots: VideoSlots }, page: Page): AskAi {
  const { title, author_name, author_url } = page;
  return async (member) => {
    const use = { member, kind: 'link' as const };
    const outcome = await useAi(options, use, () => askAboutPage(options, page));
    if (outcome.kind === 'unwatched') throw new ReplyError(422, outcome.refusal);
    return { outcome, title, creator_name: author_name, creator_url: author_url };
  };
}

/** One answer for every reason, so that it tells nothing about what is at the address. */
function unreadable({ canonical_url }: ReadableLink): ReplyError {
  const host = new URL(canonical_url).hostname;
  let what = 'That page could not be read.';
  if (isFacebookHost(host)) {
    what =
      'That Facebook reel could not be read. It may be private, need a sign-in or have no caption.';
  } else if (isInstagramHost(host)) {
    what = 'That Instagram post could not be read. It may be private or need a sign-in.';
  }
  return new ReplyError(422, `${what} Check the link, or paste the recipe as text instead.`);
}

/** The recipe the AI read, or a 422 when there was none. */
export function recipeOf(outcome: ReadOutcome): RecipeContent {
  if (outcome.kind === 'recipe') return outcome.content;
  throw new ReplyError(422, 'No recipe was found there. You can type it in instead.');
}
