import { useCallback, useEffect, useRef } from 'react';

/** Says whether the screen is still there, for a step that ends by leaving it. */
export function useIsOpen(): () => boolean {
  const is_open = useRef(false);
  useEffect(() => {
    is_open.current = true;
    return () => {
      is_open.current = false;
    };
  }, []);
  return useCallback(() => is_open.current, []);
}
