import type { ReactNode } from 'react';

import { AllowanceLine, useAllowance } from '@/allowance';
import { Actions, Button, Problem, Quiet, Status, type useSend } from '@/ui';

interface ImportFormProps {
  choice: ReactNode;
  /** Takes what the button does, where a key in it does the same. */
  field: ReactNode | ((submit: () => void) => ReactNode);
  /** What else to know before sending. */
  about?: string;
  /** What has to end before the recipe can be read, while it lasts. */
  not_ready_words?: string;
  waiting_words: string;
  /** What uses an import, where it is not reading. */
  use_words?: string;
  submit_label?: string;
  /** Held by the screen, which knows when what was submitted has changed since. */
  sending: ReturnType<typeof useSend>;
  onSubmit: () => Promise<void>;
}

/** One of the ways that have the AI read or write the recipe, which counts as an import. */
export function ImportForm({
  choice,
  field,
  about,
  not_ready_words,
  waiting_words,
  use_words = 'Reading a recipe uses one import.',
  submit_label = 'Read the recipe',
  sending,
  onSubmit,
}: ImportFormProps) {
  const { allowance, reload } = useAllowance();
  const { is_sending, problem, send } = sending;

  const submit = () =>
    void send(async () => {
      try {
        await onSubmit();
      } catch (error) {
        // One that found no recipe may have counted all the same.
        void reload();
        throw error;
      }
    });
  return (
    <>
      {/* Looking at another way would hide what became of this one. */}
      {!is_sending && choice}
      {typeof field === 'function' ? field(submit) : field}
      <Quiet>{use_words}</Quiet>
      <AllowanceLine allowance={allowance} />
      {about && <Quiet>{about}</Quiet>}
      <Quiet>Google’s Gemini AI reads what you submit here.</Quiet>
      <Status words={is_sending ? waiting_words : not_ready_words} />
      <Problem words={problem} />
      <Actions>
        <Button
          label={submit_label}
          is_disabled={is_sending || not_ready_words !== undefined}
          onPress={submit}
        />
      </Actions>
    </>
  );
}
