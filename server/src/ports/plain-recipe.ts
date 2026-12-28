import { recipeContentSchema, type RecipeContent } from '@forkthisrecipe/shared';

/** More than any recipe has, all its texts together. */
const MAX_CHARACTERS = 66_000;
/** Honest text is settled after one, and the next finds nothing to do. */
const MAX_ROUNDS = 5;

// Every pattern below takes time in proportion to the text, whatever the text is: it is tried at few
// places, or gives up where the next try begins. A part that can be long is followed by what it has not.

const EMOJI = String.raw`\p{Extended_Pictographic}`;
const LETTER = String.raw`(?!\p{Script=Latin})[\p{L}\p{M}]`;
/** What joins or varies emoji, or the letters of a writing other than Latin, which no link has. */
const JOINING = [
  String.raw`(?<=${EMOJI}\ufe0f?|\p{Emoji_Modifier})\u200d(?=${EMOJI})`,
  String.raw`(?<=${LETTER})[\u200c\u200d](?=${LETTER})`,
  String.raw`(?<=${EMOJI}|${LETTER})[\ufe00-\ufe0f]|\ufe0f(?=\u20e3)`,
].join('|');
/** What shows nothing, or turns the direction of writing, but for tabs and the ends of lines. */
const UNSEEN = new RegExp(
  String.raw`(?!${JOINING})[\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}]|(?![\t\n\r])\p{Cc}`,
  'gu',
);

/** The words of a link in Markdown. What stands in its round brackets has to look like an address. */
const MARKDOWN_LINK =
  /!?\[([^[\]]*)\]\((?=\.{0,2}\/[^\d\s)]|#|[a-z][a-z\d+.-]*:\/\/|(?:javascript|mailto|data|tel):|(?:[a-z\d-]+\.)+[a-z]{2,})[^()]*(?:\([^()]*\)[^()]*)*\)/gi;

const COMMENT = /<!--(?:(?!<!--).)*?-->/gs;
/** What stands between "<" and ">" is a tag if `isTag` says so. */
const ANGLED = /<\/?([a-z][a-z\d:-]*)(?=[\s/>])([^<>]*)>/gi;
const TAG_NAMES = new Set(
  `a abbr address article aside audio b base big blockquote body br button caption center cite code
  col dd del details dialog div dl dt em embed fieldset figure font footer form frame h1 h2 h3 h4 h5
  h6 head header hr html i iframe img input ins kbd label li link main mark math meta nav noscript
  object ol option p picture pre q s samp script section select small source span strike strong style
  sub summary sup svg table tbody td template textarea tfoot th thead title tr track tt u ul var video
  wbr`.split(/\s+/),
);
const NAMES_WITH_ANY_REST = /^(?:script|style|iframe|img|input|video|audio|template)$/i;
/** Where one begins that never ends. */
const TAG_START = /<(?:!(?=--)|(?=\/?(?:script|style|iframe|img|object|embed|svg)\b))/gi;

/** Before each is the space that goes with it, and after it not the full stop or bracket. */
const SPACE = String.raw`(?<!\s)\s*`;
const END = String.raw`[^\s.,;:!?)\]]`;
const LINKS = [
  new RegExp(String.raw`${SPACE}(?<!\S)\S+@[^\s@]+\.[\p{L}\d][\p{L}\p{M}\d\u200c\u200d]*`, 'gu'),
  new RegExp(String.raw`${SPACE}\b[a-z][a-z\d+.-]{0,30}://\S*${END}`, 'gi'),
  new RegExp(String.raw`${SPACE}\b(?:javascript|mailto):\S+`, 'gi'),
  new RegExp(String.raw`${SPACE}\bwww\.\S*${END}`, 'gi'),
  // Without any of these only in small letters and with a path: "milk.Info" is a missing space.
  new RegExp(
    String.raw`${SPACE}(?<![\p{L}\d.-])[a-z\d-]+(?:\.[a-z\d-]+)*\.(?:com|net|org|info|io|app|shop|co(?:\.[a-z]{2})?)/(?:\S*${END})?`,
    'gu',
  ),
];

/**
 * A recipe that an AI wrote for everybody, without the links and the markup in its texts, for which a
 * recipe has no use. Undefined when no title, ingredient or step is left, or
 * when it is longer than a recipe is.
 */
export function plainRecipe(content: RecipeContent): RecipeContent | undefined {
  if (!recipeContentSchema.safeParse(content).success) return undefined;
  if (JSON.stringify(content).length > MAX_CHARACTERS) return undefined;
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

/** Again while there is something to take out, since what is around it can make another. */
function plainText(text: string): string {
  const seen = text.replace(UNSEEN, '');
  let plain = seen;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const before = plain;
    plain = takeOut(before);
    if (plain !== before) continue;
    // The dot after a link is not a step.
    return plain === seen || /[\p{L}\p{N}]/u.test(plain) ? plain.trim() : '';
  }
  return '';
}

function takeOut(text: string): string {
  const unmarked = text
    .replace(MARKDOWN_LINK, '$1')
    .replace(COMMENT, '')
    .replace(ANGLED, (angled, name: string, rest: string) => (isTag(name, rest) ? '' : angled))
    .replace(TAG_START, '');
  return LINKS.reduce((left, link) => left.replace(link, ''), unmarked);
}

/** A name that HTML has, alone, or an attribute with a value. "<cup>" and "<a pinch, or >" are none. */
function isTag(name: string, rest: string): boolean {
  if (rest.includes('=') || NAMES_WITH_ANY_REST.test(name)) return true;
  return TAG_NAMES.has(name.toLowerCase()) && /^\s*\/?$/.test(rest);
}
