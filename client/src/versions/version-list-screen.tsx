import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import { useServices } from '@/services';
import {
  LinkCard,
  LoadProblem,
  MoreButton,
  Page,
  Paragraph,
  Quiet,
  Subheading,
  usePages,
} from '@/ui';
import { madeWords } from './version-words';

/** Everything a recipe has said, the newest first. */
export function VersionListScreen() {
  const { api, device } = useServices();
  const { recipe_id = '' } = useLocalSearchParams<{ recipe_id: string }>();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { versions, next_cursor } = await api.listVersions(recipe_id, cursor);
      return { items: versions, next_cursor };
    },
    [api, recipe_id],
  );
  const { items: versions, problem, reload, ...more } = usePages(readPage);

  return (
    <Page
      title="Versions"
      way_back={{ href: `/recipes/${recipe_id}`, label: 'Back to the recipe' }}
      wide_width="form"
    >
      <Paragraph>Every version is kept. Open one to read it or to make it ours.</Paragraph>
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {!versions && !problem && <Paragraph>One moment…</Paragraph>}
      {versions?.map((version) => (
        <LinkCard key={version.id} href={`/recipes/${recipe_id}/versions/${version.id}`}>
          <Subheading>
            {`Version ${version.version_number}${version.is_current ? ' · our version' : ''}`}
          </Subheading>
          <Paragraph>{version.change_summary ?? 'How it started.'}</Paragraph>
          <Quiet>{madeWords(version, device)}</Quiet>
        </LinkCard>
      ))}
      <MoreButton {...more} />
    </Page>
  );
}
