import type { Device } from '@/device';

const MONTHS = [
  ...['January', 'February', 'March', 'April', 'May', 'June', 'July'],
  ...['August', 'September', 'October', 'November', 'December'],
];
const MINUTE_MS = 60_000;

/** An instant as a clock that far ahead of UTC shows it, for the `getUTC…` methods. */
const onClock = (at_ms: number, utc_offset_mins: number) =>
  new Date(at_ms + utc_offset_mins * MINUTE_MS);

/** A day in words, such as January 2, 2026. */
export function showDay(at_ms: number, utc_offset_mins: number): string {
  const day = onClock(at_ms, utc_offset_mins);
  return `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}, ${day.getUTCFullYear()}`;
}

/** The time of day, such as 7:05 PM. */
export function showTime(at_ms: number, utc_offset_mins: number): string {
  const time = onClock(at_ms, utc_offset_mins);
  const hours = time.getUTCHours();
  const minutes = String(time.getUTCMinutes()).padStart(2, '0');
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** A day as a member types it, such as 2026-01-02. */
export function writeDay(at_ms: number, utc_offset_mins: number): string {
  return onClock(at_ms, utc_offset_mins).toISOString().slice(0, 10);
}

/** Noon on a typed day by this device's clock, or nothing when there is no such day since 1970. */
export function readDay(
  typed: string,
  device: Pick<Device, 'utcOffsetMinsAt'>,
): number | undefined {
  const [, year, month, day] = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(typed.trim()) ?? [];
  if (!year || !month || !day) return undefined;
  const utc_noon = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12));
  // `Date` takes February 30 for a day in March.
  if (utc_noon.getUTCDate() !== Number(day) || utc_noon.getUTCMonth() !== Number(month) - 1) {
    return undefined;
  }
  const noon_ms = utc_noon.getTime() - device.utcOffsetMinsAt(utc_noon.getTime()) * MINUTE_MS;
  return noon_ms >= 0 ? noon_ms : undefined;
}
