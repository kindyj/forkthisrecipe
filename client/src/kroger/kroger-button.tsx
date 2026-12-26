import { useEffect, useState } from 'react';

import { useServices } from '@/services';
import { LinkButton } from '@/ui';

interface KrogerButtonProps {
  recipe_id: string;
  version_id: string;
}

/** Leads to choosing products for a version's ingredients, while the server has Kroger set up. */
export function KrogerButton({ recipe_id, version_id }: KrogerButtonProps) {
  const { api } = useServices();
  const [is_set_up, setIsSetUp] = useState(false);

  useEffect(() => {
    // Without an answer there is no button, and the recipe is there all the same.
    api.getKrogerSetup().then(
      (setup) => setIsSetUp(setup.is_set_up),
      () => undefined,
    );
  }, [api]);

  if (!is_set_up) return null;
  return (
    <LinkButton
      href={`/recipes/${recipe_id}/versions/${version_id}/kroger`}
      label="Add ingredients to a Kroger cart"
      tone="plain"
    />
  );
}
