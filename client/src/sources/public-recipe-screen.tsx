import type { Source } from '@forkthisrecipe/shared';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { RefusedError } from '@/api';
import { LegalLinks } from '@/legal';
import { RecipeNotAvailable, RecipeText, SaveButton } from '@/recipe-content';
import { useServices } from '@/services';
import { Beside, Button, LoadingPage, Page, Paragraph, Part, TextLink, useLoaded } from '@/ui';
import { isFacebookReel, isInstagramPost } from './reel';
import { RemovalForm } from './removal-form';
import { SourceCredit } from './source-credit';

/** A source's own page, open to everybody. It shows nothing of any household's. */
export function PublicRecipeScreen() {
  const { api } = useServices();
  const { source_id = '' } = useLocalSearchParams<{ source_id: string }>();
  const load = useCallback(async () => {
    try {
      return { source: await api.getSource(source_id) };
    } catch (error) {
      if (error instanceof RefusedError && error.status === 404) return { source: undefined };
      throw error;
    }
  }, [api, source_id]);
  const { loaded, problem, reload } = useLoaded(load);
  const [hidden_id, setHiddenId] = useState<string>();

  if (hidden_id === source_id) {
    return (
      <Page title="This page is hidden now">
        <Paragraph>Nobody can open it or save the recipe from here any more.</Paragraph>
        <TextLink href="/">Fork This Recipe home</TextLink>
      </Page>
    );
  }
  if (!loaded) {
    return (
      <LoadingPage
        title="Recipe"
        wide_width="full"
        problem={problem}
        onRetry={() => void reload()}
      />
    );
  }
  if (!loaded.source) {
    return <RecipeNotAvailable />;
  }
  return <PublicRecipe source={loaded.source} onHidden={() => setHiddenId(source_id)} />;
}

function PublicRecipe({ source, onHidden }: { source: Source; onHidden: () => void }) {
  const { api, wanted_source_id } = useServices();
  const [is_asking, setIsAsking] = useState(false);
  const { source_id, url } = source;
  return (
    <Page title={source.content.title} wide_width="full">
      <Beside>
        <Part>
          <Paragraph>
            {`This recipe is by ${source.creator_name ?? 'whoever made the original'}. It was rewritten by AI from ${describeOriginal(source)}.`}
          </Paragraph>
        </Part>
        <Part width="side">
          <SaveButton
            saved_key={url}
            save={(id) => api.importRecipe({ id, url })}
            rememberWanted={() => wanted_source_id.choose(source_id)}
          />
        </Part>
      </Beside>
      <RecipeText content={source.content}>
        <SourceCredit source={source} />
        {is_asking ? (
          <RemovalForm
            address={source.url}
            onHidden={onHidden}
            onCancel={() => setIsAsking(false)}
          />
        ) : (
          <Button
            label="Ask for this page to be removed"
            tone="plain"
            onPress={() => setIsAsking(true)}
          />
        )}
        <LegalLinks />
        <TextLink href="/">Fork This Recipe home</TextLink>
      </RecipeText>
    </Page>
  );
}

/** What the AI read. */
function describeOriginal(source: Source): string {
  if (source.kind === 'youtube') return 'their video';
  // Of these it may have been the caption or the video.
  if (isFacebookReel(source)) return 'their Facebook reel';
  return isInstagramPost(source) ? 'their Instagram post' : 'their page';
}
