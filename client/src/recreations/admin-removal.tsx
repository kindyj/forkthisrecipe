import { useState } from 'react';

import { useAllowance } from '@/allowance';
import { useServices } from '@/services';
import { Button, Form, Paragraph } from '@/ui';

interface AdminRemovalProps {
  recreation_id: string;
  onRemoved: () => void;
}

/** Takes a recreation off the site. It shows itself to an admin only, and the server checks again. */
export function AdminRemoval({ recreation_id, onRemoved }: AdminRemovalProps) {
  const { api } = useServices();
  const { allowance } = useAllowance();
  const [is_asking, setIsAsking] = useState(false);

  if (allowance?.tier !== 'admin') return null;
  if (!is_asking) {
    return (
      <Button
        label="Remove this recipe from the site"
        tone="plain"
        onPress={() => setIsAsking(true)}
      />
    );
  }
  return (
    <>
      <Paragraph>
        This page goes, and the dish is written anew for whoever asks for it next. Households that
        saved it keep their own copy.
      </Paragraph>
      <Form
        submit_label="Remove it from the site"
        tone="danger"
        onSubmit={async () => {
          await api.removeRecreation(recreation_id);
          onRemoved();
        }}
      />
      <Button label="Keep it" tone="plain" onPress={() => setIsAsking(false)} />
    </>
  );
}
