import { Link, type Href } from 'expo-router';
import { Text, type StyleProp, type TextStyle } from 'react-native';

import { CONTACT_EMAIL, GOOGLE_PRIVACY_URL, YOUTUBE_TERMS_URL } from './document.ts';

const ADDRESSES: readonly { written: string; href: Href }[] = [
  { written: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` },
  { written: YOUTUBE_TERMS_URL, href: YOUTUBE_TERMS_URL },
  { written: GOOGLE_PRIVACY_URL, href: GOOGLE_PRIVACY_URL },
];

/** The words in order, with each address a part of its own. */
function splitAtAddresses(words: string): string[] {
  let parts = [words];
  for (const { written } of ADDRESSES) {
    parts = parts.flatMap((part) =>
      part.split(written).flatMap((piece, index) => (index === 0 ? [piece] : [written, piece])),
    );
  }
  return parts;
}

interface LinkedTextProps {
  words: string;
  style: StyleProp<TextStyle>;
  link_style: TextStyle;
}

/** A paragraph in which every address it writes out can be tapped. */
export function LinkedText({ words, style, link_style }: LinkedTextProps) {
  return (
    <Text style={style}>
      {splitAtAddresses(words).map((part, index) => {
        const address = ADDRESSES.find(({ written }) => written === part);
        if (!address) return part;
        return (
          <Link key={index} href={address.href} style={link_style}>
            {part}
          </Link>
        );
      })}
    </Text>
  );
}
