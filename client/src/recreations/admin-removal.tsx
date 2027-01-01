import { useAllowance } from '@/allowance';
import { useServices } from '@/services';
import { ConfirmedAction } from '@/ui';

interface RemovalProps {
  recreation_id: string;
  onRemoved: () => Promise<void> | void;
}

/** Takes a recreation off the site. It shows itself to an admin only, and the server checks again. */
export function AdminRemoval(props: RemovalProps) {
  const { allowance } = useAllowance();
  if (allowance?.tier !== 'admin') return null;
  return <Removal {...props} ask_label="Remove this recipe from the site" />;
}

/**
 * The same in a list that only an admin is shown, so it does not ask again for each row who the
 * member is. A screen reader says which one it removes.
 */
export function ListedRemoval({ spoken_name, ...props }: RemovalProps & { spoken_name: string }) {
  return (
    <Removal
      {...props}
      ask_label="Remove from the site"
      spoken_label={`Remove from the site: ${spoken_name}`}
      spoken_confirm_label={`Remove it from the site: ${spoken_name}`}
    />
  );
}

interface RemovalLabels {
  ask_label: string;
  spoken_label?: string;
  spoken_confirm_label?: string;
}

function Removal({ recreation_id, onRemoved, ...labels }: RemovalProps & RemovalLabels) {
  const { api } = useServices();
  return (
    <ConfirmedAction
      {...labels}
      warning="Its page goes, and the dish is written anew for whoever asks for it next. Households that saved it keep their own copy."
      confirm_label="Remove it from the site"
      keep_label="Keep it"
      onConfirm={async () => {
        await api.removeRecreation(recreation_id);
        await onRemoved();
      }}
    />
  );
}
