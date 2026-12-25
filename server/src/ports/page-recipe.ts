import { z } from 'zod';

const MAX_NAME_LENGTH = 200;
/** Real pages nest a recipe three or four deep. */
const MAX_DEPTH = 8;

/** What of https://schema.org/Recipe the AI needs. The rest, such as reviews, can be very long. */
const RECIPE_KEYS = [
  'name',
  'description',
  'recipeYield',
  'prepTime',
  'cookTime',
  'totalTime',
  'recipeIngredient',
  'recipeInstructions',
];

const nodeSchema = z.record(z.string(), z.unknown());
type LinkedNode = z.infer<typeof nodeSchema>;

export interface PageRecipe {
  /** The recipe as JSON. */
  text: string;
  author_name: string | null;
  author_url: string | null;
}

/** Finds the first recipe among a page's JSON-LD blocks, which sites put there for search engines. */
export function findPageRecipe(linked_data: string[]): PageRecipe | undefined {
  for (const block of linked_data) {
    const recipe = findRecipeNode(parseJson(block), MAX_DEPTH);
    if (!recipe?.recipeIngredient) continue;
    const kept = RECIPE_KEYS.filter((key) => key in recipe).map((key) => [key, recipe[key]]);
    return { text: JSON.stringify(Object.fromEntries(kept)), ...readAuthor(recipe.author) };
  }
  return undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function findRecipeNode(value: unknown, depth_left: number): LinkedNode | undefined {
  if (depth_left === 0) return undefined;
  if (Array.isArray(value)) return firstRecipeIn(value, depth_left);
  const node = nodeSchema.safeParse(value);
  if (!node.success) return undefined;
  if ([node.data['@type']].flat().includes('Recipe')) return node.data;
  return firstRecipeIn(Object.values(node.data), depth_left);
}

function firstRecipeIn(values: unknown[], depth_left: number): LinkedNode | undefined {
  for (const value of values) {
    const found = findRecipeNode(value, depth_left - 1);
    if (found) return found;
  }
  return undefined;
}

/** An author is a name, an object with a name, or a list of either. */
function readAuthor(value: unknown): Pick<PageRecipe, 'author_name' | 'author_url'> {
  const author: unknown = [value].flat()[0];
  const { name, url } = nodeSchema.safeParse(author).data ?? { name: author };
  return {
    author_name:
      typeof name === 'string' ? name.trim().slice(0, MAX_NAME_LENGTH).trim() || null : null,
    author_url: httpsAddress(url),
  };
}

/** The address if it is one a link may safely point to. */
export function httpsAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  const url = URL.parse(value);
  return url?.protocol === 'https:' ? url.href : null;
}
