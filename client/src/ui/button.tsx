import { Link, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useTheme, type Palette } from '@/theme';

/** What a button is filled with, or `plain` for an outline. */
export type ButtonTone = 'lamp' | 'danger' | 'plain';

interface ButtonProps {
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
  is_disabled?: boolean;
  /** What a screen reader says, where the label alone does not tell one button from the next. */
  spoken_label?: string;
}

export function Button({
  label,
  onPress,
  tone = 'lamp',
  is_disabled = false,
  spoken_label,
}: ButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken_label}
      disabled={is_disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        fillColors(theme, tone),
        (is_disabled || pressed) && styles.dimmed,
      ]}
    >
      <Text style={[styles.label, { color: wordColor(theme, tone) }]}>{label}</Text>
    </Pressable>
  );
}

interface LinkButtonProps {
  label: string;
  href: Href;
  tone?: ButtonTone;
}

/** A link to another screen that looks like a button. */
export function LinkButton({ label, href, tone = 'lamp' }: LinkButtonProps) {
  const theme = useTheme();
  return (
    <Link href={href} asChild>
      <Pressable style={StyleSheet.flatten([styles.button, fillColors(theme, tone)])}>
        <Text style={[styles.label, { color: wordColor(theme, tone) }]}>{label}</Text>
      </Pressable>
    </Link>
  );
}

function fillColors(theme: Palette, tone: ButtonTone) {
  return tone === 'plain'
    ? { backgroundColor: 'transparent', borderColor: theme.line }
    : { backgroundColor: theme[tone], borderColor: theme[tone] };
}

const wordColor = (theme: Palette, tone: ButtonTone) =>
  tone === 'plain' ? theme.text : theme.on_fill;

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  dimmed: { opacity: 0.55 },
  label: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
});
