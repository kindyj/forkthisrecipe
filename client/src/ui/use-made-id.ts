import { useRef } from 'react';

import { useServices } from '@/services';

/**
 * Gives the id to send something new under. Sent again unchanged, it keeps its id, so that a lost
 * answer adds nothing twice. Changed, it gets a new one: the server answers an id it has with what
 * it kept, and the change would be lost without a word.
 */
export function useMadeId(): (sent: unknown) => string {
  const { device } = useServices();
  const last = useRef<{ words: string; id: string }>(undefined);
  return (sent) => {
    const words = JSON.stringify(sent);
    if (last.current?.words !== words) last.current = { words, id: device.makeId() };
    return last.current.id;
  };
}
