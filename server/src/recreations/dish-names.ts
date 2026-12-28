import type { NamedDish } from '@forkthisrecipe/shared';

/**
 * A name as it is compared: without case, accents, apostrophes, dots and trade marks, and with one
 * space for whatever else stands between words. Only the marks of the Latin alphabet are dropped,
 * because in others a mark makes another letter. Undefined when nothing is left.
 */
export function textKey(text: string): string | undefined {
  const words = text
    .replace(/[™®©℠]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’‘`´.]/g, '')
    .replaceAll('&', ' and ')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
  return words || undefined;
}

/**
 * What makes a dish the same as another: its maker and its name. Two that only resemble each other
 * are different, which at worst has a dish recreated twice.
 */
export function dishKey({ maker_name, dish_name }: NamedDish): string | undefined {
  const maker = maker_name === null ? '' : `${textKey(maker_name) ?? ''} `.trimStart();
  let dish = textKey(dish_name);
  if (dish === undefined) return undefined;
  if (maker && dish.startsWith(maker)) dish = dish.slice(maker.length);
  return `${maker}${dish.replace(/^the (?=.)/, '')}`;
}
