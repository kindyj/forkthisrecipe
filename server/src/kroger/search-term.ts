const MIN_CHARACTERS = 3;
const MAX_WORDS = 8;
/** One word alone finds too much that has nothing to do with the ingredient. */
const MIN_WORDS_WHEN_SHORTENED = 2;

/** What stands in parentheses. The wide ones are those of Chinese and Japanese. */
const IN_PARENTHESES = /[(（][^)）]*[)）]?/g;
/** A comma, but not one inside a number. */
const COMMA = /[,，、](?!\d)/;

/**
 * What to look for at Kroger for an ingredient, in turn, until something is found: the name as far
 * as Kroger takes one, then at most two shorter terms. There is none when the name is too short.
 *
 * What a thing is comes last in a name, so words go from the front. The second shorter term is the
 * last two words, however long the name is.
 */
export function searchTerms(name: string): string[] {
  const all_words = wordsOf(name);
  const sent_words = all_words.slice(0, MAX_WORDS);
  // Outside these a name says how the thing is prepared, or what may take its place.
  const [before_comma = ''] = name.replace(IN_PARENTHESES, ' ').trim().split(COMMA);
  const main_words = wordsOf(before_comma);

  const terms = [sent_words.join(' ')];
  if (main_words.length >= MIN_WORDS_WHEN_SHORTENED) {
    const is_shorter_already = main_words.join(' ') !== all_words.join(' ');
    const next_count = is_shorter_already ? MAX_WORDS : sent_words.length - 1;
    for (const words_count of [next_count, MIN_WORDS_WHEN_SHORTENED]) {
      terms.push(main_words.slice(-Math.max(words_count, MIN_WORDS_WHEN_SHORTENED)).join(' '));
    }
  }
  return [...new Set(terms)].filter((term) => [...term].length >= MIN_CHARACTERS);
}

const wordsOf = (text: string) => text.trim().split(/\s+/).filter(Boolean);
