import type { WebSearch } from '@forkthisrecipe/shared';

/**
 * What the AI searched for to write a recipe, by the recipe's id. It is for the member who asked, on
 * the device they asked from, so it is held in memory and nowhere else.
 */
export interface WebSearches {
  remember(recipe_id: string, web_search: WebSearch): void;
  find(recipe_id: string): WebSearch | undefined;
  forgetAll(): void;
}

export function createWebSearches(): WebSearches {
  const held = new Map<string, WebSearch>();
  return {
    remember: (recipe_id, web_search) => void held.set(recipe_id, web_search),
    find: (recipe_id) => held.get(recipe_id),
    forgetAll: () => held.clear(),
  };
}
