import { Pressable, StyleSheet, Text } from 'react-native';

import { useTheme } from '@/theme';

/** What a button is filled with, or `plain` for an outline. */
export type ButtonTone = 'lamp' | 'danger' | 'plain';

interface ButtonProps {
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
  is_disabled?: boolean;
}

export function Button({ label, onPress, tone = 'lamp', is_disabled = false }: ButtonProps) {
  const theme = useTheme();
  const colors =
    tone === 'plain'
      ? { backgroundColor: 'transparent', borderColor: theme.line }
      : { backgroundColor: theme[tone], borderColor: theme[tone] };
  return (
    <Pressable
      accessibilityRole="button"
      disabled={is_disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, colors, (is_disabled || pressed) && styles.dimmed]}
    >
      <Text style={[styles.label, { color: tone === 'plain' ? theme.text : theme.on_fill }]}>
        {label}
      </Text>
    </Pressable>
  );
}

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
