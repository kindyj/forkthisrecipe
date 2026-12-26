/** The first of each `og:` property (https://ogp.me), as it is written in the page. */
export function readOpenGraph(html: string): Map<string, string> {
  const properties = new Map<string, string>();
  // A tag ends at the next `<` too, so that the time this takes grows only with the page's length.
  for (const [tag] of html.matchAll(/<meta\s[^<>]*>/gi)) {
    const name = /\sproperty="(og:[a-z:_]+)"/i.exec(tag)?.[1];
    const content = /\scontent="([^"]*)"/i.exec(tag)?.[1];
    if (name && content !== undefined && !properties.has(name)) properties.set(name, content);
  }
  return properties;
}
