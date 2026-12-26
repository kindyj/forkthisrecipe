import type { KrogerProducts } from '@forkthisrecipe/shared';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';

import { useServices } from '@/services';
import {
  Actions,
  Button,
  LoadingPage,
  Page,
  Paragraph,
  Problem,
  Prose,
  Quiet,
  Status,
  useSend,
} from '@/ui';
import { ProductChoice } from './product-choice';

const TITLE = 'Add to a Kroger cart';

/** What Kroger has for a version's ingredients, to choose from before anything is added. */
export function KrogerScreen() {
  const { api } = useServices();
  const { recipe_id = '', version_id = '' } = useLocalSearchParams<{
    recipe_id: string;
    version_id: string;
  }>();
  const [found, setFound] = useState<KrogerProducts>();
  const { problem, send } = useSend();
  const has_begun = useRef(false);
  const way_back = { href: `/recipes/${recipe_id}`, label: 'Back to the recipe' } as const;

  const search = () =>
    send(async () => setFound(await api.findKrogerProducts(recipe_id, version_id)));
  // Once, and not again every 30 seconds as `useLoaded` would: Kroger limits a day's searches.
  useEffect(() => {
    if (has_begun.current) return;
    has_begun.current = true;
    void search();
  });

  if (!found) {
    const waiting = { title: TITLE, way_back, wide_width: 'form', problem } as const;
    return <LoadingPage {...waiting} onRetry={() => void search()} />;
  }
  return (
    <Page title={TITLE} way_back={way_back} wide_width="form">
      <ChooseProducts recipe_id={recipe_id} found={found} />
    </Page>
  );
}

function ChooseProducts({ recipe_id, found }: { recipe_id: string; found: KrogerProducts }) {
  const { api, browser } = useServices();
  const { ingredients, not_searched } = found;
  const [chosen_upcs, setChosenUpcs] = useState(() =>
    ingredients.map(({ products }) => products[0]?.upc ?? null),
  );
  const { is_sending, problem, send } = useSend();
  const items = chosen_upcs.flatMap((upc) => (upc === null ? [] : [{ upc, quantity: 1 }]));
  const not_found = ingredients.filter(({ products }) => products.length === 0);
  const has_products = not_found.length < ingredients.length;

  const leave = async () => {
    const returns_to = browser ? 'website' : 'app';
    const { address } = await api.startKrogerTrip({ recipe_id, items, returns_to });
    if (browser) browser.leaveFor(address);
    else await Linking.openURL(address);
  };

  return (
    <>
      {has_products && (
        <Prose>
          <Paragraph>
            These are products Kroger lists for each ingredient. Check them against the recipe: one
            of each is added, whatever amount the recipe needs.
          </Paragraph>
          <Quiet>
            They go into your own cart at Kroger, after you sign in and agree there. Fork This
            Recipe is not part of Kroger.
          </Quiet>
        </Prose>
      )}
      {ingredients.map(
        (ingredient, index) =>
          ingredient.products.length > 0 && (
            <ProductChoice
              key={index}
              ingredient={ingredient}
              chosen_upc={chosen_upcs[index] ?? null}
              onChoose={(upc) =>
                setChosenUpcs((upcs) => upcs.map((last, place) => (place === index ? upc : last)))
              }
            />
          ),
      )}
      {not_found.length > 0 && (
        <Paragraph>{`Not found at Kroger: ${not_found.map(({ name }) => name).join(', ')}.`}</Paragraph>
      )}
      {not_searched.length > 0 && (
        <Paragraph>
          {`Only the first ${ingredients.length} ingredients are looked for. Not looked for: ${not_searched.join(', ')}.`}
        </Paragraph>
      )}
      <Status words={is_sending ? 'Opening Kroger…' : undefined} />
      <Problem words={problem} />
      {items.length > 0 && (
        <Actions>
          <Button
            label={`Add ${items.length} ${items.length === 1 ? 'item' : 'items'} to my Kroger cart`}
            is_disabled={is_sending}
            onPress={() => void send(leave)}
          />
        </Actions>
      )}
      {items.length === 0 && has_products && <Quiet>Choose at least one product to go on.</Quiet>}
    </>
  );
}
