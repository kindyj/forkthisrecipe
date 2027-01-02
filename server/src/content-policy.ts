import { createHash } from 'node:crypto';

/**
 * react-native-web keeps its styles in a `<style>` element that it adds without text, and fills by
 * script. A browser counts that as an inline style whose text is empty.
 */
const EMPTY_STYLE = '';

/**
 * The Content-Security-Policy of every answer: what a page of this site may load and run. The pages
 * are those the server sends, and the text of each `<style>` in them is allowed by its hash. What
 * each source is for, and how to change them, is in `docs/decisions/0017-response-headers.md`.
 */
export function contentPolicy(pages: string[]): string {
  const style_hashes = new Set([EMPTY_STYLE, ...pages.flatMap(inlineStyles)].map(hashSource));
  return [
    "default-src 'self'",
    ['style-src', "'self'", ...style_hashes].join(' '),
    "img-src 'self' data: https://www.kroger.com",
    'frame-src https://www.youtube-nocookie.com',
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The text of every `<style>` in a page, as a browser reads it: with a line feed for a line break. */
function inlineStyles(page: string): string[] {
  const styles = page.matchAll(/<style\b[^>]*>(.*?)<\/style>/gis);
  return [...styles].map(([, text = '']) => text.replace(/\r\n?/g, '\n'));
}

const hashSource = (text: string) =>
  `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
