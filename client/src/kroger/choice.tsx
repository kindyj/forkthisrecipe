import { Image, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { Radio } from '@/ui';

interface ChoiceProps {
  spoken_label: string;
  words: string;
  more_words?: string[];
  /** The address of a picture, or null for an empty place, in line with others that have one. */
  picture_url?: string | null | undefined;
  is_chosen: boolean;
  onPress: () => void;
}

/** One of a list to choose from, in a `RadioGroup` or a `radiogroup`. */
export function Choice({
  spoken_label,
  words,
  more_words = [],
  picture_url,
  is_chosen,
  onPress,
}: ChoiceProps) {
  const theme = useTheme();
  const color = is_chosen ? theme.on_fill : theme.text;
  return (
    <Radio
      is_chosen={is_chosen}
      accessibilityLabel={spoken_label}
      onPress={onPress}
      style={[
        styles.choice,
        { borderColor: is_chosen ? theme.lamp : theme.line },
        { backgroundColor: is_chosen ? theme.lamp : 'transparent' },
      ]}
    >
      {picture_url !== undefined && (
        <View style={styles.picture}>
          {picture_url !== null && (
            // Kroger's rules: the whole picture, uncropped, with nothing over it. So no round corners.
            <Image
              source={{ uri: picture_url }}
              alt={words}
              aria-label={words}
              resizeMode="contain"
              style={styles.picture}
            />
          )}
        </View>
      )}
      <View style={styles.lines}>
        <Text style={[styles.words, { color }]}>{words}</Text>
        {more_words.map((more, index) => (
          <Text key={index} style={[styles.more, { color }]}>
            {more}
          </Text>
        ))}
      </View>
    </Radio>
  );
}

const styles = StyleSheet.create({
  choice: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  picture: { width: 80, height: 80 },
  lines: { flex: 1 },
  words: { fontSize: 18, lineHeight: 25, fontWeight: '600' },
  more: { fontSize: 16, lineHeight: 23 },
});
