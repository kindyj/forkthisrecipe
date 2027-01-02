import type {
  ImportRecipeRequest,
  PasteRecipeRequest,
  Recipe,
  RecipeContent,
  RecreateDishRequest,
  readPicturesRequestSchema,
  WebSearch,
} from '@forkthisrecipe/shared';
import type { z } from 'zod';

import { useAi } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import type { Database, Ports, SeenInstead } from '../ports/index.ts';
import {
  householdHas,
  recreateDish,
  recreateFromText,
  type GivenRecreation,
  type RecreationOptions,
} from '../recreations/index.ts';
import { ReplyError } from '../reply-error.ts';
import {
  HiddenSourceError,
  parseLink,
  recipeOf,
  type ReadSource,
  type SourceReaderOptions,
} from '../sources/index.ts';
import {
  addRecipe,
  findRecipeFromHidden,
  findRecipeFromSource,
  getRecipe,
  hasRecipe,
  type Origin,
} from './recipes.ts';

export interface Added {
  recipe: Recipe;
  is_new: boolean;
  /** Set for the member whose recreation took a search. */
  web_search?: WebSearch | null;
}

/** Adds the recipe a link leads to. A link the household has already gives the recipe it has. */
export async function importRecipe(
  { database, clock }: SourceReaderOptions,
  readSource: ReadSource,
  { member, sent }: { member: SignedInMember; sent: ImportRecipeRequest },
): Promise<Added> {
  const { household_id } = member;
  const link = parseLink(sent.url);
  const kept_id = findRecipeFromSource(database, household_id, link.canonical_url);
  if (kept_id !== undefined) {
    const recipe = getRecipe(database, { household_id, recipe_id: kept_id });
    return { recipe, is_new: false };
  }
  let source;
  try {
    source = await readSource(link, member);
  } catch (error) {
    if (!(error instanceof HiddenSourceError)) throw error;
    return { recipe: getOwnCopy(database, member, error), is_new: false };
  }
  const adding = { member, now_ms: clock.now().getTime() };
  const { content, source_id, url } = source;
  const origin = { kind: 'source' as const, source_id, url };
  return addRecipe(database, adding, { id: sent.id, content, made_by: 'import', origin });
}

/** The household's own recipe from a source that was refused as hidden, or else that refusal. */
function getOwnCopy(
  database: Database,
  member: SignedInMember,
  refusal: HiddenSourceError,
): Recipe {
  const { household_id } = member;
  return database.transaction(() => {
    checkStillInHousehold(database, member);
    const recipe_id = findRecipeFromHidden(database, household_id, refusal.canonical_url);
    if (recipe_id === undefined) throw refusal;
    return getRecipe(database, { household_id, recipe_id });
  });
}

/** Adds the recipe the AI finds in what a member sent, for one of their uses. */
type AddRead<Sent> = (member: SignedInMember, sent: Sent) => Promise<Added>;

/** Adds the recipe the AI finds in pasted text. */
export function recipePaster(options: SourceReaderOptions): AddRead<PasteRecipeRequest> {
  return readOnceAndAdd(options, async (member, { text }) => {
    const use = { member, kind: 'text' as const };
    const outcome = await useAi(options, use, () => options.recipe_ai.readText(text));
    return { content: recipeOf(outcome), origin: null };
  });
}

export type SentPictures = z.output<typeof readPicturesRequestSchema>;

/**
 * Adds the recipe the AI finds written in pictures, or the recreation of the dish they show if the
 * request says that it may, all of them for one use. Where a recreation is from is known, so what the member said of it is left out.
 * Of the pictures nothing is kept: they are in memory until the answer is here, and nowhere else.
 */
export function pictureReader(
  options: RecreationOptions,
): AddRead<SentPictures & { /** Ends a recreation that takes too long. */ signal: AbortSignal }> {
  return readOnceAndAdd(options, async (member, sent) => {
    const { pictures, where_from, may_recreate_dish, signal } = sent;
    const isFree = householdHas(options, member);
    const use = { member, kind: 'pictures' as const, isFree };
    const outcome = await useAi(options, use, async () => {
      const seen = await options.recipe_ai.readPictures(pictures);
      if (seen.kind === 'recipe') return seen;
      if (seen.kind === 'dish' && may_recreate_dish) {
        return recreateDish(options, { ...seen, member, signal });
      }
      const shown = seen.kind === 'dish' ? 'food' : seen.seen;
      const words =
        shown === 'food' && !may_recreate_dish ? ONLY_FOOD_WORDS : NO_RECIPE_WORDS[shown];
      return { refusal: new ReplyError(422, words), spend: seen.spend };
    });
    if ('refusal' in outcome) throw outcome.refusal;
    if ('recreation' in outcome) return fromRecreation(outcome);
    return { content: outcome.content, origin: { kind: 'pictures', where_from } };
  });
}

/** Adds the recreation of the dish a member names. A household that has it gets the recipe it has. */
export function dishRecreator(options: RecreationOptions): AddRead<RecreateDishRequest> {
  return readOnceAndAdd(options, async (member, sent) => {
    return fromRecreation(await recreateFromText(options, member, sent));
  });
}

function fromRecreation({ recreation, web_search }: GivenRecreation): Read {
  const { content, recreation_id } = recreation;
  return { content, origin: { kind: 'recreation', recreation_id }, web_search };
}

const OTHER_WAYS = 'You can paste the recipe as text or type it in instead.';
/** For who did not ask to have a dish recreated. */
const ONLY_FOOD_WORDS = `Those pictures show food, but no written recipe. ${OTHER_WAYS}`;
const NO_RECIPE_WORDS: Record<SeenInstead, string> = {
  food: 'Those pictures show food, but it could not be told which dish it is, so nothing was saved. Take one from closer, or name the dish instead.',
  not_food: `No recipe was found in those pictures. ${OTHER_WAYS}`,
  unreadable: `Those pictures could not be read. Take them again from closer or in better light. ${OTHER_WAYS}`,
};

interface Read {
  content: RecipeContent;
  origin: Origin | null;
  web_search?: WebSearch | null;
}

/**
 * Has something read and adds its recipe. Sent again it is not read again, even while the first
 * request is still waiting for the answer.
 */
function readOnceAndAdd<Sent extends { id: string }>(
  { database, clock }: Pick<Ports, 'database' | 'clock'>,
  read: (member: SignedInMember, sent: Sent) => Promise<Read>,
): AddRead<Sent> {
  const readings = new Map<string, Promise<Read>>();

  return async (member, sent) => {
    const { id } = sent;
    const key = { household_id: member.household_id, recipe_id: id };
    if (hasRecipe(database, key)) return { recipe: getRecipe(database, key), is_new: false };

    const reading_key = `${key.household_id} ${id}`;
    let reading = readings.get(reading_key);
    if (!reading) {
      reading = read(member, sent).finally(() => readings.delete(reading_key));
      readings.set(reading_key, reading);
    }
    const { content, origin, web_search = null } = await reading;
    const adding = { member, now_ms: clock.now().getTime() };
    const added = addRecipe(database, adding, { id, content, made_by: 'import', origin });
    return { ...added, web_search };
  };
}
