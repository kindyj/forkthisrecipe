import type { FinishKrogerTripRequest, KrogerTripEnd } from '@forkthisrecipe/shared';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { RefusedError } from '@/api';
import { useServices, useSessionStatus } from '@/services';
import { LoadProblem, Page, Paragraph, Problem, problemWords, TextLink } from '@/ui';
import { KrogerOutcome } from './kroger-outcome';

interface Failure {
  words: string;
  /** Sends the same trip again. There is none once the server has refused it. */
  onRetry?: () => void;
}

/** What the server too answers for a trip it does not know. */
const NOBODYS_TRIP: KrogerTripEnd = {
  ...{ outcome: 'expired', items_count: null, modality: null, recipe_id: null },
};

/** What there is to say: how a trip ended, `over` once that has been said, or why it has not ended. */
interface Ending {
  end?: KrogerTripEnd | 'over';
  failure?: Failure;
}

/** The page Kroger's answer is brought to. It finishes the trip at once, and says how it ended. */
export function KrogerReturnScreen() {
  const { end, failure } = useKrogerReturn();
  const is_signed_in = useSessionStatus() === 'signed_in';
  if (end) return <KrogerOutcome end={end} />;
  if (!is_signed_in) {
    return (
      <Page title="Nothing was added">
        <Paragraph>
          You are not signed in here, so nothing was added to your Kroger cart. Sign in, then start
          again from the recipe.
        </Paragraph>
        <TextLink href="/sign-in">Sign in</TextLink>
      </Page>
    );
  }
  if (!failure) {
    return (
      <Page title="Adding to your Kroger cart">
        <Paragraph>One moment…</Paragraph>
      </Page>
    );
  }
  const { words, onRetry } = failure;
  return (
    <Page title="Back from Kroger">
      {onRetry ? <LoadProblem words={words} onRetry={onRetry} /> : <Problem words={words} />}
      <TextLink href="/">Recipe box</TextLink>
    </Page>
  );
}

function useKrogerReturn(): Ending {
  const { api, browser, session } = useServices();
  const router = useRouter();
  // As a text, since the router makes a new object on every render: the same answer is sent once.
  const held = JSON.stringify(useLocalSearchParams());
  const is_focused = useIsFocused();
  const [ending, setEnding] = useState<Ending>({});
  const has_begun = useRef(false);

  const finish = useCallback(
    async (brought: FinishKrogerTripRequest) => {
      setEnding({});
      try {
        setEnding({ end: await api.finishKrogerTrip(brought) });
      } catch (error) {
        const is_refused = error instanceof RefusedError && error.status < 500;
        setEnding({
          failure: {
            words: problemWords(error),
            ...(!is_refused && { onRetry: () => void finish(brought) }),
          },
        });
      }
    },
    [api],
  );

  useEffect(() => {
    const params: Record<string, unknown> = JSON.parse(held);
    const names = Object.keys(params);
    // The iPhone app may bring a second answer to the page while it still shows the first.
    if (names.length === 0 && has_begun.current) return;
    has_begun.current = true;
    const read = (name: string) => {
      const value = params[name];
      return typeof value === 'string' ? value : undefined;
    };
    const [state, code, error] = [read('state'), read('code'), read('error')];
    // Before anything else, so that neither the address nor the history keeps the code.
    browser?.takeQuery();
    if (names.length > 0) {
      router.setParams(Object.fromEntries(names.map((name) => [name, undefined])));
    }
    // Opened again, as by a reload: what was said is not said twice.
    if (names.length === 0) return setEnding({ end: 'over' });
    if (session.getStatus() !== 'signed_in') return;
    if (!state) setEnding({ end: NOBODYS_TRIP });
    else void finish({ state, ...(code && { code }), ...(error && { error }) });
  }, [browser, finish, held, router, session]);

  // The page may stay open behind another. An ending that comes meanwhile is still to be said.
  useEffect(() => {
    if (!is_focused) return;
    return () => setEnding((said) => (said.end ? { end: 'over' } : said));
  }, [is_focused]);

  return ending;
}
