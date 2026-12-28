import type { Recreation } from '@forkthisrecipe/shared';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { RefusedError } from '@/api';
import { LegalLinks } from '@/legal';
import { RecipeNotAvailable, RecipeText, SaveButton } from '@/recipe-content';
import { useServices, useSessionStatus } from '@/services';
import { Beside, LoadingPage, Page, Paragraph, Part, TextLink, useLoaded } from '@/ui';
import { AdminRemoval } from './admin-removal';
import { RecreationMark } from './recreation-mark';

/** A recreation's own page, open to everybody. It shows nothing of who asked for it. */
export function PublicRecreationScreen() {
  const { api } = useServices();
  const { recreation_id = '' } = useLocalSearchParams<{ recreation_id: string }>();
  const load = useCallback(async () => {
    try {
      return { recreation: await api.getRecreation(recreation_id) };
    } catch (error) {
      if (error instanceof RefusedError && error.status === 404) return { recreation: undefined };
      throw error;
    }
  }, [api, recreation_id]);
  const { loaded, problem, reload } = useLoaded(load);
  const [removed_id, setRemovedId] = useState<string>();

  if (removed_id === recreation_id) {
    return (
      <Page title="This recipe is removed now">
        <Paragraph>Nobody can open its page any more.</Paragraph>
        <TextLink href="/">Fork This Recipe home</TextLink>
      </Page>
    );
  }
  if (!loaded) {
    const waiting = { title: 'Recipe', wide_width: 'full', problem } as const;
    return <LoadingPage {...waiting} onRetry={() => void reload()} />;
  }
  if (!loaded.recreation) return <RecipeNotAvailable />;
  return (
    <PublicRecreation
      recreation={loaded.recreation}
      onRemoved={() => setRemovedId(recreation_id)}
    />
  );
}

interface PublicRecreationProps {
  recreation: Recreation;
  onRemoved: () => void;
}

function PublicRecreation({ recreation, onRemoved }: PublicRecreationProps) {
  const { api, wanted_recreation_id } = useServices();
  const is_signed_in = useSessionStatus() === 'signed_in';
  const { recreation_id, content } = recreation;
  return (
    <Page title={content.title} wide_width="full">
      <Beside>
        <Part>
          <RecreationMark {...recreation} />
        </Part>
        <Part width="side">
          <SaveButton
            saved_key={recreation_id}
            save={(id) => api.saveRecreation({ id, recreation_id })}
            rememberWanted={() => wanted_recreation_id.choose(recreation_id)}
          />
        </Part>
      </Beside>
      <RecipeText content={content}>
        {is_signed_in && <AdminRemoval recreation_id={recreation_id} onRemoved={onRemoved} />}
        <LegalLinks />
        <TextLink href="/">Fork This Recipe home</TextLink>
      </RecipeText>
    </Page>
  );
}
