import type { Ingredient, Mistake, RecipeContent } from '@forkthisrecipe/shared';

import { ReplyError } from '../reply-error.ts';

const MAX_INGREDIENTS = 200;

/** Words as they are compared: letter case, spacing and how a fraction is typed do not count. */
function plain(words: string): string {
  return words
    .replace(/(\d)([¼-¾⅐-⅞])/g, '$1 $2')
    .normalize('NFKC')
    .replaceAll('⁄', '/')
    .toLowerCase()
    .replace(/(\d)(\p{L})/gu, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

const isSame = (one: string, other: string) => plain(one) === plain(other);

const isNamed =
  (name: string) =>
  (ingredient: Ingredient): boolean =>
    isSame(ingredient.name, name);

/** Whether every word of one name is in the other, as in "butter" and "unsalted butter". */
function isNamedAlike(one: string, other: string): boolean {
  const [words, other_words] = [plain(one).split(' '), plain(other).split(' ')];
  return (
    words.every((word) => other_words.includes(word)) ||
    other_words.every((word) => words.includes(word))
  );
}

/** Equal for two reports of the same mistake: the same kind, ingredient and amounts. */
export function mistakeKey(mistake: Mistake): string {
  const { kind, ingredient_name, quantity_text } = mistake;
  const read_quantity_text = kind === 'wrong_amount' ? mistake.read_quantity_text : '';
  return JSON.stringify([
    kind,
    ...[ingredient_name, read_quantity_text, quantity_text].map((words) => plain(words)),
  ]);
}

/** Why a source cannot take a report as it is now, or undefined if it can. */
export function findMisfit(
  mistake: Mistake,
  { ingredients }: RecipeContent,
): ReplyError | undefined {
  const named = ingredients.filter(isNamed(mistake.ingredient_name));
  if (mistake.kind === 'missed_ingredient') {
    if (named.length === 0) return findNoRoom(ingredients, 'The shared recipe');
    return new ReplyError(
      409,
      'The shared recipe lists that ingredient. Report its amount instead.',
    );
  }
  if (isSame(mistake.read_quantity_text, mistake.quantity_text)) {
    return new ReplyError(
      400,
      'mistake.quantity_text: That is the amount the shared recipe gives.',
    );
  }
  if (!named.some((line) => isSame(line.quantity_text, mistake.read_quantity_text))) {
    return new ReplyError(409, 'The shared recipe does not say that any more. Open it again.');
  }
  return undefined;
}

function findNoRoom({ length }: Ingredient[], whose: string): ReplyError | undefined {
  if (length < MAX_INGREDIENTS) return undefined;
  return new ReplyError(409, `${whose} has ${MAX_INGREDIENTS} ingredients, and can hold no more.`);
}

/** The ingredient as a member reports it. */
export function reportedLine({ ingredient_name, quantity_text }: Mistake): Ingredient {
  return { quantity_text, name: ingredient_name, note: null };
}

/**
 * The ingredient as a new reading gives it, if that reading bears the report out. `source` is what
 * the site has. An amount is borne out only if the wrong one is no longer read for the ingredient.
 */
export function findBorneOut(
  mistake: Mistake,
  source: RecipeContent,
  reread: RecipeContent,
): Ingredient | undefined {
  const { ingredient_name, quantity_text } = mistake;
  const exact = reread.ingredients.filter(isNamed(ingredient_name));
  // A reading may name an ingredient a little differently, but not as another one of the source's.
  const alike = reread.ingredients.filter(
    ({ name }) => isNamedAlike(name, ingredient_name) && !source.ingredients.some(isNamed(name)),
  );
  const named = exact.length > 0 ? exact : alike;
  if (mistake.kind === 'missed_ingredient' && quantity_text === '') return named[0];
  if (
    mistake.kind === 'wrong_amount' &&
    named.some((line) => isSame(line.quantity_text, mistake.read_quantity_text))
  ) {
    return undefined;
  }
  return named.find((line) => isSame(line.quantity_text, quantity_text));
}

/** The source put right with that one line, or undefined if it no longer has the mistake. */
export function correctedSource(
  content: RecipeContent,
  mistake: Mistake,
  line: Ingredient,
): RecipeContent | undefined {
  if (mistake.kind === 'missed_ingredient') {
    if (content.ingredients.some(isNamed(line.name))) return undefined;
    return { ...content, ingredients: [...content.ingredients, line] };
  }
  const index = content.ingredients.findIndex(
    ({ name, quantity_text }) =>
      isSame(name, mistake.ingredient_name) && isSame(quantity_text, mistake.read_quantity_text),
  );
  return withAmount(content, index, line.quantity_text);
}

/**
 * A household's own version put right, or undefined if there is nothing in it to change. It may
 * have been changed since it was imported: the ingredient is found by its name, and by the wrong
 * amount where several have that name.
 */
export function correctedCopy(content: RecipeContent, mistake: Mistake): RecipeContent | undefined {
  const { ingredients } = content;
  const { ingredient_name, quantity_text } = mistake;
  const isIt = isNamed(ingredient_name);
  const exact_index =
    mistake.kind === 'wrong_amount'
      ? ingredients.findIndex(
          (line) => isIt(line) && isSame(line.quantity_text, mistake.read_quantity_text),
        )
      : -1;
  const index = exact_index === -1 ? ingredients.findIndex(isIt) : exact_index;
  if (index === -1 && mistake.kind === 'missed_ingredient') {
    const no_room = findNoRoom(ingredients, 'Your recipe');
    if (no_room) throw no_room;
    return { ...content, ingredients: [...ingredients, reportedLine(mistake)] };
  }
  const line = ingredients[index];
  if (!line || quantity_text === '' || isSame(line.quantity_text, quantity_text)) return undefined;
  return withAmount(content, index, quantity_text);
}

function withAmount(
  content: RecipeContent,
  index: number,
  quantity_text: string,
): RecipeContent | undefined {
  const line = content.ingredients[index];
  if (!line) return undefined;
  return { ...content, ingredients: content.ingredients.with(index, { ...line, quantity_text }) };
}
