import { findPostFacts } from './instagram-post.ts';
import { readOpenGraph } from './open-graph.ts';
import type { PageContent } from './page-reader.ts';
import { decodeEntities, MAX_TEXT_LENGTH, tidyLines } from './page-text.ts';

export const INSTAGRAM_HOSTS = ['instagram.com', 'instagr.am'];

const MAX_NAME_LENGTH = 200;
/** What parts the creator's name from the caption in a post's title. */
const TITLE_MARK = ' on Instagram: "';
const POST_ADDRESS =
  /^https:\/\/www\.instagram\.com\/(?:([\w.]{1,30})\/)?(?:p|reel|reels|tv)\/([\w-]+)\/?$/;

const NOTHING: PageContent = {
  ...{ text: '', title: null, author_name: null, author_url: null },
  video: null,
};

/**
 * Reads a post from the page's Open Graph tags. The title is `<name> on Instagram: "<caption>"`
 * and the description `<counts> - <username> on <date>: "<caption>". `. The video, and the name again,
 * are in the data the page carries for its scripts. A page that is not a post's, such as a sign-in
 * page, gives no text and no video. Neither does one that does not say which post it is, or that says
 * another than its address names.
 */
export function pageFromInstagram(html: string, url?: string): PageContent {
  const properties = readOpenGraph(html);
  const property = (name: string) => decodeEntities(properties.get(`og:${name}`) ?? '').trim();
  const [, username, code] = POST_ADDRESS.exec(property('url')) ?? [];
  const asked_code = url && POST_ADDRESS.exec(url.replace(/[?#].*$/, ''))?.[2];
  if (!code || (asked_code && asked_code !== code)) return NOTHING;
  const facts = findPostFacts(html, code);

  const known_name = facts?.full_name ?? null;
  const parts = splitTitle(property('title'), property('description'), known_name);
  const author_name = tidyLines(parts?.name ?? known_name ?? '').slice(0, MAX_NAME_LENGTH);
  return {
    text: tidyLines(parts?.caption ?? '').slice(0, MAX_TEXT_LENGTH),
    // A post has no title of its own, and its caption is the creator's wording.
    title: null,
    author_name: author_name || null,
    author_url: username === undefined ? null : `https://www.instagram.com/${username}`,
    video: facts?.video ?? null,
  };
}

/**
 * Parts the title into the name and the caption, either of which can hold the mark between them
 * itself. The name the page gives elsewhere counts first, then the first mark after which comes just
 * what ends the description, and otherwise the first mark.
 */
function splitTitle(
  title: string,
  description: string,
  known_name: string | null,
): { name: string; caption: string } | undefined {
  const partsAt = (mark: number) => ({
    name: title.slice(0, mark),
    caption: title.slice(mark + TITLE_MARK.length).replace(/"$/, ''),
  });
  if (known_name && title.startsWith(known_name + TITLE_MARK)) return partsAt(known_name.length);

  const description_end = description.replace(/\.$/, '');
  const first_mark = title.indexOf(TITLE_MARK);
  if (first_mark === -1) return undefined;
  let mark = first_mark;
  // No name is longer, and so a title of nothing but marks takes no time.
  while (mark !== -1 && mark <= MAX_NAME_LENGTH) {
    if (description_end.endsWith(`: "${title.slice(mark + TITLE_MARK.length)}`)) {
      return partsAt(mark);
    }
    mark = title.indexOf(TITLE_MARK, mark + 1);
  }
  return partsAt(first_mark);
}
