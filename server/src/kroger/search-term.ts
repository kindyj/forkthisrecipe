const MIN_CHARACTERS = 3;
const MAX_WORDS = 8;

/** An ingredient's name as far as Kroger takes one, or undefined when it is too short to look for. */
export function searchTerm(name: string): string | undefined {
  const words = name.trim().split(/\s+/);
  const term = words.slice(0, MAX_WORDS).join(' ');
  return [...term].length < MIN_CHARACTERS ? undefined : term;
}
