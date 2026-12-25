import { recipeContentSchema, type Ingredient, type RecipeContent } from '@forkthisrecipe/shared';

import { ShownError } from '@/ui';
import { splitIngredients, splitLines, writeIngredientLine } from './ingredient-lines';

/** A recipe as it is typed: a line for each ingredient and each step. */
export interface RecipeDraft {
  title: string;
  description: string;
  servings_text: string;
  prep_mins_text: string;
  cook_mins_text: string;
  ingredients_text: string;
  steps_text: string;
  notes: string;
  /** How lines were split before, for those that have not changed since. */
  known_ingredients: readonly Ingredient[];
}

export const EMPTY_DRAFT: RecipeDraft = {
  title: '',
  description: '',
  servings_text: '',
  prep_mins_text: '',
  cook_mins_text: '',
  ingredients_text: '',
  steps_text: '',
  notes: '',
  known_ingredients: [],
};

export function draftOf(content: RecipeContent): RecipeDraft {
  return {
    title: content.title,
    description: content.description ?? '',
    servings_text: content.servings_text ?? '',
    prep_mins_text: content.prep_mins?.toString() ?? '',
    cook_mins_text: content.cook_mins?.toString() ?? '',
    ingredients_text: writeIngredients(content.ingredients),
    // A line is a step, so a step may not hold a line break here.
    steps_text: content.steps.map((step) => step.replace(/\s+/g, ' ')).join('\n'),
    notes: content.notes ?? '',
    known_ingredients: content.ingredients,
  };
}

export function writeIngredients(ingredients: readonly Ingredient[]): string {
  return ingredients.map(writeIngredientLine).join('\n');
}

/** The ingredients to check, or words for what is missing. */
export function readIngredients(draft: RecipeDraft): Ingredient[] {
  if (!draft.title.trim()) throw new ShownError('Give the recipe a title.');
  const ingredients = splitIngredients(draft.ingredients_text, draft.known_ingredients);
  if (ingredients.length === 0) throw new ShownError('Add at least one ingredient.');
  if (readSteps(draft).length === 0) throw new ShownError('Add at least one step.');
  // The names and amounts can still be put right on the next page; the rest cannot.
  readContent(draft, [{ quantity_text: '', name: 'checked next', note: null }]);
  return ingredients;
}

/** What to save, or words for what is not right. */
export function readContent(draft: RecipeDraft, ingredients: readonly Ingredient[]): RecipeContent {
  const parsed = recipeContentSchema.safeParse({
    ...draft,
    prep_mins: readMinutes(draft.prep_mins_text, 'preparation time'),
    cook_mins: readMinutes(draft.cook_mins_text, 'cooking time'),
    ingredients,
    steps: readSteps(draft),
  });
  if (parsed.success) return parsed.data;
  throw new ShownError(problemWith(parsed.error.issues[0]?.path ?? []));
}

/** The steps, without the numbers a pasted list has already. */
function readSteps({ steps_text }: RecipeDraft): string[] {
  return splitLines(steps_text).map((step) => step.replace(/^(?:\d+[.)]|[-•*])\s+/, ''));
}

function readMinutes(typed: string, name: string): number | null {
  if (!typed.trim()) return null;
  if (!/^\d{1,5}$/.test(typed.trim())) {
    throw new ShownError(`Write the ${name} as a number of minutes, such as 20.`);
  }
  return Number(typed);
}

const TOO_LONG = new Map<PropertyKey | undefined, string>([
  ['title', 'The title is too long. It can have 200 characters.'],
  ['description', 'The description is too long. It can have 1,000 characters.'],
  ['servings_text', 'What it serves is too long. It can have 100 characters.'],
  ['notes', 'The notes are too long. They can have 2,000 characters.'],
]);

function problemWith([field, index, part]: readonly PropertyKey[]): string {
  if (typeof index === 'number' && field === 'steps') {
    return `Step ${index + 1} is too long. A step can have 2,000 characters.`;
  }
  if (typeof index === 'number') {
    if (part === 'quantity_text') {
      return `The amount of ingredient ${index + 1} is too long. It can have 100 characters.`;
    }
    if (part === 'note') {
      return `The note on ingredient ${index + 1} is too long. It can have 300 characters.`;
    }
    return `Ingredient ${index + 1} needs a name of 1 to 200 characters.`;
  }
  return TOO_LONG.get(field) ?? 'A recipe can have 200 ingredients and 200 steps.';
}
