import type { KrogerModality, KrogerProduct, KrogerProducts } from '@forkthisrecipe/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Quiet, Subheading } from '@/ui';
import { atStoreWords, canGet, firstToGet, inOrderToShow, MODALITY_WORDS } from './at-store';
import { Choice } from './choice';

/** How many are shown until the member asks for the rest, whose pictures are not loaded before. */
const SHOWN_AT_FIRST = 3;

interface ProductChoiceProps {
  ingredient: KrogerProducts['ingredients'][number];
  modality: KrogerModality;
  /** The product chosen, or null when the ingredient is left out. */
  chosen_upc: string | null;
  onChoose: (upc: string | null) => void;
}

/** The products found for one ingredient, of which one or none is chosen. */
export function ProductChoice({ ingredient, modality, chosen_upc, onChoose }: ProductChoiceProps) {
  const { quantity_text, name, products, shorter_term } = ingredient;
  const chosen = products.find(({ upc }) => upc === chosen_upc);
  const way = MODALITY_WORDS[modality];
  const [is_all_shown, setIsAllShown] = useState(false);
  const in_order = inOrderToShow(products, modality);
  const few = in_order.filter(
    // One that is chosen stays in sight, wherever it is.
    (product, index) => index < SHOWN_AT_FIRST || product === chosen,
  );
  const shown = is_all_shown ? in_order : few;
  const more_words = is_all_shown ? 'fewer' : `${products.length - few.length} more`;
  const has_pictures = shown.some(({ picture_url }) => picture_url !== null);
  return (
    <Card>
      <Subheading>{[quantity_text, name].filter(Boolean).join(' ')}</Subheading>
      {shorter_term !== null && (
        <Quiet>{`Nothing was found for the whole name, so these are results for “${shorter_term}”.`}</Quiet>
      )}
      {!chosen && !firstToGet(products, modality) && (
        <Quiet>{`None of the products found is available for ${way} now, so none was chosen.`}</Quiet>
      )}
      {chosen && canGet(chosen, modality) === false && (
        <Quiet>{`The product you chose is not available for ${way} now.`}</Quiet>
      )}
      <View role="radiogroup" aria-label={name} style={styles.choices}>
        {shown.map((product, index) => (
          <Choice
            key={index}
            spoken_label={`${name}: ${productLines(product, modality).join(', ')}`}
            words={product.description}
            // Each in Kroger's own words, which its terms say may not be changed or shortened.
            more_words={productLines(product, modality).slice(1)}
            picture_url={has_pictures ? product.picture_url : undefined}
            is_chosen={product.upc === chosen_upc}
            onPress={() => onChoose(product.upc)}
          />
        ))}
        <Choice
          spoken_label={`${name}: leave it out`}
          words="Leave it out"
          is_chosen={chosen_upc === null}
          onPress={() => onChoose(null)}
        />
      </View>
      {few.length < products.length && (
        <Button
          label={`Show ${more_words}`}
          spoken_label={`${name}: show ${more_words}`}
          tone="plain"
          onPress={() => setIsAllShown(!is_all_shown)}
        />
      )}
    </Card>
  );
}

const productLines = (
  { description, brand, size_text, at_store }: KrogerProduct,
  modality: KrogerModality,
) => [
  ...[description, brand, size_text].filter((part) => part !== null),
  ...(at_store ? atStoreWords(at_store, modality) : []),
];

const styles = StyleSheet.create({ choices: { gap: 8 } });
