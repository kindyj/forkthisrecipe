import type { NamedDish, WebSearch } from '@forkthisrecipe/shared';

import { useAi, type AllowanceOptions } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import {
  addSpend,
  AiSentError,
  NOTHING_ASKED,
  type AiSpend,
  type Ports,
  type RecreationOutcome,
} from '../ports/index.ts';
import type { TakePlace } from '../places.ts';
import { ReplyError } from '../reply-error.ts';
import { takeWriting } from './limits.ts';
import { findRecreationOf, keepRecreation, type KeptRecreation } from './recreations.ts';

/**
 * For every question about one dish together, up to four. Cloudflare waits 125 seconds for the
 * server.
 */
export const RECREATION_TIMEOUT_MS = 100_000;

export interface RecreationOptions extends Ports, AllowanceOptions {
  /** For writing a recipe. A dish the site has needs none. */
  takeRecreationPlace: TakePlace;
}

export interface GivenRecreation {
  recreation: KeptRecreation;
  /** For the member who asked, and nobody else. Null when this answer took no search. */
  web_search: WebSearch | null;
}

/** What one use led to, with what all its questions cost. A refusal in it is counted as a use. */
type RecreatingOutcome = { spend: AiSpend } & (GivenRecreation | { refusal: ReplyError });

const NOT_IDENTIFIED = `That dish could not be identified, so nothing was saved. Add more detail, such as who makes it.`;
const NO_DISH_WORDS = {
  no_food:
    'That does not name a dish. Type the name of something to eat or drink, or paste a recipe as text instead.',
  unclear: NOT_IDENTIFIED,
};

/**
 * Gives a recreation of the dish a member names, for one of their uses: the one the site has, or a
 * new one. What the member typed is used only to find out which dish it is. The recipe is written
 * from the dish's name alone, because everybody can read it.
 */
export async function recreateFromText(
  options: RecreationOptions,
  member: SignedInMember,
  dish_text: string,
): Promise<GivenRecreation> {
  const { recipe_ai } = options;
  const signal = AbortSignal.timeout(RECREATION_TIMEOUT_MS);
  const outcome = await useAi(
    options,
    { member, kind: 'recreation' },
    async (): Promise<RecreatingOutcome> => {
      const named = await recipe_ai.nameDish(dish_text, signal);
      if (named.kind === 'no_dish') {
        return { refusal: new ReplyError(422, NO_DISH_WORDS[named.why]), spend: named.spend };
      }
      return recreateDish(options, { ...named, member, signal });
    },
  );
  if ('refusal' in outcome) throw outcome.refusal;
  return outcome;
}

interface RecreatingRequest {
  member: SignedInMember;
  dish: NamedDish;
  is_search_needed: boolean;
  /** What finding out which dish it is has cost. */
  spend: AiSpend;
  signal: AbortSignal;
}

/** Call it inside `useAi`: from here on the use counts, whatever comes of it. */
async function recreateDish(
  options: RecreationOptions,
  { member, dish, is_search_needed, spend, signal }: RecreatingRequest,
): Promise<RecreatingOutcome> {
  const kept = findRecreationOf(options.database, dish);
  if (kept) return { recreation: kept, web_search: null, spend };
  let free;
  try {
    free = options.takeRecreationPlace(member.id);
  } catch (error) {
    // Given and not thrown, because the question before it was paid for.
    if (error instanceof ReplyError) return { refusal: error, spend };
    throw error;
  }
  try {
    return await writeDish(options, { member, dish, is_search_needed, spend, signal });
  } finally {
    free();
  }
}

/** Has the recipe written, with a search where one is needed, and keeps it. */
async function writeDish(
  options: RecreationOptions,
  { member, dish, is_search_needed, spend: spent, signal }: RecreatingRequest,
): Promise<RecreatingOutcome> {
  const { database, clock } = options;

  let spend = spent;
  // One the AI turns out not to know is looked up before it is refused.
  for (const may_search of is_search_needed ? [true] : [false, true]) {
    const outcome = await writeOnce(options, { member, dish, may_search, spent: spend, signal });
    if (outcome instanceof ReplyError) return { refusal: outcome, spend };
    spend = outcome.spend;
    if (outcome.kind === 'unknown') continue;
    const recreation = keepRecreation(database, {
      ...{ ...outcome, asked_dish: dish },
      now_ms: clock.now().getTime(),
    });
    return { recreation, web_search: outcome.web_search, spend };
  }
  return { refusal: new ReplyError(422, NOT_IDENTIFIED), spend };
}

/** Asks for the recipe once, within the limits. Its spend includes what was spent before. */
async function writeOnce(
  { database, clock, recipe_ai }: RecreationOptions,
  {
    member,
    dish,
    may_search,
    spent,
    signal,
  }: Omit<RecreatingRequest, 'is_search_needed' | 'spend'> & {
    may_search: boolean;
    spent: AiSpend;
  },
): Promise<RecreationOutcome | ReplyError> {
  const now_ms = clock.now().getTime();
  const writing = takeWriting(database, { member, may_search, now_ms });
  if (writing instanceof ReplyError) return writing;
  // What it was taken to be stays where the answer does not say.
  const setQueries = (queries_count: number | null) => {
    if (queries_count !== null) writing.setQueries(queries_count);
  };
  try {
    const outcome = await recipe_ai.recreate(dish, { may_search, signal });
    if (may_search) setQueries(outcome.queries_count);
    return { ...outcome, spend: addSpend(spent, outcome.spend) };
  } catch (error) {
    const is_sent = error instanceof AiSentError;
    if (!is_sent) writing.giveBack();
    else if (may_search) setQueries(error.queries_count);
    const message = error instanceof Error ? error.message : 'The dish was not recreated.';
    throw new AiSentError(message, addSpend(spent, is_sent ? error.spend : NOTHING_ASKED));
  }
}
