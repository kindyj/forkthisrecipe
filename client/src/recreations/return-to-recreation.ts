import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { useServices } from '@/services';

/** Goes back, once, to the recreation somebody wanted to save before they had signed in. */
export function useReturnToRecreation(): void {
  const { wanted_recreation_id } = useServices();
  const router = useRouter();
  useEffect(() => {
    const recreation_id = wanted_recreation_id.get();
    if (!recreation_id) return;
    void wanted_recreation_id.choose('');
    router.push(`/recreations/${recreation_id}`);
  }, [router, wanted_recreation_id]);
}
