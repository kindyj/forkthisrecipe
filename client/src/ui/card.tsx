import { Link, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

/** One thing of a list, on a ground of its own. */
export function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.raised, borderColor: theme.line }]}>
      {children}
    </View>
  );
}

/** A card that leads somewhere, all of it. */
export function LinkCard({ href, children }: { href: Href; children: ReactNode }) {
  return (
    <Link href={href} asChild>
      <Pressable>
        <Card>{children}</Card>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14 },
});
