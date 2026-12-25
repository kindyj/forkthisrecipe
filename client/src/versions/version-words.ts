import type { MadeBy, VersionSummary } from '@forkthisrecipe/shared';

import type { Device } from '@/device';
import { showDay } from '@/ui';

const MADE_BY_WORDS: Record<MadeBy, string> = {
  import: 'Imported',
  member: 'Written by hand',
  ai: 'Rewritten from a cooking',
};

/** How a version was made and on which day, by this device's clock. */
export function madeWords(
  { made_by, created_at_ms }: Pick<VersionSummary, 'made_by' | 'created_at_ms'>,
  device: Pick<Device, 'utcOffsetMinsAt'>,
): string {
  return `${MADE_BY_WORDS[made_by]}, ${showDay(created_at_ms, device.utcOffsetMinsAt(created_at_ms))}`;
}
