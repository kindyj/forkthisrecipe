import { useState } from 'react';

import { useServices } from '@/services';
import { Button, Form, Paragraph } from '@/ui';

/** Deletes the member's account, after saying what goes with it. */
export function DeleteAccount() {
  const { api, session } = useServices();
  const [is_asking, setIsAsking] = useState(false);

  if (!is_asking) {
    return <Button label="Delete my account" tone="plain" onPress={() => setIsAsking(true)} />;
  }
  return (
    <>
      <Paragraph>
        Your email address and password are deleted, and this cannot be undone. If nobody else is in
        your household, it is deleted too, with everything saved in it. If somebody is, they keep
        it.
      </Paragraph>
      <Form
        submit_label="Delete it for good"
        tone="danger"
        onSubmit={async () => {
          await api.deleteAccount();
          await session.end();
        }}
      />
      <Button label="Keep my account" tone="plain" onPress={() => setIsAsking(false)} />
    </>
  );
}
