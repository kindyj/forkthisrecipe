import type {
  ImportRecipeRequest,
  PasteRecipeRequest,
  Recipe,
  RecipeContent,
} from '@forkthisrecipe/shared';

import { useAi } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import { checkStillInHousehold } from '../households/index.ts';
import type { Database } from '../ports/index.ts';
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
} from './recipes.ts';

interface Added {
  recipe: Recipe;
  is_new: boolean;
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
  const { content } = source;
  return addRecipe(database, adding, { id: sent.id, content, made_by: 'import', source });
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

export type PasteRecipe = (member: SignedInMember, sent: PasteRecipeRequest) => Promise<Added>;

/**
 * Adds the recipe the AI finds in pasted text. Sent again it does not ask the AI again, even while
 * the first request is still waiting for the answer.
 */
export function recipePaster(options: SourceReaderOptions): PasteRecipe {
  const { database, clock, recipe_ai } = options;
  const readings = new Map<string, Promise<RecipeContent>>();

  async function read(member: SignedInMember, text: string): Promise<RecipeContent> {
    return recipeOf(await useAi(options, { member, kind: 'text' }, () => recipe_ai.readText(text)));
  }

  return async (member, { id, text }) => {
    const key = { household_id: member.household_id, recipe_id: id };
    if (hasRecipe(database, key)) return { recipe: getRecipe(database, key), is_new: false };

    const reading_key = `${key.household_id} ${id}`;
    let reading = readings.get(reading_key);
    if (!reading) {
      reading = read(member, text).finally(() => readings.delete(reading_key));
      readings.set(reading_key, reading);
    }
    const content = await reading;
    const adding = { member, now_ms: clock.now().getTime() };
    return addRecipe(database, adding, { id, content, made_by: 'import', source: null });
  };
}
