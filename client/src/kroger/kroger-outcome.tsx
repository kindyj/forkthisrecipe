import type { KrogerTripEnd } from '@forkthisrecipe/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useServices } from '@/services';
import { Status } from '@/ui';

const LOOK_FIRST = 'Look in your Kroger cart before you try again.';
export const EXPIRED_WORDS = `That link from Kroger has expired or was used already. ${LOOK_FIRST}`;

/** Says how a trip to Kroger ended, on the page the member is brought to, until they leave it. */
export function KrogerOutcomeWords() {
  const { kroger_trip_end } = useServices();
  const [words, setWords] = useState<string>();

  // Only the page in front takes it: others stay open behind it in the iPhone app.
  useFocusEffect(
    useCallback(() => {
      const end = kroger_trip_end.take();
      if (!end) return;
      setWords(outcomeWords(end));
      return () => setWords(undefined);
    }, [kroger_trip_end]),
  );

  return words === undefined ? null : <Status words={words} />;
}

function outcomeWords({ outcome, items_count }: KrogerTripEnd): string {
  switch (outcome) {
    case 'added':
      return items_count === 1
        ? '1 item was added to your Kroger cart.'
        : `${items_count ?? 'The'} items were added to your Kroger cart.`;
    case 'declined':
      return 'You did not agree at Kroger, so nothing was added to your cart.';
    case 'sign_in_failed':
      return 'Signing in at Kroger did not work, so nothing was added to your cart. Try again.';
    case 'not_added':
      return 'Kroger refused the items, so nothing was added to your cart. Try again later.';
    case 'expired':
      return EXPIRED_WORDS;
    case 'unsure':
      return `Kroger did not say whether it added the items. ${LOOK_FIRST}`;
  }
}
