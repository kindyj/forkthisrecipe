import { Linking, Pressable, StyleSheet, Text } from 'react-native';

import { useServices } from '@/services';
import { useTheme } from '@/theme';

/** The address when it is a plain `https:` one, or nothing. Addresses of sources come from strangers. */
export function readHttpsAddress(address: string): string | undefined {
  try {
    const { protocol, username, password, href } = new URL(address);
    return protocol === 'https:' && !username && !password ? href : undefined;
  } catch {
    return undefined;
  }
}

interface OutsideLinkProps {
  address: string;
  children: string;
}

/** Leads to another site, or shows its words alone when the address is not one to follow. */
export function OutsideLink({ address, children }: OutsideLinkProps) {
  const { browser } = useServices();
  const theme = useTheme();
  const safe_address = readHttpsAddress(address);
  if (!safe_address) return <Text style={[styles.words, { color: theme.text }]}>{children}</Text>;

  const open = () => {
    if (browser) browser.leaveFor(safe_address);
    else void Linking.openURL(safe_address).catch(() => undefined);
  };
  return (
    <Pressable accessibilityRole="link" onPress={open} style={styles.link}>
      <Text style={[styles.words, { color: theme.link }]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center' },
  words: { fontSize: 17, lineHeight: 25 },
});
