import { useState } from 'react';

import { useServices } from '@/services';
import { Form, Heading, LoadProblem, Paragraph, useLoaded } from '@/ui';

/** Who shares the household, and the way to invite another. */
export function HouseholdSection() {
  const { api } = useServices();
  const { loaded: household, problem, reload } = useLoaded(api.getHousehold);
  const [invited_email, setInvitedEmail] = useState<string>();

  return (
    <>
      <Heading>Household</Heading>
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {household?.members.map(({ id, email }) => (
        <Paragraph key={id}>
          {id === household.signed_in_member_id ? `${email} (you)` : email}
        </Paragraph>
      ))}
      <Paragraph>
        Invite somebody you cook with. They will see and add to everything saved here.
      </Paragraph>
      <Form
        key={invited_email}
        fields={[{ name: 'email', label: 'Email address', kind: 'email' }]}
        submit_label="Send the invitation"
        onSubmit={async ({ email }) => {
          await api.inviteMember(email);
          setInvitedEmail(email);
        }}
      />
      {invited_email && (
        <Paragraph>{`Sent to ${invited_email}. The link in it works once, for 7 days.`}</Paragraph>
      )}
    </>
  );
}
