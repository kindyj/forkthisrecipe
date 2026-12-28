import { recipeContentSchema, type RecipeContent } from '@forkthisrecipe/shared';

/** What shows nothing, or turns the direction of writing, but for tabs and the ends of lines. */
const UNSEEN = /[\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}]|(?![\t\n\r])\p{Cc}/gu;

/** The words of a link in Markdown. What stands in its round brackets has to look like an address. */
const MARKDOWN_LINK =
  /!?\[([^\]]*)\]\((?:\.{0,2}\/[^\d\s)]|#|[a-z][a-z\d+.-]*:|(?:[a-z\d-]+\.)+[a-z]{2,})[^)]*\)/gi;

/** A tag has a name alone, or an attribute with a value. "<medium, then raise to >" has neither. */
const TAGS = [
  /<!--.*?-->/gs,
  /<\/?[a-z][a-z\d:-]*(?:\s[^<>]{0,300}=[^<>]{0,300})?\s*\/?>/gi,
  /<(?:script|style|iframe|img|input|video|audio|template)\s[^<>]{0,300}>/gi,
];
/** Where one begins that never ends. */
const TAG_START = /<(?:!(?=--)|(?=\/?(?:script|style|iframe|img|object|embed|svg)\b))/gi;

/** Each with the space before it, and without the full stop or bracket after it. */
const END = String.raw`[^\s.,;:!?)\]]`;
const LINKS = [
  /\s*\S+@[^\s@]+\.[\p{L}\d]+/gu,
  new RegExp(String.raw`\s*\b[a-z][a-z\d+.-]*://\S*${END}`, 'gi'),
  /\s*\b(?:javascript|mailto):\S+/gi,
  new RegExp(String.raw`\s*\bwww\.\S*${END}`, 'gi'),
  // Without any of these only in small letters and with a path: "milk.Info" is a missing space.
  new RegExp(
    String.raw`\s*(?<![\p{L}\d.])[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:com|net|org|info|io|app|shop|co(?:\.[a-z]{2})?)/(?:\S*${END})?`,
    'gu',
  ),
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

/** Again until nothing changes, since taking one thing out can make another of what is around it. */
function plainText(text: string): string {
  const seen = text.replace(UNSEEN, '');
  let plain = seen;
  let before: string;
  do {
    before = plain;
    plain = plain.replace(MARKDOWN_LINK, '$1');
    for (const pattern of [...TAGS, TAG_START, ...LINKS]) plain = plain.replace(pattern, '');
  } while (plain !== before);
  // The dot after a link is not a step.
  return plain === seen || /[\p{L}\p{N}]/u.test(plain) ? plain.trim() : '';
}
