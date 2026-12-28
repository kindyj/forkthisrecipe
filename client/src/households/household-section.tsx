import { Fragment, useState } from 'react';

import { useServices } from '@/services';
import { ConfirmedAction, Form, Heading, LoadProblem, Paragraph, useLoaded } from '@/ui';

const LEAVE_WARNING =
  'You will no longer see or change anything saved here. Its recipes, versions and cookings stay with the others, including those you added. You get a new household of your own, with an empty recipe box. Invitations you sent from here stop working. To come back, somebody here has to invite you again.';

const removalWarning = (email: string) =>
  `${email} will no longer see or change anything saved here. What they added stays. They get a new household of their own, with an empty recipe box. Invitations they sent from here stop working. To come back, they have to be invited again.`;

/** Who shares the household, and the ways to invite another, remove one and leave. */
export function HouseholdSection() {
  const { api } = useServices();
  const { loaded: household, problem, reload, show } = useLoaded(api.getHousehold);
  const [invited_email, setInvitedEmail] = useState<string>();
  // The server's rules: only the longest-standing member, listed first, removes others, and the
  // only member of a household cannot leave it.
  const can_remove = household?.members[0]?.id === household?.signed_in_member_id;
  const is_shared = (household?.members.length ?? 0) > 1;

  return (
    <>
      <Heading>Household</Heading>
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {household?.members.map(({ id, email }) => (
        <Fragment key={id}>
          <Paragraph>{id === household.signed_in_member_id ? `${email} (you)` : email}</Paragraph>
          {can_remove && id !== household.signed_in_member_id && (
            <ConfirmedAction
              ask_label="Remove"
              spoken_label={`Remove ${email}`}
              warning={removalWarning(email)}
              confirm_label="Remove them"
              spoken_confirm_label={`Remove them, ${email}`}
              keep_label="Keep them"
              onConfirm={async (close) => {
                await api.removeMember(id);
                await reload();
                close();
              }}
            />
          )}
        </Fragment>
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
      {is_shared && (
        <ConfirmedAction
          // A question asked about one household is not asked of the next.
          key={household?.id}
          ask_label="Leave this household"
          warning={LEAVE_WARNING}
          confirm_label="Yes, leave"
          keep_label="Stay"
          onConfirm={async () => {
            const new_household = await api.leaveHousehold();
            // The invitations a member sent end when they leave.
            setInvitedEmail(undefined);
            show(new_household);
          }}
        />
      )}
    </>
  );
}
