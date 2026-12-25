import type { Cooking, LogCookingReply } from '@forkthisrecipe/shared';
import type { Href } from 'expo-router';
import { useCallback } from 'react';

import { useServices } from '@/services';
import { Card, LoadProblem, Page, Paragraph, Quiet, TextLink, useLoaded } from '@/ui';
import { VERDICT_WORDS } from './verdicts';

interface CookingSavedProps {
  saved: LogCookingReply;
  way_back: { href: Href; label: string };
}

/** What became of a cooking that was logged: it is saved, with a new version or without one. */
export function CookingSaved({ saved, way_back }: CookingSavedProps) {
  const { cooking, version_outcome, message } = saved;
  const is_made = version_outcome === 'made' && cooking.new_version_id !== null;
  return (
    <Page
      title={is_made ? 'Saved, with a new version' : 'Saved'}
      way_back={way_back}
      wide_width="form"
    >
      <Paragraph>{`Verdict: ${VERDICT_WORDS[cooking.verdict]}.`}</Paragraph>
      {cooking.next_time_note && (
        <Paragraph>Your note for next time is on top of the recipe.</Paragraph>
      )}
      {is_made && <NewVersion cooking={cooking} version_id={cooking.new_version_id ?? ''} />}
      {message && <Paragraph>{message}</Paragraph>}
      {!is_made && cooking.change_note && (
        <>
          <Card>
            <Quiet>What you changed</Quiet>
            <Paragraph>{cooking.change_note}</Paragraph>
          </Card>
          <TextLink href={`/recipes/${cooking.recipe_id}/edit`}>
            Write the new version by hand
          </TextLink>
        </>
      )}
    </Page>
  );
}

function NewVersion({ cooking, version_id }: { cooking: Cooking; version_id: string }) {
  const { api } = useServices();
  const { recipe_id, new_version_number } = cooking;
  const load = useCallback(
    () => api.getVersion(recipe_id, version_id),
    [api, recipe_id, version_id],
  );
  const { loaded: version, problem, reload } = useLoaded(load);
  return (
    <>
      <Paragraph>{`Version ${new_version_number} is now our version.`}</Paragraph>
      {version?.change_summary && (
        <Card>
          <Quiet>What is different</Quiet>
          <Paragraph>{version.change_summary}</Paragraph>
        </Card>
      )}
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      <TextLink href={`/recipes/${recipe_id}/versions/${version_id}`}>Read it</TextLink>
    </>
  );
}
