import type {
  ImportRecipeRequest,
  PasteRecipeRequest,
  Recipe,
  RecipeContent,
} from '@forkthisrecipe/shared';

import { useAi } from '../allowance/index.ts';
import type { SignedInMember } from '../auth/index.ts';
import {
  parseLink,
  recipeOf,
  type ReadSource,
  type SourceReaderOptions,
} from '../sources/index.ts';
import { addRecipe, findRecipeFromSource, getRecipe, hasRecipe } from './recipes.ts';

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
  const source = await readSource(link, member);
  const adding = { member, now_ms: clock.now().getTime() };
  const { content } = source;
  return addRecipe(database, adding, { id: sent.id, content, made_by: 'import', source });
}

/** Adds the recipe the AI finds in pasted text. Sent again, it does not ask the AI again. */
export async function pasteRecipe(
  options: SourceReaderOptions,
  { member, sent }: { member: SignedInMember; sent: PasteRecipeRequest },
): Promise<Added> {
  const { database, clock, recipe_ai } = options;
  const key = { household_id: member.household_id, recipe_id: sent.id };
  if (hasRecipe(database, key)) return { recipe: getRecipe(database, key), is_new: false };
  const outcome = await useAi(options, { member, kind: 'text' }, () =>
    recipe_ai.readText(sent.text),
  );
  const adding = { member, now_ms: clock.now().getTime() };
  const content: RecipeContent = recipeOf(outcome);
  return addRecipe(database, adding, { id: sent.id, content, made_by: 'import', source: null });
}
