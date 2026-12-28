import { places, type TakePlace } from '../places.ts';

/** Each waits for the AI for up to `RECREATION_TIMEOUT_MS`, and holds an answer of 1 MB at most. */
const MAX_AT_ONCE = 4;
/** Two, for a request that is sent again. */
const MAX_OF_ONE_MEMBER = 2;

/** How many dishes sent by name are worked on at once. */
export function recreationPlaces(): TakePlace {
  return places({
    max_at_once: MAX_AT_ONCE,
    max_of_one_member: MAX_OF_ONE_MEMBER,
    busy_words: 'Too many dishes are being recreated just now. Try again in a minute.',
  });
}
