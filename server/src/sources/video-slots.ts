/**
 * How many posts with a video the whole site reads at once. The host is small and shared, and a
 * video that passes through took 34 MB of its memory when measured, so four take about 140 MB.
 */
export const MAX_VIDEOS_AT_ONCE = 4;

export interface VideoSlots {
  /** Takes a place and gives what frees it again, or undefined when there is none. */
  take(): (() => void) | undefined;
}

export function videoSlots(): VideoSlots {
  let taken_count = 0;
  return {
    take() {
      if (taken_count >= MAX_VIDEOS_AT_ONCE) return undefined;
      taken_count += 1;
      let is_free = false;
      return () => {
        if (!is_free) taken_count -= 1;
        is_free = true;
      };
    },
  };
}
