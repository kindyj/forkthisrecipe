import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { useServices } from '@/services';

/** Goes back, once, to the public recipe somebody wanted to save before they had signed in. */
export function useReturnToSource(): void {
  const { wanted_source_id } = useServices();
  const router = useRouter();
  useEffect(() => {
    const source_id = wanted_source_id.get();
    if (!source_id) return;
    void wanted_source_id.choose('');
    router.push(`/r/${source_id}`);
  }, [router, wanted_source_id]);
}
