import type { Ingredient, RecipeContent } from '@forkthisrecipe/shared';
import type { Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Actions,
  Beside,
  Button,
  Heading,
  Page,
  Paragraph,
  Part,
  Problem,
  TextField,
  useIsWide,
  useSend,
} from '@/ui';
import { readContent, readIngredients, writeIngredients, type RecipeDraft } from './draft';

interface RecipeFormProps {
  title: string;
  way_back: { href: Href; label: string };
  /** What stands above the first page's fields. */
  intro?: ReactNode;
  /**
   * Another way to give the recipe, drawn under the intro in place of the first page's fields. The
   * intro stays as it is while one way is changed for another.
   */
  instead?: ReactNode;
  /** What else is asked for before saving. */
  children?: ReactNode;
  /** Kept by the screen, so that what was typed outlives this form. */
  draft: RecipeDraft;
  onChange: (draft: RecipeDraft) => void;
  submit_label: string;
  /** What it throws is shown, and what was typed stays. */
  onSubmit: (content: RecipeContent) => Promise<void>;
}

/** Writes a recipe by hand on two pages: the words, then how each ingredient line was understood. */
export function RecipeForm({
  title,
  way_back,
  intro,
  instead,
  children,
  draft,
  onChange,
  submit_label,
  onSubmit,
}: RecipeFormProps) {
  const [ingredients, setIngredients] = useState<Ingredient[]>();
  const { is_sending, problem, send } = useSend();

  // Each page has its own key, so that it opens at its top.
  if (!ingredients) {
    return (
      <Page key="words" title={title} way_back={way_back} wide_width="form">
        {intro}
        {instead ?? <WordsPage draft={draft} onChange={onChange} onRead={setIngredients} />}
      </Page>
    );
  }

  const goBack = () => {
    const ingredients_text = writeIngredients(ingredients);
    onChange({ ...draft, ingredients_text, known_ingredients: ingredients });
    setIngredients(undefined);
  };
  return (
    <Page key="check" title="Check the ingredients" way_back={way_back} wide_width="form">
      <Paragraph>This is how your lines were split. Put right what is not.</Paragraph>
      {ingredients.map((ingredient, index) => (
        <IngredientFields
          key={index}
          number={index + 1}
          ingredient={ingredient}
          onChange={(changed) =>
            setIngredients(ingredients.map((kept, place) => (place === index ? changed : kept)))
          }
        />
      ))}
      {children}
      <Problem words={problem} />
      <Actions>
        <Button
          label={submit_label}
          is_disabled={is_sending}
          onPress={() => void send(() => onSubmit(readContent(draft, ingredients)))}
        />
        <Button label="Back to the recipe’s words" tone="plain" onPress={goBack} />
      </Actions>
    </Page>
  );
}

type DraftProps = Pick<RecipeFormProps, 'draft' | 'onChange'>;

/** The words, and what was wrong with them, which is forgotten when they leave the screen. */
function WordsPage({
  draft,
  onChange,
  onRead,
}: DraftProps & { onRead: (ingredients: Ingredient[]) => void }) {
  const { problem, send } = useSend();
  return (
    <>
      <DraftFields draft={draft} onChange={onChange} />
      <Problem words={problem} />
      <Actions>
        <Button
          label="Next: check the ingredients"
          onPress={() => void send(async () => onRead(readIngredients(draft)))}
        />
      </Actions>
    </>
  );
}

function DraftFields({ draft, onChange }: DraftProps) {
  const fieldFor = (name: Exclude<keyof RecipeDraft, 'known_ingredients'>) => ({
    value: draft[name],
    onChangeText: (text: string) => onChange({ ...draft, [name]: text }),
  });
  return (
    <>
      <TextField label="Title" {...fieldFor('title')} />
      <Beside>
        <Part>
          <TextField
            label="Ingredients"
            hint="One on each line, such as 2 cups flour."
            multiline
            is_long
            {...fieldFor('ingredients_text')}
          />
        </Part>
        <Part>
          <TextField
            label="Steps"
            hint="One on each line."
            multiline
            is_long
            {...fieldFor('steps_text')}
          />
        </Part>
      </Beside>
      <Heading>If you like</Heading>
      <TextField label="Description" multiline {...fieldFor('description')} />
      <Beside>
        <Part>
          <TextField label="Serves" {...fieldFor('servings_text')} />
        </Part>
        <Part>
          <TextField
            label="Preparation, in minutes"
            inputMode="numeric"
            {...fieldFor('prep_mins_text')}
          />
        </Part>
        <Part>
          <TextField
            label="Cooking, in minutes"
            inputMode="numeric"
            {...fieldFor('cook_mins_text')}
          />
        </Part>
      </Beside>
      <TextField label="Notes" multiline {...fieldFor('notes')} />
    </>
  );
}

interface IngredientFieldsProps {
  number: number;
  ingredient: Ingredient;
  onChange: (ingredient: Ingredient) => void;
}

function IngredientFields({ number, ingredient, onChange }: IngredientFieldsProps) {
  const is_wide = useIsWide();
  return (
    <View role="group" aria-label={`Ingredient ${number}`} style={styles.ingredient}>
      <View style={is_wide ? styles.wide_amount : styles.amount}>
        <TextField
          label="Amount"
          spoken_label={`Amount of ingredient ${number}`}
          value={ingredient.quantity_text}
          onChangeText={(quantity_text) => onChange({ ...ingredient, quantity_text })}
        />
      </View>
      <View style={styles.name}>
        <TextField
          label="Ingredient"
          spoken_label={`Ingredient ${number}`}
          value={ingredient.name}
          onChangeText={(name) => onChange({ ...ingredient, name })}
        />
      </View>
      {ingredient.note !== null && (
        <View style={is_wide ? styles.name : styles.note}>
          <TextField
            label="Note"
            spoken_label={`Note on ingredient ${number}`}
            value={ingredient.note}
            onChangeText={(note) => onChange({ ...ingredient, note })}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ingredient: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amount: { flexBasis: 110, flexGrow: 1, flexShrink: 1 },
  // Of one width, so that the names line up below each other.
  wide_amount: { width: 180 },
  name: { flexBasis: 180, flexGrow: 2, flexShrink: 1 },
  note: { flexBasis: '100%' },
});
