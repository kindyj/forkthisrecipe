const MIN_CHARACTERS = 3;
const MAX_WORDS = 8;
/** Never one word, which alone finds too much that has nothing to do with the ingredient. */
const SHORTER_WORDS_COUNTS = [3, 2];

/**
 * What such a term finds has little to do with the ingredient: "of tartar", "- sifted". A quotation
 * mark is no such mark, since it belongs to the word after it: '"00" flour'.
 */
const STARTS_BADLY =
  /^(?:(?:of|and|or|with|in|for|the|a|to|from)\s|(?!\p{Quotation_Mark})[^\p{L}\p{N}])/iu;
/** What stands in parentheses. The wide ones are those of Chinese and Japanese. */
const IN_PARENTHESES = /[(（][^)）]*[)）]?/g;
/** A comma, but not one inside a number. */
const COMMA = /[,，、](?!\d)/;

/**
 * What to look for at Kroger for an ingredient, in turn, until something is found: the name as far
 * as Kroger takes one, then at most two shorter terms. There is none when the name is too short.
 *
 * What a thing is comes last in a name, so the shorter terms are its last three words and its last
 * two. One that starts with a joining word or a mark is passed over.
 */
export function searchTerms(name: string): string[] {
  const whole_term = wordsOf(name).slice(0, MAX_WORDS).join(' ');
  if ([...whole_term].length < MIN_CHARACTERS) return [];
  // Outside these a name says how the thing is prepared, or what may take its place.
  const [before_comma = ''] = name.replace(IN_PARENTHESES, ' ').trim().split(COMMA);
  const main_words = wordsOf(before_comma);

  const shorter_terms = SHORTER_WORDS_COUNTS.map((count) => main_words.slice(-count))
    .filter((words) => words.length > 1)
    .map((words) => words.join(' '))
    .filter((term) => !STARTS_BADLY.test(term));
  return [...new Set([whole_term, ...shorter_terms])];
}

const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean);
