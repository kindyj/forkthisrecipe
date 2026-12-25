import type { AiAllowance } from '@forkthisrecipe/shared';

import type { Device } from '@/device';
import { showDay, showTime } from '@/ui';

/** How many imports a member has left and when there are more, by this device's clock. */
export function allowanceWords(
  { tier, uses_allowed, uses_left, renews_at_ms }: AiAllowance,
  device: Pick<Device, 'utcOffsetMinsAt'>,
): string {
  if (uses_allowed === null || uses_left === null || renews_at_ms === null) {
    return 'You can import as often as you like.';
  }
  const utc_offset_mins = device.utcOffsetMinsAt(renews_at_ms);
  const day = showDay(renews_at_ms, utc_offset_mins);
  const time = showTime(renews_at_ms, utc_offset_mins);
  // The whole site's limit may be what is used up, so this does not say whose imports they were.
  if (uses_left === 0) return `No imports left right now. More on ${day} at ${time}.`;
  return tier === 'beta'
    ? `${uses_left} of ${uses_allowed} imports left today, renews at ${time}.`
    : `${uses_left} of ${uses_allowed} free imports left this month, renews on ${day}.`;
}
