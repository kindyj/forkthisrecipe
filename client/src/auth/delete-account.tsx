import { useServices } from '@/services';
import { ConfirmedAction } from '@/ui';

const DELETION_WARNING =
  'Your email address and password are deleted, and this cannot be undone. If nobody else is in your household, it is deleted too, with everything saved in it. If somebody is, they keep it.';

/** Deletes the member's account, after saying what goes with it. */
export function DeleteAccount() {
  const { api, session } = useServices();

  return (
    <ConfirmedAction
      ask_label="Delete my account"
      warning={DELETION_WARNING}
      confirm_label="Delete it for good"
      keep_label="Keep my account"
      onConfirm={async () => {
        await api.deleteAccount();
        await session.end();
      }}
    />
  );
}
