import type { Cooking, Verdict } from '@forkthisrecipe/shared';

import type { Device } from '@/device';
import { readDay, ShownError, writeDay } from '@/ui';

const NOTE_MAX_LENGTH = 2000;

/** A cooking as it is typed. */
export interface CookingDraft {
  verdict: Verdict | undefined;
  /** The day it was cooked, such as 2026-01-02. */
  day_text: string;
  change_note: string;
  next_time_note: string;
}

/** A cooking that happened just now. */
export function newDraft(now_ms: number, device: Device): CookingDraft {
  const day_text = writeDay(now_ms, device.utcOffsetMinsAt(now_ms));
  return { verdict: undefined, day_text, change_note: '', next_time_note: '' };
}

export function draftOfCooking(cooking: Cooking): CookingDraft {
  return {
    verdict: cooking.verdict,
    day_text: writeDay(cooking.cooked_at_ms, cooking.utc_offset_mins),
    change_note: cooking.change_note ?? '',
    next_time_note: cooking.next_time_note ?? '',
  };
}

interface CookedTime {
  cooked_at_ms: number;
  utc_offset_mins: number;
}

/**
 * What to send, or words for what is not right. A day that was left as it is keeps the time in
 * `cooked`; another day is taken at noon.
 */
export function readCooking(draft: CookingDraft, cooked: CookedTime, device: Device) {
  if (!draft.verdict) throw new ShownError('Choose how it was.');
  return {
    ...readCookedTime(draft.day_text, cooked, device),
    verdict: draft.verdict,
    change_note: readNote(draft.change_note, 'What you changed'),
    next_time_note: readNote(draft.next_time_note, 'What to try next time'),
  };
}

function readCookedTime(day_text: string, cooked: CookedTime, device: Device): CookedTime {
  const cooked_day = writeDay(cooked.cooked_at_ms, cooked.utc_offset_mins);
  if (day_text.trim() === cooked_day) {
    return { cooked_at_ms: cooked.cooked_at_ms, utc_offset_mins: cooked.utc_offset_mins };
  }
  const noon_ms = readDay(day_text, device);
  if (noon_ms === undefined) throw new ShownError('Write the day like 2026-01-31.');
  const now_ms = device.nowMs();
  const today = writeDay(now_ms, device.utcOffsetMinsAt(now_ms));
  const utc_offset_mins = device.utcOffsetMinsAt(noon_ms);
  if (writeDay(noon_ms, utc_offset_mins) > today) throw new ShownError('That day is yet to come.');
  return { cooked_at_ms: noon_ms, utc_offset_mins };
}

function readNote(typed: string, name: string): string | null {
  const extra_length = typed.trim().length - NOTE_MAX_LENGTH;
  if (extra_length > 0) {
    throw new ShownError(`${name} is ${extra_length} characters too long. It can have 2,000.`);
  }
  return typed.trim() || null;
}
