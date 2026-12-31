import type { FinishKrogerTripRequest, KrogerTripEnd } from '@forkthisrecipe/shared';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { RefusedError } from '@/api';
import { SignInLink } from '@/navigation';
import { useServices, useSessionStatus } from '@/services';
import { LoadProblem, Page, Paragraph, Problem, problemWords, TextLink } from '@/ui';
import { KrogerOutcome, outcomeOf } from './kroger-outcome';

interface Failure {
  words: string;
  /** Sends the same trip again. There is none once the server has refused it. */
  onRetry?: () => void;
}

const NO_ITEMS = { items_count: null, modality: null, recipe_id: null } as const;
/** What the server too answers for a trip it does not know. */
const NOBODYS_TRIP: KrogerTripEnd = { outcome: 'expired', ...NO_ITEMS };
/** For a trip that was sent once without an answer, and can no longer be asked about. */
const UNANSWERED_TRIP: KrogerTripEnd = { outcome: 'unsure', ...NO_ITEMS };

/** What there is to say. With neither, the answer is still awaited. */
interface Ending {
  /** How the trip ended, or `over` once that has been said. */
  end?: KrogerTripEnd | 'over';
  /** Why it has not ended: `not_signed_in` when nothing was sent for want of a member. */
  failure?: Failure | 'not_signed_in';
}

/** The page Kroger's answer is brought to. It finishes the trip at once, and says how it ended. */
export function KrogerReturnScreen() {
  const ending = useKrogerReturn();
  // One page throughout: a screen reader says a title that changes, and not one that comes with its
  // words already in it.
  return (
    <Page title={titleOf(ending)} is_title_live>
      <EndingWords {...ending} />
    </Page>
  );
}

function titleOf({ end, failure }: Ending): string {
  if (end) return outcomeOf(end).title;
  if (failure === 'not_signed_in') return 'Nothing was added';
  return failure ? 'Back from Kroger' : 'Adding to your Kroger cart';
}

function EndingWords({ end, failure }: Ending) {
  if (end) return <KrogerOutcome end={end} />;
  if (failure === 'not_signed_in') return <NotSignedInWords />;
  if (!failure) return <Paragraph>One moment…</Paragraph>;
  const { words, onRetry } = failure;
  return (
    <>
      {onRetry ? <LoadProblem words={words} onRetry={onRetry} /> : <Problem words={words} />}
      <TextLink href="/">Recipe box</TextLink>
    </>
  );
}

/** The page stays open behind the sign-in, so a member may come back to it signed in. */
function NotSignedInWords() {
  const is_signed_in = useSessionStatus() === 'signed_in';
  if (is_signed_in) {
    return (
      <>
        <Paragraph>
          You were not signed in here when you came back from Kroger, so nothing was added to your
          Kroger cart. Start again from the recipe.
        </Paragraph>
        <TextLink href="/">Recipe box</TextLink>
      </>
    );
  }
  return (
    <>
      <Paragraph>
        You are not signed in here, so nothing was added to your Kroger cart. Sign in, then start
        again from the recipe.
      </Paragraph>
      <SignInLink>Sign in</SignInLink>
    </>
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
    async (brought: FinishKrogerTripRequest, is_sent_again = false) => {
      setEnding({});
      try {
        setEnding({ end: await api.finishKrogerTrip(brought) });
      } catch (error) {
        if (error instanceof RefusedError && error.status === 401) {
          // The answer that was lost may have been that the items were added.
          setEnding(is_sent_again ? { end: UNANSWERED_TRIP } : { failure: 'not_signed_in' });
          return;
        }
        const is_refused = error instanceof RefusedError && error.status < 500;
        setEnding({
          failure: {
            words: problemWords(error),
            ...(!is_refused && { onRetry: () => void finish(brought, true) }),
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
    if (session.getStatus() !== 'signed_in') setEnding({ failure: 'not_signed_in' });
    else if (!state) setEnding({ end: NOBODYS_TRIP });
    else void finish({ state, ...(code && { code }), ...(error && { error }) });
  }, [browser, finish, held, router, session]);

  // The page may stay open behind another. An ending that comes meanwhile is still to be said.
  useEffect(() => {
    if (!is_focused) return;
    return () => setEnding((said) => (said.end ? { end: 'over' } : said));
  }, [is_focused]);

  return ending;
}
