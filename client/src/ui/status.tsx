import { StyleSheet, Text } from 'react-native';

import { useTheme } from '@/theme';

/** What is happening or has just happened. Always on the page, so that a screen reader hears it. */
export function Status({ words }: { words: string | undefined }) {
  const theme = useTheme();
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.status, { color: theme.text }]}>
      {words}
    </Text>
  );
}

const styles = StyleSheet.create({ status: { fontSize: 17, lineHeight: 25 } });
