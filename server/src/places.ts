import { ReplyError, SiteFullError } from './reply-error.ts';

const BUSY_WAIT_SECS = 60;

/** Takes a place for a member and gives what frees it again, or answers 503 when there is none. */
export type TakePlace = (member_id: string) => () => void;

interface PlaceLimits {
  /** How many the whole site has. The count is in memory, as there is one server. */
  max_at_once: number;
  /** So that one member cannot take every place. */
  max_of_one_member: number;
  /** What a member is told when there is none. */
  busy_words: string;
}

/** Bounds how much of one kind of work the server does at once. */
export function places({ max_at_once, max_of_one_member, busy_words }: PlaceLimits): TakePlace {
  const taken: { member_id: string }[] = [];
  return (member_id) => {
    const own = taken.filter((place) => place.member_id === member_id);
    if (own.length >= max_of_one_member) throw new ReplyError(503, busy_words, BUSY_WAIT_SECS);
    if (taken.length >= max_at_once) throw new SiteFullError(503, busy_words, BUSY_WAIT_SECS);
    const place = { member_id };
    taken.push(place);
    return () => {
      const index = taken.indexOf(place);
      if (index >= 0) taken.splice(index, 1);
    };
  };
}
