import type { Ingredient } from '@forkthisrecipe/shared';

const FRACTION = '[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]';
/** 2, 1.5, 1/2, 1 1/2, ½ and 1½. */
const AMOUNT = `(?:\\d+\\s+\\d+[/⁄]\\d+|\\d+[/⁄]\\d+|\\d+(?:[.,]\\d+)?(?:\\s?${FRACTION})?|${FRACTION})`;
const UNIT = [
  'cups?|tbsps?|tablespoons?|tsps?|teaspoons?|fl\\.? oz|oz|ounces?|lbs?|pounds?|pints?|quarts?',
  'g|grams?|kg|mg|ml|cl|dl|l|litres?|liters?',
  'pinch(?:es)?|dash(?:es)?|handfuls?|bunch(?:es)?|sprigs?|stalks?|cloves?|slices?|pieces?',
  'cans?|tins?|jars?|packs?|packets?|packages?|sticks?|heads?|knobs?|drops?',
].join('|');

const LINE = new RegExp(
  `^(${AMOUNT}(?:\\s*(?:-|–|to|or)\\s*${AMOUNT})?)(?:\\s*((?:${UNIT})\\.?))?(?:\\s+(?:of\\s+)?(.+))?$`,
  'i',
);

/**
 * Splits a typed line in two. The quantity is the number the line starts with and the unit right
 * after it, if it has them. The rest is the name, and words in brackets at the very end are a note.
 * A line that starts with no number is all name.
 */
export function splitIngredientLine(line: string): Ingredient {
  const [, words = line, note = null] = /^(.+?)\s*\(([^()]+)\)$/.exec(line.trim()) ?? [];
  const [, amount, unit, rest] = LINE.exec(words.trim()) ?? [];
  if (amount === undefined) return { quantity_text: '', name: words.trim(), note };
  // "2 cloves" is two of something called cloves, and "2" alone has only a name.
  if (rest === undefined) {
    return unit === undefined
      ? { quantity_text: '', name: amount, note }
      : { quantity_text: amount, name: unit, note };
  }
  const quantity_text = words.trim().slice(0, words.trim().length - rest.length);
  return { quantity_text: quantity_text.replace(/\s+(?:of\s+)?$/i, ''), name: rest, note };
}

/** An ingredient as one line. */
export function writeIngredientLine({ quantity_text, name, note }: Ingredient): string {
  const words = [quantity_text, name, note && `(${note})`].filter(Boolean).join(' ');
  return words.replace(/\s+/g, ' ');
}

/** Each line that says something. One that still says what a `known` ingredient does is that one. */
export function splitIngredients(text: string, known: readonly Ingredient[]): Ingredient[] {
  return splitLines(text).map(
    (line) =>
      known.find((ingredient) => writeIngredientLine(ingredient) === line) ??
      splitIngredientLine(line),
  );
}

export function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}
