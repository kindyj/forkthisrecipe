import type { Cooking } from '@forkthisrecipe/shared';
import { useState } from 'react';

import { useServices } from '@/services';
import { Actions, Button, Problem, Quiet, useSend } from '@/ui';
import { draftOfCooking, readCooking } from './cooking-draft';
import { CookingFields } from './cooking-fields';

interface EditCookingProps {
  cooking: Cooking;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}

export function EditCooking({ cooking, onSaved, onCancel }: EditCookingProps) {
  const { api, device } = useServices();
  const [draft, setDraft] = useState(() => draftOfCooking(cooking));
  const { is_sending, problem, send } = useSend();

  const save = async () => {
    await api.editCooking(cooking.id, readCooking(draft, cooking, device));
    await onSaved();
  };
  return (
    <>
      <CookingFields draft={draft} onChange={setDraft}>
        <Quiet>Changing this here makes no new version. To do that, edit the recipe.</Quiet>
      </CookingFields>
      <Problem words={problem} />
      <Actions>
        <Button label="Save" is_disabled={is_sending} onPress={() => void send(save)} />
        <Button label="Cancel" tone="plain" is_disabled={is_sending} onPress={onCancel} />
      </Actions>
    </>
  );
}
