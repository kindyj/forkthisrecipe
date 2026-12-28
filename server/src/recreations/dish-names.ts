import type { NamedDish } from '@forkthisrecipe/shared';

/** Written after a dish in brackets, they tell its versions apart. A word such as "Turkey" is none. */
const VERSION = new RegExp(
  `^(?:(?:19|20)\\d\\d|us|usa|united states|uk|united kingdom|great britain|eu|europe|canada|australia|new zealand|ireland|germany|france|japan|mexico)(?: version)?$`,
);

/**
 * A name as it is compared: without case, accents, apostrophes, dots and trade marks, and with one
 * space for whatever else stands between words. Only the marks of the Latin alphabet are dropped,
 * because in others a mark makes another letter. The dot in a number, a plus and a percent sign tell
 * dishes apart, so they become words. A "the" before the rest is dropped too, and a country or year
 * in brackets after it.
 */
function textKey(text: string): string {
  const [, rest, bracketed] = /^(.*\S)\s*\(([^()]*)\)\s*$/.exec(text) ?? [];
  const is_version = rest !== undefined && VERSION.test(plainWords(bracketed ?? ''));
  return withoutThe(plainWords(is_version ? rest : text));
}

function plainWords(text: string): string {
  return text
    .replace(/[™®©℠]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(?<=\d)\.(?=\d)/g, ' point ')
    .replace(/['’‘`´.]/g, '')
    .replaceAll('&', ' and ')
    .replaceAll('+', ' plus ')
    .replaceAll('%', ' percent ')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

const withoutThe = (key: string) => key.replace(/^the /, '');

/** Between the maker and the dish. No name has it once it is written to be compared. */
const SEPARATOR = '|';

/**
 * What makes a dish the same as another: its maker and its name, each by itself. Two that only
 * resemble each other are different, which at worst has a dish recreated twice. Undefined when
 * nothing is left of the dish's name.
 */
export function dishKey({ maker_name, dish_name }: NamedDish): string | undefined {
  const maker = maker_name === null ? '' : textKey(maker_name);
  const dish = textKey(dish_name);
  if (!dish) return undefined;
  const is_maker_first = maker !== '' && dish.startsWith(`${maker} `);
  const own_name = is_maker_first ? withoutThe(dish.slice(maker.length + 1)) : dish;
  return `${maker}${SEPARATOR}${own_name}`;
}

/**
 * Whether two names can be forms of one maker's, as "Joe's" and "Joe's Sandwiches": the words of one
 * begin the other. A short name begins too many others, as "A" does "A&W".
 */
export function isLikelySameMaker(one: string | null, other: string | null): boolean {
  const [short = '', long = ''] = [textKey(one ?? ''), textKey(other ?? '')].sort(
    (a, b) => a.length - b.length,
  );
  if (short === long) return short !== '';
  const letters_count = short.match(/\p{L}/gu)?.length ?? 0;
  return letters_count >= 4 && long.startsWith(`${short} `);
}
