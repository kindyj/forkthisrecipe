import type { PageContent } from './page-reader.ts';
import { findPageRecipe } from './page-recipe.ts';

export const MAX_TEXT_LENGTH = 30_000;
const MAX_TITLE_LENGTH = 300;

/** Elements whose content is not text to read. */
const UNREAD_ELEMENTS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe']);
/** Elements that sit inside a line. Any other starts a new one. */
const INLINE_ELEMENTS = new Set(['a', 'abbr', 'b', 'em', 'i', 'mark', 'small', 'span', 'strong']);

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
  frac12: '½',
  frac13: '⅓',
  frac14: '¼',
  frac34: '¾',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  times: '×',
};

/** What the AI needs of a page: its recipe data if it has any, otherwise the text a person sees. */
export function pageFromHtml(html: string): PageContent {
  const { text, title, linked_data } = readHtml(html);
  const recipe = findPageRecipe(linked_data);
  return {
    text: (recipe?.text ?? text).slice(0, MAX_TEXT_LENGTH),
    title: title.slice(0, MAX_TITLE_LENGTH) || null,
    author_name: recipe?.author_name ?? null,
    author_url: recipe?.author_url ?? null,
  };
}

export function pageFromPlainText(text: string): PageContent {
  return {
    text: text.trim().slice(0, MAX_TEXT_LENGTH),
    title: null,
    author_name: null,
    author_url: null,
  };
}

/**
 * Walks the page once from start to end, so that the time it takes grows only with its length
 * however it is written. A tag or element that never closes ends the walk.
 */
function readHtml(html: string) {
  const text_parts: string[] = [];
  const linked_data: string[] = [];
  let title = '';
  let position = 0;

  while (position < html.length) {
    const tag_start = html.indexOf('<', position);
    text_parts.push(html.slice(position, tag_start === -1 ? undefined : tag_start));
    if (tag_start === -1) break;

    if (html.startsWith('<!--', tag_start)) {
      position = endOf(html, '-->', tag_start + 4);
      continue;
    }
    const name = /^<\/?([a-z][a-z0-9]*)/i.exec(html.slice(tag_start, tag_start + 20))?.[1];
    if (name === undefined && !/^[!/?]/.test(html.slice(tag_start + 1, tag_start + 2))) {
      text_parts.push('<');
      position = tag_start + 1;
      continue;
    }
    position = endOf(html, '>', tag_start);
    const element = name?.toLowerCase() ?? '';
    if (!INLINE_ELEMENTS.has(element)) text_parts.push('\n');

    const is_opening = html[tag_start + 1] !== '/';
    if (!is_opening || !(UNREAD_ELEMENTS.has(element) || element === 'title')) continue;
    const closing_tag = new RegExp(`</${element}`, 'gi');
    closing_tag.lastIndex = position;
    const content_end = closing_tag.exec(html)?.index ?? html.length;
    const content = html.slice(position, content_end);
    const tag = html.slice(tag_start, position);
    if (element === 'title') title ||= tidy(content);
    if (element === 'script' && /application\/ld\+json/i.test(tag)) linked_data.push(content);
    position = content_end;
  }
  return { text: tidy(text_parts.join('')), title, linked_data };
}

/** Where what follows `mark` starts, or the end of the page when it is not there. */
function endOf(html: string, mark: string, from: number): number {
  const start = html.indexOf(mark, from);
  return start === -1 ? html.length : start + mark.length;
}

/** Text as a person sees it: entities decoded, spaces as one and no empty lines. */
export function tidy(text: string): string {
  return tidyLines(decodeEntities(text));
}

/** The same for text whose entities are decoded, or that never had any. */
export function tidyLines(text: string): string {
  return text
    .split('\n')
    .map((line) => line.split(/\s+/).filter(Boolean).join(' '))
    .filter(Boolean)
    .join('\n');
}

export function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}\d{0,2}));/gi,
    (whole, ...found) => {
      const [decimal, hexadecimal, name] = found as (string | undefined)[];
      if (name !== undefined) return ENTITIES[name] ?? whole;
      const code_point = decimal === undefined ? parseInt(hexadecimal ?? '', 16) : Number(decimal);
      return code_point > 0 && code_point <= 0x10ffff ? String.fromCodePoint(code_point) : whole;
    },
  );
}
