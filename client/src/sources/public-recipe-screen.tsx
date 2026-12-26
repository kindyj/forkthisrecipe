import type { Source } from '@forkthisrecipe/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { RefusedError } from '@/api';
import { LegalLinks } from '@/legal';
import { RecipeText } from '@/recipe-content';
import { useServices, useSessionStatus } from '@/services';
import {
  Beside,
  Button,
  LoadingPage,
  Page,
  Paragraph,
  Part,
  Problem,
  Quiet,
  Status,
  TextLink,
  useIsOpen,
  useLoaded,
  useMadeId,
  useSend,
} from '@/ui';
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
    return (
      <Page title="This recipe is not available">
        <Paragraph>It may have been taken off the site, or the link may not be complete.</Paragraph>
        <TextLink href="/">Fork This Recipe home</TextLink>
      </Page>
    );
  }
  return <PublicRecipe source={loaded.source} onHidden={() => setHiddenId(source_id)} />;
}

function PublicRecipe({ source, onHidden }: { source: Source; onHidden: () => void }) {
  const [is_asking, setIsAsking] = useState(false);
  return (
    <Page title={source.content.title} wide_width="full">
      <Beside>
        <Part>
          <Paragraph>
            {`This recipe is by ${source.creator_name ?? 'whoever made the original'}. It was rewritten by AI from ${describeOriginal(source)}.`}
          </Paragraph>
        </Part>
        <Part width="side">
          <SaveButton source={source} />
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

function SaveButton({ source }: { source: Source }) {
  const { api, wanted_source_id } = useServices();
  const is_signed_in = useSessionStatus() === 'signed_in';
  const router = useRouter();
  const makeId = useMadeId();
  const isOpen = useIsOpen();
  const { is_sending, problem, send } = useSend();

  async function save() {
    if (!is_signed_in) {
      await wanted_source_id.choose(source.source_id);
      router.push('/sign-up');
      return;
    }
    const { url } = source;
    const recipe = await api.importRecipe({ id: makeId(url), url });
    if (isOpen()) router.push(`/recipes/${recipe.id}`);
  }

  return (
    <>
      <Button
        label="Save to my recipe box"
        is_disabled={is_sending}
        onPress={() => void send(save)}
      />
      <Status words={is_sending ? 'Saving…' : undefined} />
      <Problem words={problem} />
      <Quiet>
        {is_signed_in
          ? 'Saving it uses none of your imports.'
          : 'You need a free account. We bring you back here afterwards.'}
      </Quiet>
    </>
  );
}
