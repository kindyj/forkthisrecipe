import type { NamedDish } from '@forkthisrecipe/shared';

/**
 * A name as it is compared: without case, accents, apostrophes, dots and trade marks, and with one
 * space for whatever else stands between words. Only the marks of the Latin alphabet are dropped,
 * because in others a mark makes another letter. A "the" before the rest is dropped too.
 */
function textKey(text: string): string {
  return withoutThe(
    text
      .replace(/[™®©℠]/g, '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/['’‘`´.]/g, '')
      .replaceAll('&', ' and ')
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
      .trim(),
  );
}

const withoutThe = (key: string) => key.replace(/^the (?=.)/, '');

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

/** Whether both are dishes of one maker. A dish that is nobody's has none to share. */
export function isSameMaker(one: NamedDish, other: NamedDish): boolean {
  if (one.maker_name === null || other.maker_name === null) return false;
  return textKey(one.maker_name) === textKey(other.maker_name);
}
