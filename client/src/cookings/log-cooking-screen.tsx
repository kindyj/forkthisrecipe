import type { LogCookingReply, Recipe } from '@forkthisrecipe/shared';
import { useState } from 'react';

import { AllowanceLine, useAllowance } from '@/allowance';
import { useRecipe } from '@/recipe-content';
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
  useMadeId,
  useSend,
} from '@/ui';
import { newDraft, readCooking } from './cooking-draft';
import { CookingFields } from './cooking-fields';
import { CookingSaved } from './cooking-saved';

export function LogCookingScreen() {
  const { recipe_id, recipe, problem, reload } = useRecipe();
  const [saved, setSaved] = useState<LogCookingReply>();
  const way_back = { href: `/recipes/${recipe_id}`, label: 'Back to the recipe' } as const;

  if (saved) return <CookingSaved saved={saved} way_back={way_back} />;
  if (!recipe) {
    const waiting = { title: 'I cooked this', way_back, wide_width: 'form', problem } as const;
    return <LoadingPage {...waiting} onRetry={() => void reload()} />;
  }
  return <LogCooking recipe={recipe} way_back={way_back} onSaved={setSaved} />;
}

interface LogCookingProps {
  recipe: Recipe;
  way_back: { href: `/recipes/${string}`; label: string };
  onSaved: (saved: LogCookingReply) => void;
}

function LogCooking({ recipe, way_back, onSaved }: LogCookingProps) {
  const { api, device } = useServices();
  const { allowance } = useAllowance();
  // As it was when the screen opened, whatever another member makes current meanwhile.
  const [version] = useState(recipe.current_version);
  const [cooked] = useState(() => {
    const cooked_at_ms = device.nowMs();
    return { cooked_at_ms, utc_offset_mins: device.utcOffsetMinsAt(cooked_at_ms) };
  });
  const [draft, setDraft] = useState(() => newDraft(cooked.cooked_at_ms, device));
  const makeId = useMadeId();
  const { is_sending, problem, send } = useSend();

  const save = async () => {
    const cooking = { ...readCooking(draft, cooked, device), version_id: version.id };
    onSaved(await api.logCooking(recipe.id, { ...cooking, id: makeId(cooking) }));
  };
  const waiting_words = draft.change_note.trim()
    ? 'Saving, and writing your change into a new version. This can take a minute.'
    : 'Saving…';

  return (
    <Page title="I cooked this" way_back={way_back} wide_width="form">
      <Paragraph>{`${version.content.title}, version ${version.version_number}`}</Paragraph>
      <CookingFields draft={draft} onChange={setDraft}>
        <Quiet>
          Describing a change makes a new version of the recipe, and uses one import from your
          allowance.
        </Quiet>
        <Quiet>Google’s Gemini AI reads this note and the recipe.</Quiet>
        <AllowanceLine allowance={allowance} />
      </CookingFields>
      <Status words={is_sending ? waiting_words : undefined} />
      <Problem words={problem} />
      <Actions>
        <Button label="Save" is_disabled={is_sending} onPress={() => void send(save)} />
      </Actions>
    </Page>
  );
}
