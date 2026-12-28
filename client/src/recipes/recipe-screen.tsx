import type { Recipe } from '@forkthisrecipe/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { NextTimeNotes } from '@/cookings';
import { KrogerButton } from '@/kroger';
import { RecipeText, useRecipe } from '@/recipe-content';
import { RecreationMark, SearchSuggestions } from '@/recreations';
import { useServices } from '@/services';
import { ShareButton, SourceCredit } from '@/sources';
import {
  Beside,
  Button,
  Form,
  Heading,
  LinkButton,
  LoadingPage,
  LoadProblem,
  Page,
  Paragraph,
  Part,
  Quiet,
} from '@/ui';
import { CheckSection } from '@/versions';

const WAY_BACK = { href: '/', label: 'Recipe box' } as const;

/** What the household cooks from now, below what it wanted to try next. */
export function RecipeScreen() {
  const { recipe, problem, reload } = useRecipe();
  if (!recipe) {
    const waiting = { title: 'Recipe', way_back: WAY_BACK, wide_width: 'full', problem } as const;
    return <LoadingPage {...waiting} onRetry={() => void reload()} />;
  }
  const { id, source, recreation, where_from, current_version, times_cooked } = recipe;
  return (
    <Page title={recipe.title} way_back={WAY_BACK} wide_width="full">
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      <Beside>
        <Part>
          {recreation && <RecreationMark {...recreation} />}
          <Quiet>{`Our version: version ${current_version.version_number}`}</Quiet>
          <NextTimeNotes
            key={id}
            notes={recipe.open_next_time_notes}
            open_count={recipe.open_next_time_count}
            onChange={reload}
          />
        </Part>
        <Part width="side">
          <LinkButton href={`/recipes/${id}/cook`} label="I cooked this" />
          <KrogerButton recipe_id={id} version_id={current_version.id} />
        </Part>
      </Beside>
      <RecipeText
        content={current_version.content}
        below_steps={
          <CheckSection
            key={current_version.id}
            recipe_id={id}
            version={current_version}
            onChecked={reload}
          />
        }
      >
        {source && <SourceCredit source={source} />}
        <SearchSuggestions recipe_id={id} />
        {where_from && (
          <>
            <Heading>Where it is from</Heading>
            <Paragraph>{where_from}</Paragraph>
          </>
        )}
        <Heading>What we did with it</Heading>
        <LinkButton href={`/recipes/${id}/edit`} label="Fork it" tone="plain" />
        <Quiet>Make your own version. This one is kept.</Quiet>
        <LinkButton
          href={`/recipes/${id}/versions`}
          label={`Versions (${newestNumber(recipe)})`}
          tone="plain"
        />
        <LinkButton
          href={`/recipes/${id}/cookings`}
          label={`Cookings (${times_cooked})`}
          tone="plain"
        />
        {source && !source.is_hidden && (
          <>
            <LinkButton
              href={`/recipes/${id}/report-mistake`}
              label="Report a mistake"
              tone="plain"
            />
            <Quiet>For something the site got wrong when it read the original.</Quiet>
            <ShareButton page_path={`/r/${source.source_id}`} />
          </>
        )}
        {recreation && !recreation.is_removed && (
          <ShareButton page_path={`/recreations/${recreation.recreation_id}`} />
        )}
        <RemoveRecipe recipe_id={id} />
      </RecipeText>
    </Page>
  );
}

/** Versions are numbered from 1 and none is ever deleted, so the newest one's number counts them. */
const newestNumber = ({ versions, current_version }: Recipe) =>
  versions[0]?.version_number ?? current_version.version_number;

function RemoveRecipe({ recipe_id }: { recipe_id: string }) {
  const { api } = useServices();
  const router = useRouter();
  const [is_asking, setIsAsking] = useState(false);

  if (!is_asking) {
    return <Button label="Remove from our box" tone="plain" onPress={() => setIsAsking(true)} />;
  }
  return (
    <>
      <Paragraph>
        Every version and cooking of this recipe is deleted, for everybody in your household. This
        cannot be undone.
      </Paragraph>
      <Form
        submit_label="Remove it for good"
        tone="danger"
        onSubmit={async () => {
          await api.removeRecipe(recipe_id);
          router.dismissTo('/');
        }}
      />
      <Button label="Keep it" tone="plain" onPress={() => setIsAsking(false)} />
    </>
  );
}
