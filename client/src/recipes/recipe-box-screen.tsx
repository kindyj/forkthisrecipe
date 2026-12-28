import type { RecipeSummary } from '@forkthisrecipe/shared';
import { useCallback } from 'react';

import { VERDICT_WORDS } from '@/cookings';
import { useReturnToRecreation } from '@/recreations';
import { useServices } from '@/services';
import { useReturnToSource } from '@/sources';
import {
  Actions,
  CardGrid,
  LinkButton,
  LinkCard,
  LoadProblem,
  MoreButton,
  Page,
  Paragraph,
  Prose,
  Quiet,
  showDay,
  Subheading,
  TextLink,
  useIsWide,
  usePages,
} from '@/ui';

/** Home: everything the household has saved, the newest first. */
export function RecipeBoxScreen() {
  const { api } = useServices();
  const is_wide = useIsWide();
  useReturnToSource();
  useReturnToRecreation();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { recipes, next_cursor } = await api.listRecipes(cursor);
      return { items: recipes, next_cursor };
    },
    [api],
  );
  const { items: recipes, problem, reload, ...more } = usePages(readPage);

  return (
    <Page title="Recipe box" wide_width="full">
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {!recipes && !problem && <Paragraph>One moment…</Paragraph>}
      {recipes?.length === 0 && (
        <Prose>
          <Paragraph>
            Save a recipe here, and note what you changed and whether you liked it each time you
            cook it. Everybody in your household sees the same box, so nothing you learn is lost.
          </Paragraph>
        </Prose>
      )}
      {/* The bar across the top of a wide window leads there too, and to the settings. */}
      {(!is_wide || recipes?.length === 0) && (
        <Actions>
          <LinkButton href="/add-recipe" label="Add a recipe" />
        </Actions>
      )}
      {recipes && recipes.length > 0 && (
        <CardGrid across={3}>
          {recipes.map((recipe) => (
            <RecipeCard key={recipe.id} recipe={recipe} />
          ))}
        </CardGrid>
      )}
      <MoreButton {...more} />
      {!is_wide && <TextLink href="/settings">Settings</TextLink>}
    </Page>
  );
}

function RecipeCard({ recipe }: { recipe: RecipeSummary }) {
  const { id, title, open_next_time_count } = recipe;
  return (
    <LinkCard href={`/recipes/${id}`} is_in_grid>
      <Subheading>{title}</Subheading>
      <Quiet>{cookedWords(recipe)}</Quiet>
      {open_next_time_count > 0 && (
        <Paragraph>
          {open_next_time_count === 1
            ? '→ 1 note for next time'
            : `→ ${open_next_time_count} notes for next time`}
        </Paragraph>
      )}
    </LinkCard>
  );
}

function cookedWords({ times_cooked, last_cooking }: RecipeSummary): string {
  if (!last_cooking) return 'Not cooked yet';
  const times = times_cooked === 1 ? 'Cooked once' : `Cooked ${times_cooked} times`;
  const { verdict, cooked_at_ms, utc_offset_mins } = last_cooking;
  return `${times} · ${VERDICT_WORDS[verdict]}, ${showDay(cooked_at_ms, utc_offset_mins)}`;
}
