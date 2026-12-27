import type { KrogerModality, KrogerProduct, KrogerProducts } from '@forkthisrecipe/shared';
import { StyleSheet, View } from 'react-native';

import { Card, Quiet, Subheading } from '@/ui';
import { atStoreWords, firstToGet, MODALITY_WORDS } from './at-store';
import { Choice } from './choice';

interface ProductChoiceProps {
  ingredient: KrogerProducts['ingredients'][number];
  modality: KrogerModality;
  /** The product chosen, or null when the ingredient is left out. */
  chosen_upc: string | null;
  onChoose: (upc: string | null) => void;
}

/** The products found for one ingredient, of which one or none is chosen. */
export function ProductChoice({ ingredient, modality, chosen_upc, onChoose }: ProductChoiceProps) {
  const { quantity_text, name, products } = ingredient;
  const has_pictures = products.some(({ picture_url }) => picture_url !== null);
  return (
    <Card>
      <Subheading>{[quantity_text, name].filter(Boolean).join(' ')}</Subheading>
      {!firstToGet(products, modality) && (
        <Quiet>
          {`None of these is available for ${MODALITY_WORDS[modality]} now, so none was chosen.`}
        </Quiet>
      )}
      <View role="radiogroup" aria-label={name} style={styles.choices}>
        {products.map((product, index) => (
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
