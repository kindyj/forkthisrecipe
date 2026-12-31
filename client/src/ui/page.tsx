import { Link, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { MEASURED_AREA, useIsWide } from './wide';

/** How much of a wide window a page takes: a slim strip, room for a form in pairs, or all there is. */
export type WideWidth = keyof typeof MAX_WIDTHS;

const MAX_WIDTHS = { strip: 440, form: 960, full: 1240 };

interface PageProps {
  title: string;
  /** Whether a screen reader says the title when it changes. */
  is_title_live?: boolean;
  /** Puts the way home above the title. */
  has_home_link?: boolean;
  /** Puts the way back to a screen above the title. */
  way_back?: { href: Href; label: string };
  /** On a narrow window every page is one strip. */
  wide_width?: WideWidth;
  /** For the first page a visitor sees: the site's name above a larger title. */
  is_first_page?: boolean;
  children: ReactNode;
}

/** A column below a title, which scrolls clear of the keyboard. */
export function Page({
  title,
  is_title_live = false,
  has_home_link = false,
  way_back,
  wide_width = 'strip',
  is_first_page = false,
  children,
}: PageProps) {
  const theme = useTheme();
  const is_wide = useIsWide();
  const back = way_back ?? (has_home_link ? { href: '/' as const, label: 'Home' } : undefined);
  return (
    <Column max_width={is_wide ? MAX_WIDTHS[wide_width] : MAX_WIDTHS.strip}>
      {/* The bar across the top of a wide window has the way home, and the site's name. */}
      {back && !(is_wide && back.href === '/') && (
        <Link href={back.href} dismissTo style={[styles.link, { color: theme.link }]}>
          {back.label}
        </Link>
      )}
      {is_first_page && !is_wide && <Quiet>Fork This Recipe</Quiet>}
      <Text
        accessibilityRole="header"
        aria-level={1}
        accessibilityLiveRegion={is_title_live ? 'polite' : undefined}
        style={[
          styles.title,
          is_first_page && (is_wide ? styles.wideFirstTitle : styles.firstTitle),
          { color: theme.text },
        ]}
      >
        {title}
      </Text>
      {children}
    </Column>
  );
}

/** The column alone, at least as tall as the screen. */
function Column({ max_width, children }: { max_width: number; children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const is_wide = useIsWide();
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      style={[{ backgroundColor: theme.ground }, is_wide && MEASURED_AREA]}
      contentContainerStyle={[
        styles.page,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <View style={[styles.column, { maxWidth: max_width }]}>{children}</View>
    </ScrollView>
  );
}

export function Heading({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <Text accessibilityRole="header" aria-level={2} style={[styles.heading, { color: theme.text }]}>
      {children}
    </Text>
  );
}

/** The name of one thing in a list. */
export function Subheading({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <Text
      accessibilityRole="header"
      aria-level={2}
      style={[styles.subheading, { color: theme.text }]}
    >
      {children}
    </Text>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.paragraph, { color: theme.text }]}>{children}</Text>;
}

/** Something said beside what matters more. */
export function Quiet({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <Text style={[styles.quiet, { color: theme.quiet }]}>{children}</Text>;
}

interface TextLinkProps {
  href: Href;
  /** Goes back to the screen, closing those above it, rather than opening another. */
  dismissTo?: boolean;
  children: string;
}

export function TextLink({ href, dismissTo, children }: TextLinkProps) {
  const theme = useTheme();
  return (
    <Link href={href} dismissTo={dismissTo} style={[styles.link, { color: theme.link }]}>
      {children}
    </Link>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 20 },
  column: { flexGrow: 1, width: '100%', gap: 16 },
  title: { fontSize: 30, fontWeight: '700' },
  firstTitle: { fontSize: 36, lineHeight: 44 },
  wideFirstTitle: { fontSize: 52, lineHeight: 62, maxWidth: 900, marginVertical: 24 },
  heading: { fontSize: 21, fontWeight: '600', marginTop: 16 },
  subheading: { fontSize: 19, lineHeight: 26, fontWeight: '600' },
  paragraph: { fontSize: 17, lineHeight: 25 },
  quiet: { fontSize: 16, lineHeight: 23 },
  link: { fontSize: 17, paddingVertical: 12 },
});
