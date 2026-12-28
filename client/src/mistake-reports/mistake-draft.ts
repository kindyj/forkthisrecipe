import type { Ingredient, Mistake } from '@forkthisrecipe/shared';

import { ShownError } from '@/ui';

const NAME_MAX_LENGTH = 200;
const QUANTITY_MAX_LENGTH = 100;

/** What is chosen and typed so far. */
export interface MistakeDraft {
  kind: Mistake['kind'] | undefined;
  /** The place in the list of the ingredient whose amount is wrong. */
  index: number | undefined;
  /** The ingredient that was missed. */
  ingredient_name: string;
  quantity_text: string;
}

export const EMPTY_MISTAKE: MistakeDraft = {
  kind: undefined,
  index: undefined,
  ingredient_name: '',
  quantity_text: '',
};

/** The report to send, or words for what is missing from it. */
export function readMistake(draft: MistakeDraft, ingredients: readonly Ingredient[]): Mistake {
  const { kind, index } = draft;
  const [ingredient_name, quantity_text] = [draft.ingredient_name, draft.quantity_text].map(
    (words) => words.trim(),
  ) as [string, string];
  if (!kind) throw new ShownError('Choose what is wrong.');
  if (quantity_text.length > QUANTITY_MAX_LENGTH) {
    throw new ShownError(`The amount is too long. It can have ${QUANTITY_MAX_LENGTH} characters.`);
  }
  if (kind === 'missed_ingredient') {
    if (!ingredient_name) throw new ShownError('Say which ingredient was missed.');
    if (ingredient_name.length > NAME_MAX_LENGTH) {
      throw new ShownError(
        `The ingredient is too long. It can have ${NAME_MAX_LENGTH} characters.`,
      );
    }
    return { kind, ingredient_name, quantity_text };
  }
  const wrong = index === undefined ? undefined : ingredients[index];
  if (!wrong) throw new ShownError('Choose the ingredient whose amount is wrong.');
  if (!quantity_text) throw new ShownError('Give the right amount.');
  const { name, quantity_text: read_quantity_text } = wrong;
  return { kind, ingredient_name: name, read_quantity_text, quantity_text };
}
