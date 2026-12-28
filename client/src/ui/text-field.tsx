import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { useChoice, useServices } from '@/services';
import { useTheme } from '@/theme';
import { useIsWide } from './wide';

interface TextFieldProps extends TextInputProps {
  label: string;
  /** What to know before typing, below the label. */
  hint?: string;
  /** The name to a screen reader, where the label alone does not tell one field from the next. */
  spoken_label?: string;
  /** For a `multiline` field that takes many lines. It is taller where the window has room. */
  is_long?: boolean;
  /** For a `multiline` field whose text is short. It is little taller than one of a single line. */
  is_short?: boolean;
}

/** A field below its label, which is also its name to a screen reader. */
export function TextField({
  label,
  hint,
  spoken_label = label,
  is_long = false,
  is_short = false,
  ...input
}: TextFieldProps) {
  const is_wide = useIsWide();
  const theme = useTheme();
  const theme_name = useChoice(useServices().theme_name);
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      {hint && <Text style={[styles.hint, { color: theme.quiet }]}>{hint}</Text>}
      <TextInput
        // Autofill is for signing in, whose fields ask for it.
        autoComplete="off"
        {...input}
        accessibilityLabel={spoken_label}
        accessibilityHint={hint}
        keyboardAppearance={theme_name}
        placeholderTextColor={theme.quiet}
        {...(is_short && { rows: 2 })}
        style={[
          styles.input,
          input.multiline && styles.many_lines,
          input.multiline && !is_short && styles.tall,
          is_long && is_wide && styles.taller,
          { color: theme.text, backgroundColor: theme.raised, borderColor: theme.line },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 17 },
  hint: { fontSize: 16, lineHeight: 23 },
  many_lines: { paddingVertical: 12, lineHeight: 28, textAlignVertical: 'top' },
  tall: { minHeight: 132 },
  taller: { minHeight: 320 },
  input: { minHeight: 52, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, fontSize: 20 },
});
