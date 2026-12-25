import { Link, usePathname, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useSessionStatus } from '@/services';
import { useTheme } from '@/theme';
import { TOP_BAR_HEIGHT_PX, useIsWide } from '@/ui';

interface Destination {
  href: Href;
  label: string;
}

const MEMBER_DESTINATIONS: readonly Destination[] = [
  { href: '/', label: 'Recipe box' },
  { href: '/add-recipe', label: 'Add a recipe' },
  { href: '/settings', label: 'Settings' },
];
const VISITOR_DESTINATIONS: readonly Destination[] = [
  { href: '/sign-in', label: 'Sign in' },
  { href: '/sign-up', label: 'Create an account' },
];

/** The way around the website on a wide window. A narrow one has the links on its screens. */
export function TopBar() {
  const theme = useTheme();
  const pathname = usePathname();
  const is_signed_in = useSessionStatus() === 'signed_in';
  if (!useIsWide()) return null;
  const destinations = is_signed_in ? MEMBER_DESTINATIONS : VISITOR_DESTINATIONS;
  return (
    <View
      role="navigation"
      aria-label="Main"
      style={[styles.bar, { backgroundColor: theme.raised, borderColor: theme.line }]}
    >
      <View style={styles.row}>
        <Link href="/" dismissTo style={[styles.name, { color: theme.text }]}>
          Fork This Recipe
        </Link>
        {destinations.map(({ href, label }) => {
          const is_open = pathname === href;
          return (
            <Link
              key={label}
              href={href}
              // Home is below every other screen, so going there closes them.
              dismissTo={href === '/'}
              aria-current={is_open ? 'page' : undefined}
              style={[
                styles.link,
                { color: is_open ? theme.text : theme.link },
                { borderColor: is_open ? theme.lamp : 'transparent' },
              ]}
            >
              {label}
            </Link>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: TOP_BAR_HEIGHT_PX,
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingHorizontal: 20,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 28,
    width: '100%',
    maxWidth: 1240,
  },
  name: { marginRight: 'auto', fontSize: 20, fontWeight: '700', paddingVertical: 12 },
  link: { fontSize: 17, borderBottomWidth: 2, paddingVertical: 8 },
});
