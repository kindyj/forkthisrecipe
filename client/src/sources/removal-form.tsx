import { emailSchema } from '@forkthisrecipe/shared';
import { useState } from 'react';

import { useServices } from '@/services';
import { Button, Heading, Paragraph, Problem, ShownError, TextField, useSend } from '@/ui';

const REASON_MAX_LENGTH = 2000;

interface RemovalFormProps {
  /** The original's address, which names the page to take away. */
  address: string;
  onHidden: () => void;
  onCancel: () => void;
}

/** Asks for a public page to be taken off the site. */
export function RemovalForm({ address, onHidden, onCancel }: RemovalFormProps) {
  const { api } = useServices();
  const [reason, setReason] = useState('');
  const [email, setEmail] = useState('');
  const { is_sending, problem, send } = useSend();

  async function ask() {
    if (!reason.trim()) throw new ShownError('Write a few words about why.');
    if (reason.trim().length > REASON_MAX_LENGTH) {
      throw new ShownError('The reason is too long. It can have 2,000 characters.');
    }
    const contact_email = email.trim() ? emailSchema.safeParse(email).data : null;
    if (contact_email === undefined) {
      throw new ShownError('Enter a whole email address, or leave it empty.');
    }
    await api.requestRemoval({ address, reason, contact_email });
    onHidden();
  }

  return (
    <>
      <Heading>Ask for this page to be removed</Heading>
      <Paragraph>
        The page is hidden as soon as you send this. Households that saved the recipe keep their own
        copy.
      </Paragraph>
      <TextField
        label="Why should it be removed?"
        multiline
        value={reason}
        onChangeText={setReason}
      />
      <TextField
        label="Your email address"
        hint="Only if you want an answer."
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="email"
        value={email}
        onChangeText={setEmail}
      />
      <Problem words={problem} />
      <Button label="Remove this page" is_disabled={is_sending} onPress={() => void send(ask)} />
      {/* Closing now would hide a refusal, and the request would go through all the same. */}
      <Button label="Keep it" tone="plain" is_disabled={is_sending} onPress={onCancel} />
    </>
  );
}
