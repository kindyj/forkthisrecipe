import { useState } from 'react';

import { Button, Form, Paragraph } from '@/ui';

interface ConfirmedActionProps {
  ask_label: string;
  /** What a screen reader says, where `ask_label` alone does not tell one from the next. */
  spoken_label?: string;
  /** What happens, said before the member confirms. */
  warning: string;
  confirm_label: string;
  keep_label: string;
  /** What it throws is shown. */
  onConfirm: () => Promise<void>;
}

/** A button that says what it will do, and does it only on a second press. */
export function ConfirmedAction(props: ConfirmedActionProps) {
  const { ask_label, spoken_label, warning, confirm_label, keep_label, onConfirm } = props;
  const [is_asking, setIsAsking] = useState(false);

  if (!is_asking) {
    return (
      <Button
        label={ask_label}
        spoken_label={spoken_label}
        tone="plain"
        onPress={() => setIsAsking(true)}
      />
    );
  }
  return (
    <>
      <Paragraph>{warning}</Paragraph>
      <Form
        submit_label={confirm_label}
        tone="danger"
        onSubmit={async () => {
          await onConfirm();
          setIsAsking(false);
        }}
      />
      <Button label={keep_label} tone="plain" onPress={() => setIsAsking(false)} />
    </>
  );
}
