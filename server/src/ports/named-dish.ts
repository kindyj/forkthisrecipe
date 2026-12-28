import type { NamedDish } from '@forkthisrecipe/shared';

const MAX_DISH = { length: 80, words: 12 };
const MAX_MAKER = { length: 60, words: 8 };

/** Letters, marks, digits, spaces and what is found in the names of dishes. A slash is for ½ as 1/2. */
const NAME_CHARACTERS = /^(?:[\p{L}\p{M}\p{N} '’‘ʻ`´"“”&+.,!#%$°™®©()\-‐–—·]|(?<=\d)\/(?=\d))+$/u;
const NOT_IN_A_NAME = [
  // Letters and marks that show nothing.
  /\p{Default_Ignorable_Code_Point}/u,
  // A dot straight before a word, as in a web address.
  /[\p{L}\p{N}]\.\p{L}{2}/u,
  // More marks on one letter than any script has.
  /\p{M}{4}/u,
  // Seven digits, as in a phone number.
  /(?:\p{Nd}\P{Nd}*){7}/u,
];

/**
 * The names of a dish as an AI gave them, or nothing if one of them cannot be a name. They are shown
 * to everybody, so this holds whatever the AI was sent. A maker given as blank is none.
 */
export function readNamedDish(given: {
  dish_name: string | null;
  maker_name: string | null;
}): NamedDish | undefined {
  const dish_name = readName(given.dish_name ?? '', MAX_DISH);
  if (dish_name === undefined) return undefined;
  if (!given.maker_name?.trim()) return { dish_name, maker_name: null };
  const maker_name = readName(given.maker_name, MAX_MAKER);
  return maker_name === undefined ? undefined : { dish_name, maker_name };
}

function readName(given: string, max: typeof MAX_DISH): string | undefined {
  const name = given
    .normalize('NFC')
    .replace(/\p{Zs}+/gu, ' ')
    .trim();
  const is_name =
    name.length <= max.length &&
    name.split(' ').length <= max.words &&
    /[\p{L}\p{N}]/u.test(name) &&
    NAME_CHARACTERS.test(name) &&
    !NOT_IN_A_NAME.some((pattern) => pattern.test(name));
  return is_name ? name : undefined;
}
