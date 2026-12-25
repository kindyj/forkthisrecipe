import type { Credit } from '@forkthisrecipe/shared';

/** Whether a source is a Facebook reel: one of kind `web`, known by the address the server gives it. */
export function isReel({ url }: Pick<Credit, 'url'>): boolean {
  return url.startsWith('https://www.facebook.com/reel/');
}
