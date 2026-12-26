import type { KrogerProduct, KrogerProducts } from '@forkthisrecipe/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { Card, Subheading } from '@/ui';

interface ProductChoiceProps {
  ingredient: KrogerProducts['ingredients'][number];
  /** The product chosen, or null when the ingredient is left out. */
  chosen_upc: string | null;
  onChoose: (upc: string | null) => void;
}

/** The products found for one ingredient, of which one or none is chosen. */
export function ProductChoice({ ingredient, chosen_upc, onChoose }: ProductChoiceProps) {
  const { quantity_text, name, products } = ingredient;
  return (
    <Card>
      <Subheading>{[quantity_text, name].filter(Boolean).join(' ')}</Subheading>
      <View role="radiogroup" aria-label={name} style={styles.choices}>
        {products.map((product, index) => (
          <Choice
            key={index}
            spoken_label={`${name}: ${productParts(product).join(', ')}`}
            words={product.description}
            // Each in Kroger's own words, which its terms say may not be changed or shortened.
            more_words={productParts(product).slice(1)}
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

const productParts = ({ description, brand, size_text }: KrogerProduct) =>
  [description, brand, size_text].filter((part) => part !== null);

interface ChoiceProps {
  spoken_label: string;
  words: string;
  more_words?: string[];
  is_chosen: boolean;
  onPress: () => void;
}

function Choice({ spoken_label, words, more_words = [], is_chosen, onPress }: ChoiceProps) {
  const theme = useTheme();
  const color = is_chosen ? theme.on_fill : theme.text;
  return (
    <Pressable
      role="radio"
      aria-checked={is_chosen}
      accessibilityLabel={spoken_label}
      onPress={onPress}
      style={[
        styles.choice,
        { borderColor: is_chosen ? theme.lamp : theme.line },
        { backgroundColor: is_chosen ? theme.lamp : 'transparent' },
      ]}
    >
      <Text style={[styles.words, { color }]}>{words}</Text>
      {more_words.map((more, index) => (
        <Text key={index} style={[styles.more, { color }]}>
          {more}
        </Text>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choices: { gap: 8 },
  choice: {
    minHeight: 52,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  words: { fontSize: 18, lineHeight: 25, fontWeight: '600' },
  more: { fontSize: 16, lineHeight: 23 },
});
