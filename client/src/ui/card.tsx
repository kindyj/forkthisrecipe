import { Link, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { useIsWide } from './wide';

interface CardProps {
  /** Makes it as tall as the others of its row in a `CardGrid`. */
  is_in_grid?: boolean;
  children: ReactNode;
}

/** One thing of a list, on a ground of its own. */
export function Card({ is_in_grid = false, children }: CardProps) {
  const is_filling = useIsWide() && is_in_grid;
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        is_filling && styles.filling,
        { backgroundColor: theme.raised, borderColor: theme.line },
      ]}
    >
      {children}
    </View>
  );
}

/** A card that leads somewhere, all of it. */
export function LinkCard({ href, is_in_grid = false, children }: CardProps & { href: Href }) {
  const is_filling = useIsWide() && is_in_grid;
  return (
    <Link href={href} asChild>
      <Pressable style={is_filling && styles.filling}>
        <Card is_in_grid={is_in_grid}>{children}</Card>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14 },
  filling: { flexGrow: 1 },
});
