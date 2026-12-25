import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import { RecipeText } from '@/recipe-content';
import { useServices } from '@/services';
import {
  Actions,
  Button,
  LoadingPage,
  Page,
  Paragraph,
  Problem,
  Quiet,
  Status,
  TextLink,
  useLoaded,
  useSend,
} from '@/ui';
import { CheckSection } from './check-section';
import { madeWords } from './version-words';

/** One version in full, and the way to make it the household's own. */
export function VersionScreen() {
  const { api, device } = useServices();
  const { recipe_id = '', version_id = '' } = useLocalSearchParams<{
    recipe_id: string;
    version_id: string;
  }>();
  const load = useCallback(
    () => api.getVersion(recipe_id, version_id),
    [api, recipe_id, version_id],
  );
  const { loaded: version, problem: load_problem, reload } = useLoaded(load);
  const { is_sending, problem, send } = useSend();
  const way_back = { href: `/recipes/${recipe_id}/versions`, label: 'All versions' } as const;

  if (!version) {
    const waiting = {
      title: 'Version',
      way_back,
      wide_width: 'form',
      problem: load_problem,
    } as const;
    return <LoadingPage {...waiting} onRetry={() => void reload()} />;
  }
  return (
    <Page title={version.content.title} way_back={way_back} wide_width="form">
      <Quiet>{`Version ${version.version_number}. ${madeWords(version, device)}.`}</Quiet>
      {version.change_summary && <Paragraph>{version.change_summary}</Paragraph>}
      <Status words={version.is_current ? 'This is our version.' : undefined} />
      {!version.is_current && (
        <Actions>
          <Button
            label="Make this our version"
            is_disabled={is_sending}
            onPress={() =>
              void send(async () => {
                await api.setCurrentVersion(recipe_id, version.id);
                await reload();
              })
            }
          />
        </Actions>
      )}
      <Problem words={problem} />
      <RecipeText
        content={version.content}
        below_steps={
          <CheckSection
            key={version.id}
            recipe_id={recipe_id}
            version={version}
            onChecked={reload}
          />
        }
      />
      <TextLink href={`/recipes/${recipe_id}`}>Back to the recipe</TextLink>
    </Page>
  );
}
