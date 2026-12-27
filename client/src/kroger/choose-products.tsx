import type { KrogerProducts } from '@forkthisrecipe/shared';
import { useState } from 'react';
import { Linking } from 'react-native';

import { useChoice, useServices } from '@/services';
import {
  Actions,
  Button,
  ChoiceRow,
  Paragraph,
  Problem,
  Prose,
  Quiet,
  Status,
  useSend,
} from '@/ui';
import { estimateUsd, firstToGet, MODALITY_WORDS } from './at-store';
import { ProductChoice } from './product-choice';
import { usdWords } from './usd-words';

/** The products found for each ingredient, and the button that leaves for Kroger with those chosen. */
export function ChooseProducts({ recipe_id, found }: { recipe_id: string; found: KrogerProducts }) {
  const { api, browser, kroger_modality } = useServices();
  const modality = useChoice(kroger_modality);
  const { ingredients, not_searched } = found;
  /** What the member pressed, by the place of the ingredient. The others follow the modality. */
  const [pressed_upcs, setPressedUpcs] = useState<Record<number, string | null>>({});
  const { is_sending, problem, send } = useSend();

  const chosen = ingredients.map(({ products }, index) => {
    const pressed_upc = pressed_upcs[index];
    if (pressed_upc === undefined) return firstToGet(products, modality);
    return products.find(({ upc }) => upc === pressed_upc);
  });
  const chosen_products = chosen.filter((product) => product !== undefined);
  const items = chosen_products.map(({ upc }) => ({ upc, quantity: 1 }));
  const estimate_usd = estimateUsd(chosen_products);
  const unfound = ingredients.filter(({ products }) => products.length === 0);
  const too_short = unfound.filter(({ is_name_too_short }) => is_name_too_short);
  const not_found = unfound.filter(({ is_name_too_short }) => !is_name_too_short);
  const has_products = unfound.length < ingredients.length;

  const leave = async () => {
    const returns_to = browser ? 'website' : 'app';
    const { address } = await api.startKrogerTrip({ recipe_id, items, modality, returns_to });
    if (browser) browser.leaveFor(address);
    else await Linking.openURL(address);
  };

  return (
    <>
      {has_products && (
        <>
          <ChoiceRow
            label="Pickup or delivery"
            choices={[
              { value: 'PICKUP', label: 'Pickup' },
              { value: 'DELIVERY', label: 'Delivery' },
            ]}
            value={modality}
            onChoose={(chosen_modality) => void kroger_modality.choose(chosen_modality)}
          />
          <Prose>
            <Paragraph>
              These are products Kroger lists for each ingredient. Check them against the recipe:
              one of each is added, whatever amount the recipe needs.
            </Paragraph>
            <Quiet>
              They go into your own cart at Kroger, after you sign in and agree there. Fork This
              Recipe is not part of Kroger.
            </Quiet>
          </Prose>
        </>
      )}
      {ingredients.map(
        (ingredient, index) =>
          ingredient.products.length > 0 && (
            <ProductChoice
              key={index}
              ingredient={ingredient}
              modality={modality}
              chosen_upc={chosen[index]?.upc ?? null}
              onChoose={(upc) => setPressedUpcs((upcs) => ({ ...upcs, [index]: upc }))}
            />
          ),
      )}
      {not_found.length > 0 && (
        <Paragraph>{`Not found at Kroger: ${namesOf(not_found)}.`}</Paragraph>
      )}
      {too_short.length > 0 && (
        <Paragraph>
          {`Not looked for, because Kroger needs at least 3 characters: ${namesOf(too_short)}.`}
        </Paragraph>
      )}
      {not_searched.length > 0 && (
        <Paragraph>
          {`Only the first ${ingredients.length} ingredients are looked for. Not looked for: ${not_searched.join(', ')}.`}
        </Paragraph>
      )}
      {estimate_usd !== undefined && (
        <Paragraph>
          {`Estimate for the ${items.length} chosen: ${usdWords(estimate_usd)}. Kroger sets the final price.`}
        </Paragraph>
      )}
      {items.length > 0 && (
        <Quiet>
          {`The ${items.length === 1 ? 'item is' : 'items are'} added for ${MODALITY_WORDS[modality]}.`}
        </Quiet>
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

const namesOf = (ingredients: { name: string }[]) => ingredients.map(({ name }) => name).join(', ');
