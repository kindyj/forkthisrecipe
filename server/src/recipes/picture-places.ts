import { places, type TakePlace } from '../places.ts';

/**
 * How many requests with pictures the whole site holds at once. The host is small and shared, and
 * the pictures of a request are in its memory from their arrival to the AI's answer: about 65 MB for
 * the largest allowed, measured on a PC.
 */
export const MAX_AT_ONCE = 3;
/** Two, for a request that is sent again. */
export const MAX_OF_ONE_MEMBER = 2;

export function picturePlaces(): TakePlace {
  return places({
    max_at_once: MAX_AT_ONCE,
    max_of_one_member: MAX_OF_ONE_MEMBER,
    busy_words: 'Too many pictures are being read just now. Try again in a minute.',
  });
}
