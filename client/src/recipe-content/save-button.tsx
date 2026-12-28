import type { Recipe } from '@forkthisrecipe/shared';
import { useRouter } from 'expo-router';

import { useSessionStatus } from '@/services';
import { Button, Problem, Quiet, Status, useIsOpen, useMadeId, useSend } from '@/ui';

interface SaveButtonProps {
  /** Names what is saved, so that sending it again keeps its id. */
  saved_key: string;
  save: (id: string) => Promise<Recipe>;
  /** Has the device keep what a visitor wants, to come back to after signing up. */
  rememberWanted: () => Promise<void>;
}

/** Saves the recipe of a public page. */
export function SaveButton({ saved_key, save, rememberWanted }: SaveButtonProps) {
  const is_signed_in = useSessionStatus() === 'signed_in';
  const router = useRouter();
  const makeId = useMadeId();
  const isOpen = useIsOpen();
  const { is_sending, problem, send } = useSend();

  async function submit() {
    if (!is_signed_in) {
      await rememberWanted();
      router.push('/sign-up');
      return;
    }
    const recipe = await save(makeId(saved_key));
    if (isOpen()) router.push(`/recipes/${recipe.id}`);
  }

  return (
    <>
      <Button
        label="Save to my recipe box"
        is_disabled={is_sending}
        onPress={() => void send(submit)}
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
