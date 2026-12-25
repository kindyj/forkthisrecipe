import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import { useServices } from '@/services';
import { useLoaded } from '@/ui';

/** The recipe the screen's address names, read again while the screen is looked at. */
export function useRecipe() {
  const { api } = useServices();
  const { recipe_id = '' } = useLocalSearchParams<{ recipe_id: string }>();
  const load = useCallback(() => api.getRecipe(recipe_id), [api, recipe_id]);
  const { loaded: recipe, problem, reload } = useLoaded(load);
  return { recipe_id, recipe, problem, reload };
}
