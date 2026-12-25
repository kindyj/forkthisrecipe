import type { RecipeContent } from '@forkthisrecipe/shared';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { Heading, Paragraph, Quiet } from '@/ui';

/** What a recipe says, below its title. It may be a stranger's words, so it is only ever text. */
export function RecipeText({ content }: { content: RecipeContent }) {
  const theme = useTheme();
  const words = [styles.words, { color: theme.text }];
  const facts = [
    content.servings_text && `Serves ${content.servings_text.replace(/^serves\s+/i, '')}`,
    content.prep_mins !== null && `Preparation ${showDuration(content.prep_mins)}`,
    content.cook_mins !== null && `Cooking ${showDuration(content.cook_mins)}`,
  ].filter((fact) => typeof fact === 'string');

  return (
    <>
      {content.description && <Paragraph>{content.description}</Paragraph>}
      {facts.length > 0 && <Quiet>{facts.join(' · ')}</Quiet>}
      <Heading>Ingredients</Heading>
      <View role="list" style={styles.list}>
        {content.ingredients.map(({ quantity_text, name, note }, index) => (
          <View key={index} role="listitem" style={styles.item}>
            <Text style={words}>•</Text>
            <Text style={[words, styles.rest]}>
              {quantity_text && <Text style={styles.strong}>{`${quantity_text} `}</Text>}
              {note ? `${name} (${note})` : name}
            </Text>
          </View>
        ))}
      </View>
      <Heading>Steps</Heading>
      <View role="list" style={styles.list}>
        {content.steps.map((step, index) => (
          <View key={index} role="listitem" style={styles.item}>
            <Text style={[words, styles.strong]}>{`${index + 1}.`}</Text>
            <Text style={[words, styles.rest]}>{step}</Text>
          </View>
        ))}
      </View>
      {content.notes && (
        <>
          <Heading>Notes</Heading>
          <Paragraph>{content.notes}</Paragraph>
        </>
      )}
    </>
  );
}

function showDuration(duration_mins: number): string {
  const hours = Math.floor(duration_mins / 60);
  const minutes = duration_mins % 60;
  const parts = [hours > 0 && `${hours} h`, (minutes > 0 || hours === 0) && `${minutes} min`];
  return parts.filter(Boolean).join(' ');
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  item: { flexDirection: 'row', gap: 10 },
  words: { fontSize: 18, lineHeight: 27 },
  rest: { flex: 1 },
  strong: { fontWeight: '600' },
});
