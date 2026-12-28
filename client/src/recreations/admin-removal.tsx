import { useAllowance } from '@/allowance';
import { useServices } from '@/services';
import { ConfirmedAction } from '@/ui';

interface AdminRemovalProps {
  recreation_id: string;
  onRemoved: () => void;
}

/** Takes a recreation off the site. It shows itself to an admin only, and the server checks again. */
export function AdminRemoval({ recreation_id, onRemoved }: AdminRemovalProps) {
  const { api } = useServices();
  const { allowance } = useAllowance();
  if (allowance?.tier !== 'admin') return null;
  return (
    <ConfirmedAction
      ask_label="Remove this recipe from the site"
      warning="This page goes, and the dish is written anew for whoever asks for it next. Households that saved it keep their own copy."
      confirm_label="Remove it from the site"
      keep_label="Keep it"
      onConfirm={async () => {
        await api.removeRecreation(recreation_id);
        onRemoved();
      }}
    />
  );
}
