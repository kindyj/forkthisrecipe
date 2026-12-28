import type { Cooking } from '@forkthisrecipe/shared';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { useServices } from '@/services';
import {
  Actions,
  Button,
  Card,
  LoadProblem,
  MoreButton,
  Page,
  Paragraph,
  Problem,
  Quiet,
  showDay,
  TextLink,
  usePages,
  useSend,
} from '@/ui';
import { EditCooking } from './edit-cooking';
import { VERDICT_WORDS } from './verdicts';

const STATE_WORDS = { none: '', open: 'still to try', done: 'done', dismissed: 'dismissed' };

/** Every time a recipe was cooked, the latest first. */
export function CookingListScreen() {
  const { api } = useServices();
  const { recipe_id = '' } = useLocalSearchParams<{ recipe_id: string }>();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { cookings, next_cursor } = await api.listCookings(recipe_id, cursor);
      return { items: cookings, next_cursor };
    },
    [api, recipe_id],
  );
  const { items: cookings, problem, reload, ...more } = usePages(readPage);

  return (
    <Page
      title="Cookings"
      way_back={{ href: `/recipes/${recipe_id}`, label: 'Back to the recipe' }}
      wide_width="form"
    >
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {!cookings && !problem && <Paragraph>One moment…</Paragraph>}
      {cookings?.length === 0 && (
        <>
          <Paragraph>You have not cooked this yet.</Paragraph>
          <TextLink href={`/recipes/${recipe_id}/cook`}>I cooked this</TextLink>
        </>
      )}
      {cookings?.map((cooking) => (
        <CookingCard key={cooking.id} cooking={cooking} onChange={reload} />
      ))}
      <MoreButton {...more} />
    </Page>
  );
}

function CookingCard({ cooking, onChange }: { cooking: Cooking; onChange: () => Promise<void> }) {
  const { api } = useServices();
  const [open_part, setOpenPart] = useState<'edit' | 'delete'>();
  const { is_sending, problem, send, forgetProblem } = useSend();
  const day = showDay(cooking.cooked_at_ms, cooking.utc_offset_mins);
  const close = () => {
    forgetProblem();
    setOpenPart(undefined);
  };

  if (open_part === 'edit') {
    return (
      <Card>
        <EditCooking
          cooking={cooking}
          onCancel={close}
          onSaved={async () => {
            await onChange();
            close();
          }}
        />
      </Card>
    );
  }
  return (
    <Card>
      <Paragraph>{`${VERDICT_WORDS[cooking.verdict]} · ${day}`}</Paragraph>
      <Quiet>{`Version ${cooking.version_number}`}</Quiet>
      {cooking.change_note && <Paragraph>{`You changed: ${cooking.change_note}`}</Paragraph>}
      {cooking.new_version_id && (
        <TextLink href={`/recipes/${cooking.recipe_id}/versions/${cooking.new_version_id}`}>
          {`That became version ${cooking.new_version_number}`}
        </TextLink>
      )}
      {cooking.next_time_note && (
        <Paragraph>
          {`Next time: ${cooking.next_time_note} (${STATE_WORDS[cooking.next_time_state]})`}
        </Paragraph>
      )}
      {open_part === 'delete' ? (
        <>
          <Paragraph>
            Delete this cooking? Its verdict and notes are lost. A version made from it stays.
          </Paragraph>
          <Problem words={problem} />
          <Actions>
            <Button
              label="Delete it for good"
              tone="danger"
              is_disabled={is_sending}
              onPress={() =>
                void send(async () => {
                  await api.deleteCooking(cooking.id);
                  await onChange();
                })
              }
            />
            <Button label="Keep it" tone="plain" is_disabled={is_sending} onPress={close} />
          </Actions>
        </>
      ) : (
        <Actions>
          <Button
            label="Edit"
            spoken_label={`Edit the cooking of ${day}`}
            tone="plain"
            onPress={() => setOpenPart('edit')}
          />
          <Button
            label="Delete"
            spoken_label={`Delete the cooking of ${day}`}
            tone="plain"
            onPress={() => setOpenPart('delete')}
          />
        </Actions>
      )}
    </Card>
  );
}
