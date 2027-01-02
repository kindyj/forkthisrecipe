import type { NamedDish, RecreateDishRequest, WebSearch } from '@forkthisrecipe/shared';

import { afterUse, useAi, type AllowanceOptions } from '../allowance/index.ts';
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
import { ReplyError, SiteFullError } from '../reply-error.ts';
import { findOwnRefusal, RECREATION_TIMEOUT_MS, takeWriting, type Writing } from './limits.ts';
import {
  findRecreationOf,
  isInHousehold,
  keepRecreation,
  type KeptRecreation,
} from './recreations.ts';

export interface RecreationOptions extends Ports, AllowanceOptions {
  /** For writing a recipe. A dish the site has needs none. */
  takeRecreationPlace: TakePlace;
}

export interface GivenRecreation {
  recreation: KeptRecreation;
  /** For the member who asked, and nobody else. Null when this answer took no search. */
  web_search: WebSearch | null;
}

/** What one use led to, with what all its questions cost. A refusal is a use unless it is given back. */
export type RecreatingOutcome = { spend: AiSpend } & (
  GivenRecreation | { refusal: ReplyError; is_given_back?: boolean }
);

/**
 * Says of what a use led to whether it is a recreation the household has already, which takes no use.
 * For `useAi`, which asks as it settles the use: another member may have got the dish meanwhile.
 */
export function householdHas(
  { database }: Pick<RecreationOptions, 'database'>,
  { household_id }: SignedInMember,
) {
  return ({ recreation }: { spend: AiSpend; recreation?: KeptRecreation }): boolean =>
    recreation !== undefined && isInHousehold(database, household_id, recreation.recreation_id);
}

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
  { dish_text }: RecreateDishRequest,
): Promise<GivenRecreation> {
  const { recipe_ai } = options;
  const signal = AbortSignal.timeout(RECREATION_TIMEOUT_MS);
  const outcome = await useAi(
    options,
    { member, kind: 'recreation', isFree: householdHas(options, member) },
    async (): Promise<RecreatingOutcome> => {
      const named = await recipe_ai.nameDish(dish_text, signal);
      if (named.kind === 'no_dish') {
        const refusal = new ReplyError(422, NO_DISH_WORDS[named.why]);
        return { refusal: afterUse(options, member, refusal), spend: named.spend };
      }
      return recreateDish(options, { ...named, member, signal });
    },
  );
  if ('refusal' in outcome) throw outcome.refusal;
  return outcome;
}

export interface RecreatingRequest {
  member: SignedInMember;
  dish: NamedDish;
  /** What the AI says. A dish that has a maker is searched for whatever it says. */
  is_search_needed: boolean;
  /** What finding out which dish it is has cost. */
  spend: AiSpend;
  signal: AbortSignal;
}

/**
 * Gives the recreation of a dish the AI has named: the one the site has, or a new one. Call it inside
 * `useAi`, with `householdHas` as its `isFree`: from here on the use counts, and a refusal says so,
 * unless the site is what stands in the way. None can come before the question which dish is meant,
 * since one that the site has is given.
 */
export async function recreateDish(
  options: RecreationOptions,
  request: RecreatingRequest,
): Promise<RecreatingOutcome> {
  // The AI cannot tell how well it knows what a maker puts in a dish.
  const is_search_needed = request.is_search_needed || request.dish.maker_name !== null;
  const outcome = await giveOrWrite(options, { ...request, is_search_needed });
  if (!('refusal' in outcome)) return outcome;
  if (outcome.refusal instanceof SiteFullError) return { ...outcome, is_given_back: true };
  return { ...outcome, refusal: afterUse(options, request.member, outcome.refusal) };
}

/** Gives the recreation that the site has of a dish, or a new one if there is a place to write it. */
async function giveOrWrite(
  options: RecreationOptions,
  { member, dish, is_search_needed, spend, signal }: RecreatingRequest,
): Promise<RecreatingOutcome> {
  const { database, clock } = options;
  const kept = findRecreationOf(database, dish);
  if (kept) return { recreation: kept, web_search: null, spend };
  let free;
  try {
    free = options.takeRecreationPlace(member.id);
  } catch (error) {
    // Given and not thrown, because the question before it was paid for.
    if (!(error instanceof ReplyError)) throw error;
    const asking = { member, now_ms: clock.now().getTime(), has_search: is_search_needed };
    const own = error instanceof SiteFullError ? findOwnRefusal(database, asking) : undefined;
    return { refusal: own ?? error, spend };
  }
  try {
    return await writeDish(options, { member, dish, is_search_needed, spend, signal });
  } finally {
    free();
  }
}

/** Has the recipe written within the limits, with a search where one is needed, and keeps it. */
async function writeDish(
  options: RecreationOptions,
  { member, dish, is_search_needed, spend: spent, signal }: RecreatingRequest,
): Promise<RecreatingOutcome> {
  const { database, clock } = options;
  const now_ms = clock.now().getTime();
  const writing = takeWriting(database, { member, now_ms, has_search: is_search_needed });
  if (writing instanceof ReplyError) return { refusal: writing, spend: spent };

  const asking = { dish, writing, signal };
  let outcome = await writeOnce(options, { ...asking, may_search: is_search_needed, spent });
  // One the AI turns out not to know is looked up before it is refused.
  if (outcome.kind === 'unknown' && !is_search_needed) {
    const refusal = writing.addSearch(clock.now().getTime());
    if (refusal) return { refusal, spend: outcome.spend };
    outcome = await writeOnce(options, {
      ...{ ...asking, may_search: true, is_second: true, spent: outcome.spend },
    });
  }
  const { spend } = outcome;
  if (outcome.kind === 'unknown') return { refusal: new ReplyError(422, NOT_IDENTIFIED), spend };
  const recreation = keepRecreation(database, {
    ...{ ...outcome, asked_dish: dish },
    now_ms: clock.now().getTime(),
  });
  return { recreation, web_search: outcome.web_search, spend };
}

interface WritingQuestion {
  dish: NamedDish;
  writing: Writing;
  may_search: boolean;
  /** Whether the AI was asked for this recipe before. */
  is_second?: boolean;
  spent: AiSpend;
  signal: AbortSignal;
}

/** Asks for the recipe once. Its spend includes what was spent before. */
async function writeOnce(
  { recipe_ai }: RecreationOptions,
  { dish, writing, may_search, is_second = false, spent, signal }: WritingQuestion,
): Promise<RecreationOutcome> {
  try {
    const outcome = await recipe_ai.recreate(dish, { may_search, signal });
    if (may_search) writing.endSearch(outcome.queries_count);
    return { ...outcome, spend: addSpend(spent, outcome.spend) };
  } catch (error) {
    const is_sent = error instanceof AiSentError;
    if (is_sent) {
      if (may_search) writing.endSearch(error.queries_count);
    } else if (is_second) writing.giveSearchBack();
    else writing.giveBack();
    const message = error instanceof Error ? error.message : 'The dish was not recreated.';
    throw new AiSentError(message, addSpend(spent, is_sent ? error.spend : NOTHING_ASKED));
  }
}
