import type { FinishKrogerTripRequest } from '@forkthisrecipe/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { RefusedError } from '@/api';
import { useServices, useSessionStatus } from '@/services';
import { LoadProblem, Page, Paragraph, Problem, problemWords, TextLink } from '@/ui';
import { EXPIRED_WORDS } from './kroger-outcome';

interface Failure {
  words: string;
  /** Sends the same trip again. There is none once the server has refused it. */
  onRetry?: () => void;
}

/** The page Kroger's answer is brought to. It finishes the trip at once, or says why it cannot. */
export function KrogerReturnScreen() {
  const failure = useKrogerReturn();
  const is_signed_in = useSessionStatus() === 'signed_in';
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

function useKrogerReturn(): Failure | undefined {
  const { api, browser, kroger_trip_end, session } = useServices();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [failure, setFailure] = useState<Failure>();
  const has_begun = useRef(false);

  const finish = useCallback(
    async (brought: FinishKrogerTripRequest) => {
      setFailure(undefined);
      try {
        const end = await api.finishKrogerTrip(brought);
        kroger_trip_end.keep(end);
        router.replace(end.recipe_id === null ? '/' : `/recipes/${end.recipe_id}`);
      } catch (error) {
        const is_refused = error instanceof RefusedError && error.status < 500;
        setFailure({
          words: problemWords(error),
          ...(!is_refused && { onRetry: () => void finish(brought) }),
        });
      }
    },
    [api, kroger_trip_end, router],
  );

  useEffect(() => {
    const names = Object.keys(params).filter((name) => params[name] !== undefined);
    // The iPhone app may bring a second answer to the page while it still shows the first.
    if (names.length === 0 && has_begun.current) return;
    has_begun.current = true;
    const read = (name: string) => {
      const held = params[name];
      return typeof held === 'string' ? held : undefined;
    };
    const [state, code, error] = [read('state'), read('code'), read('error')];
    // Before anything else, so that neither the address nor the history keeps the code.
    browser?.takeQuery();
    if (names.length > 0) {
      router.setParams(Object.fromEntries(names.map((name) => [name, undefined])));
    }
    if (session.getStatus() !== 'signed_in') return;
    if (!state) setFailure({ words: EXPIRED_WORDS });
    else void finish({ state, ...(code && { code }), ...(error && { error }) });
  }, [browser, finish, params, router, session]);

  return failure;
}
