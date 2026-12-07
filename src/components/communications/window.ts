/**
 * The calendar window a set of dates is drawn in: whole months, from the month
 * of the earliest date to the month of the latest. Whole months keep the axis
 * labels on month boundaries and leave room either side of a single date.
 */

import { DEFAULT_LOCALE } from "@/lib/i18n";

export interface DateWindow {
  start: string;
  end: string;
}

export function monthWindow(dates: readonly (string | undefined)[]): DateWindow | null {
  const sorted = dates
    .filter((d): d is string => Boolean(d))
    .map((d) => d.slice(0, 10))
    .sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE));
  if (sorted.length === 0) return null;
  const last = sorted[sorted.length - 1];
  const lastDay = new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0));
  return { start: `${sorted[0].slice(0, 7)}-01`, end: lastDay.toISOString().slice(0, 10) };
}
