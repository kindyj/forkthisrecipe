import { Link, type Href } from 'expo-router';
import type { Ref } from 'react';
import { Linking, Pressable, StyleSheet, Text, type HostInstance } from 'react-native';

import { useServices } from '@/services';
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
  /** For moving the keyboard's focus to it. */
  ref?: Ref<HostInstance>;
}

export function Button({
  label,
  onPress,
  tone = 'lamp',
  is_disabled = false,
  spoken_label,
  ref,
}: ButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      ref={ref}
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
  /** Goes back to the screen, leaving out this one and any in between. */
  is_way_back?: boolean;
}

/** A link to another screen that looks like a button. */
export function LinkButton({ label, href, tone = 'lamp', is_way_back = false }: LinkButtonProps) {
  const theme = useTheme();
  return (
    <Link href={href} dismissTo={is_way_back} asChild>
      <Pressable style={StyleSheet.flatten([styles.button, fillColors(theme, tone)])}>
        <Text style={[styles.label, { color: wordColor(theme, tone) }]}>{label}</Text>
      </Pressable>
    </Link>
  );
}

interface OutsideLinkButtonProps {
  label: string;
  /** One this site chose itself. For one from a stranger there is `OutsideLink`. */
  address: `https://${string}`;
  /** Whose site it leads to, as a screen reader says it. */
  site_name: string;
}

/**
 * A link to another site that looks like a button. The website opens it in a new tab, and the iPhone
 * app as the phone opens any link. It is not the router's `Link`, which loses `target` and `rel` on
 * their way to a `Pressable`.
 */
export function OutsideLinkButton({ label, address, site_name }: OutsideLinkButtonProps) {
  const { browser } = useServices();
  const theme = useTheme();
  const spoken_label = `${label} on ${site_name}’s site`;
  // React Native's types know only what an iPhone can do.
  const new_tab: object = {
    href: address,
    hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' },
  };
  const way_out = browser
    ? new_tab
    : { onPress: () => void Linking.openURL(address).catch(() => undefined) };
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={browser ? `${spoken_label}, in a new tab` : spoken_label}
      style={[styles.button, fillColors(theme, 'lamp')]}
      {...way_out}
    >
      <Text style={[styles.label, { color: wordColor(theme, 'lamp') }]}>{label}</Text>
    </Pressable>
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
