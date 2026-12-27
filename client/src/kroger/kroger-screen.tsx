import type { KrogerProducts, KrogerStore } from '@forkthisrecipe/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { useChoice, useServices } from '@/services';
import { LoadingPage, LoadProblem, Page, useSend } from '@/ui';
import { ChooseProducts } from './choose-products';
import { StoreChoice } from './store-choice';

const TITLE = 'Add to a Kroger cart';

/** What Kroger has for a version's ingredients, to choose from before anything is added. */
export function KrogerScreen() {
  const { api, kroger_store_id } = useServices();
  const { recipe_id = '', version_id = '' } = useLocalSearchParams<{
    recipe_id: string;
    version_id: string;
  }>();
  const store_id = useChoice(kroger_store_id);
  const [store_name, setStoreName] = useState<string>();
  const [found, setFound] = useState<KrogerProducts>();
  const { problem, send } = useSend();
  const has_begun = useRef(false);
  const way_back = { href: `/recipes/${recipe_id}`, label: 'Back to the recipe' } as const;

  const search = () =>
    send(async () => {
      setFound(undefined);
      // Not the one of the last render, which may have been changed since.
      const searched_id = kroger_store_id.get();
      const store = searched_id === '' ? {} : { store_id: searched_id };
      setFound(await api.findKrogerProducts(recipe_id, version_id, store));
    });
  // Once, and not again every 30 seconds as `useLoaded` would: Kroger limits a day's searches.
  useEffect(() => {
    if (has_begun.current) return;
    has_begun.current = true;
    void search();
  });

  const chooseStore = (store: KrogerStore | undefined) => {
    void (store ? kroger_store_id.choose(store.id) : kroger_store_id.forget());
    setStoreName(store?.name);
    void search();
  };

  const page = { title: TITLE, way_back, wide_width: 'form' } as const;
  const store_choice = { store_id, store_name, onChoose: chooseStore };
  // The store may be why it failed, so a member who keeps one can change it here too.
  if (!found && problem && store_id !== '') {
    return (
      <Page {...page}>
        <LoadProblem words={problem} onRetry={() => void search()} />
        <StoreChoice {...store_choice} search_end="failed" />
      </Page>
    );
  }
  if (!found) return <LoadingPage {...page} problem={problem} onRetry={() => void search()} />;
  return (
    <Page {...page}>
      <StoreChoice
        {...store_choice}
        search_end={found.is_store_refused ? 'store_refused' : 'answered'}
      />
      {!found.is_store_refused && <ChooseProducts recipe_id={recipe_id} found={found} />}
    </Page>
  );
}
