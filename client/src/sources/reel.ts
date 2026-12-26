import type { Credit } from '@forkthisrecipe/shared';

type Address = Pick<Credit, 'url'>;

/** Whether a source is a Facebook reel: one of kind `web`, known by the address the server gives it. */
export function isFacebookReel({ url }: Address): boolean {
  return url.startsWith('https://www.facebook.com/reel/');
}

/** Whether a source is an Instagram post, a reel or a photo, known in the same way. */
export function isInstagramPost({ url }: Address): boolean {
  return url.startsWith('https://www.instagram.com/p/');
}

/** Whether the original has no title of its own, so that what is kept is the recipe's. */
export function isUntitled(source: Address): boolean {
  return isFacebookReel(source) || isInstagramPost(source);
}
