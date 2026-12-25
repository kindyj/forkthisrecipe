import type { RecipeSummary } from '@forkthisrecipe/shared';
import { useCallback } from 'react';

import { VERDICT_WORDS } from '@/cookings';
import { useServices } from '@/services';
import { useReturnToSource } from '@/sources';
import {
  LinkButton,
  LinkCard,
  LoadProblem,
  MoreButton,
  Page,
  Paragraph,
  Quiet,
  showDay,
  Subheading,
  TextLink,
  usePages,
} from '@/ui';

/** Home: everything the household has saved, the newest first. */
export function RecipeBoxScreen() {
  const { api } = useServices();
  useReturnToSource();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { recipes, next_cursor } = await api.listRecipes(cursor);
      return { items: recipes, next_cursor };
    },
    [api],
  );
  const { items: recipes, problem, reload, ...more } = usePages(readPage);

  return (
    <Page title="Recipe box">
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {!recipes && !problem && <Paragraph>One moment…</Paragraph>}
      {recipes?.length === 0 && (
        <Paragraph>
          Save a recipe here, and note what you changed and whether you liked it each time you cook
          it. Everybody in your household sees the same box, so nothing you learn is lost.
        </Paragraph>
      )}
      <LinkButton href="/add-recipe" label="Add a recipe" />
      {recipes?.map((recipe) => (
        <RecipeRow key={recipe.id} recipe={recipe} />
      ))}
      <MoreButton {...more} />
      <TextLink href="/settings">Settings</TextLink>
    </Page>
  );
}

function RecipeRow({ recipe }: { recipe: RecipeSummary }) {
  const { id, title, open_next_time_count } = recipe;
  return (
    <LinkCard href={`/recipes/${id}`}>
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
