import type { KrogerProducts, KrogerStore } from '@forkthisrecipe/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { useChoice, useServices } from '@/services';
import { LoadingPage, Page, useSend } from '@/ui';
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
    void kroger_store_id.choose(store?.id ?? '');
    setStoreName(store?.name);
    void search();
  };

  if (!found) {
    const waiting = { title: TITLE, way_back, wide_width: 'form', problem } as const;
    return <LoadingPage {...waiting} onRetry={() => void search()} />;
  }
  return (
    <Page title={TITLE} way_back={way_back} wide_width="form">
      <StoreChoice
        store_id={store_id}
        store_name={store_name}
        is_refused={found.is_store_refused}
        onChoose={chooseStore}
      />
      {!found.is_store_refused && <ChooseProducts recipe_id={recipe_id} found={found} />}
    </Page>
  );
}
