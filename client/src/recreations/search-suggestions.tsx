import { StyleSheet, View } from 'react-native';

import { useChoice, useServices } from '@/services';
import { Heading, OutsideLink, Quiet } from '@/ui';

/**
 * What the AI searched for to write this recipe, for the member who has just asked for it. Google
 * sends HTML to show with it. The website shows that in a frame of its own. The iPhone app has nothing
 * that shows HTML, so there the searches are links.
 */
export function SearchSuggestions({ recipe_id }: { recipe_id: string }) {
  const { browser, web_searches, theme_name } = useServices();
  const color_scheme = useChoice(theme_name);
  const web_search = web_searches.find(recipe_id);
  if (!web_search) return null;
  const { suggestions_html, queries } = web_search;
  if (suggestions_html === null && queries.length === 0) return null;
  return (
    <>
      <Heading>Searched with Google</Heading>
      <Quiet>
        The AI searched the web to write this recipe. Only you see this, and only for now.
      </Quiet>
      {browser && suggestions_html !== null ? (
        <View style={styles.frame}>
          {/* No scripts, no forms: all that works in it is a link, which opens a tab. It keeps this
              page's origin only so that this page can reach in and fill it. */}
          <iframe
            title="Google Search suggestions"
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={emptyPage(color_scheme)}
            onLoad={({ currentTarget }) => browser.fillFrame(currentTarget, suggestions_html)}
            style={{ width: '100%', height: '100%', border: 0, colorScheme: color_scheme }}
          />
        </View>
      ) : (
        queries.map((query) => (
          <OutsideLink key={query} address={searchAddress(query)}>
            {query}
          </OutsideLink>
        ))
      )}
    </>
  );
}

const searchAddress = (query: string) =>
  `https://www.google.com/search?q=${encodeURIComponent(query)}`;

/**
 * The page somebody else's HTML is put in, which it lets fetch nothing. It is under this page's own
 * content policy as well.
 */
function emptyPage(color_scheme: string): string {
  const policy = [
    "default-src 'none'",
    'img-src data:',
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return [
    '<!DOCTYPE html><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="referrer" content="no-referrer">',
    '<meta http-equiv="x-dns-prefetch-control" content="off">',
    `<meta name="color-scheme" content="${color_scheme}">`,
    '<base target="_blank">',
  ].join('');
}

const styles = StyleSheet.create({
  // One row of links, which scrolls sideways.
  frame: { width: '100%', height: 76 },
});
