import { ReplyError } from '../reply-error.ts';

/**
 * How many requests with pictures the whole site holds at once. The host is small and shared, and
 * the pictures of a request are in its memory from their arrival to the AI's answer: about 65 MB for
 * the largest allowed, measured on a PC.
 */
export const MAX_AT_ONCE = 3;
/** So that one member cannot take every place. Two, for a request that is sent again. */
export const MAX_OF_ONE_MEMBER = 2;
const BUSY_WAIT_SECS = 60;

/** Takes a place for a member and gives what frees it again, or answers 503 when there is none. */
export type TakePlace = (member_id: string) => () => void;

export function picturePlaces(): TakePlace {
  const taken: { member_id: string }[] = [];
  return (member_id) => {
    const own = taken.filter((place) => place.member_id === member_id);
    if (taken.length >= MAX_AT_ONCE || own.length >= MAX_OF_ONE_MEMBER) {
      const message = 'Too many pictures are being read just now. Try again in a minute.';
      throw new ReplyError(503, message, BUSY_WAIT_SECS);
    }
    const place = { member_id };
    taken.push(place);
    return () => {
      const index = taken.indexOf(place);
      if (index >= 0) taken.splice(index, 1);
    };
  };
}
