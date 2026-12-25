import { krogerReturnSchema, type KrogerReturn } from '@forkthisrecipe/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { useServices } from '@/services';
import { Status } from '@/ui';

const LOOK_FIRST = 'Look in your Kroger cart before you try again.';

/** Says how a trip to Kroger ended, on the page it ended at. */
export function KrogerOutcomeWords() {
  const { browser } = useServices();
  const router = useRouter();
  const { kroger_outcome, kroger_items } = useLocalSearchParams<{
    kroger_outcome?: string;
    kroger_items?: string;
  }>();
  const [words, setWords] = useState<string>();

  useEffect(() => {
    if (kroger_outcome === undefined) return;
    const came_to = krogerReturnSchema.safeParse({ kroger_outcome, kroger_items }).data;
    setWords(came_to && outcomeWords(came_to));
    // Taken out of the address, so that opening it again does not say the same once more.
    browser?.takeQuery();
    router.setParams({ kroger_outcome: undefined, kroger_items: undefined });
  }, [browser, kroger_items, kroger_outcome, router]);

  return words === undefined ? null : <Status words={words} />;
}

function outcomeWords({ kroger_outcome, kroger_items }: KrogerReturn): string {
  switch (kroger_outcome) {
    case 'added':
      return kroger_items === 1
        ? '1 item was added to your Kroger cart.'
        : `${kroger_items ?? 'The'} items were added to your Kroger cart.`;
    case 'declined':
      return 'You did not agree at Kroger, so nothing was added to your cart.';
    case 'sign_in_failed':
      return 'Signing in at Kroger did not work, so nothing was added to your cart. Try again.';
    case 'not_added':
      return 'Kroger refused the items, so nothing was added to your cart. Try again later.';
    case 'expired':
      return `That link from Kroger has expired or was used already. ${LOOK_FIRST}`;
    case 'unsure':
      return `Kroger did not say whether it added the items. ${LOOK_FIRST}`;
  }
}
