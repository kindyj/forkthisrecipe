import { recipeContentSchema, type RecipeContent } from '@forkthisrecipe/shared';

/** Stands where a link was. It is for private use, so no text has it for a reason. */
const REMOVED = '\ue000';
const END = String.raw`[^\s.,;:!?)\]]`;
const LINKS = [
  /\S+@[^\s@]+\.[\p{L}\d]+/gu,
  new RegExp(String.raw`\b[a-z][a-z\d+.-]*://\S*${END}`, 'gi'),
  /\b(?:javascript|mailto):\S+/gi,
  new RegExp(String.raw`\bwww\.\S*${END}`, 'gi'),
  // Without a scheme only what is surely an address, because "min.Then" is a missing space.
  /(?<![\p{L}\d])[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.(?:com|net|org|info|io|app|shop|co(?:\.[a-z]{2})?)(?![\p{L}\d-])(?:\/\S*[^\s.,;:!?)\]])?/giu,
];

/**
 * A recipe that an AI wrote for everybody, without the links and the markup in its texts, for which a
 * recipe has no use. Undefined when no title, ingredient or step is left.
 */
export function plainRecipe(content: RecipeContent): RecipeContent | undefined {
  const { title, description, servings_text, notes, ingredients, steps } = content;
  const plain = recipeContentSchema.safeParse({
    ...content,
    title: plainText(title),
    description: description && plainText(description),
    servings_text: servings_text && plainText(servings_text),
    notes: notes && plainText(notes),
    steps: steps.map(plainText).filter(Boolean),
    ingredients: ingredients
      .map(({ quantity_text, name, note }) => ({
        quantity_text: plainText(quantity_text),
        name: plainText(name),
        note: note && plainText(note),
      }))
      .filter(({ name }) => name),
  });
  return plain.data;
}

function plainText(text: string): string {
  let plain = withoutMarkup(text);
  for (const link of LINKS) plain = plain.replace(link, REMOVED);
  if (!plain.includes(REMOVED)) return plain.trim();
  plain = plain.replace(/\s*\ue000/g, '').trim();
  // The dot after a link is not a step.
  return /[\p{L}\p{N}]/u.test(plain) ? plain : '';
}

/** Again until nothing changes, since taking a tag out can leave another. */
function withoutMarkup(text: string): string {
  let plain = text;
  let before: string;
  do {
    before = plain;
    plain = before
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<!--.*?-->/gs, '')
      .replace(/<\/?[a-z][^<>]*>/gi, '');
  } while (plain !== before);
  // What never ends is no tag, and what it begins with goes. A "<" before a number is a sign.
  return plain.replace(/<!?(?=[a-z/!-])/gi, '');
}
