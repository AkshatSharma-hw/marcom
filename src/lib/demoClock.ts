/**
 * The demo clock: what "today" is for the pack this page load runs.
 *
 * Each pack is written to an as-of date (`PACK_CLOCKS`). The first four packs share
 * 2026-08-13; a company's clock is the as-of date its own data set states. The clock is
 * resolved once, when this module loads, because the seed and every memoised selector
 * are built against it: a company switch reloads the page rather than moving the clock
 * under a live session.
 *
 * `TODAY`, `DEMO_NOW_ISO` and `DEMO_NOW_MS` in `src/data/selectors/campaignSelectors.ts`
 * are this value. The helpers below are how module logic writes a date: as a distance
 * from today, never as a literal, so a record sits the same distance from the as-of date
 * whichever pack is running.
 *
 * Every helper takes `today` last, defaulting to the demo clock, so a rule can be tested
 * against any clock without reloading modules.
 */

import { activeDemoPackId, PACK_CLOCKS, type DemoPackId } from './demoPack';

/** The as-of date a pack's data is written to. */
export function packClock(pack: DemoPackId): string {
  return PACK_CLOCKS[pack];
}

/** The demo's today for this page load: the active pack's as-of date. */
export const DEMO_TODAY: string = packClock(activeDemoPackId());

const DAY_MS = 86_400_000;

const startOf = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const toIso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const pad2 = (value: number): string => String(value).padStart(2, '0');

/** ISO date `days` after `from` (negative is earlier). */
export function daysAfter(from: string, days: number): string {
  return toIso(startOf(from) + days * DAY_MS);
}

/** ISO date `days` from today (negative is earlier). */
export function demoDate(days: number, today: string = DEMO_TODAY): string {
  return daysAfter(today, days);
}

/** ISO timestamp `days` from today at `hhmm` UTC. */
export function demoAt(days: number, hhmm = '09:00', today: string = DEMO_TODAY): string {
  return `${demoDate(days, today)}T${hhmm}:00Z`;
}

/** The Monday of today's week, `weeks` weeks on (negative is earlier). Weekly cadences run on Mondays. */
export function demoWeek(weeks: number, today: string = DEMO_TODAY): string {
  const day = new Date(startOf(today)).getUTCDay();
  return daysAfter(today, -((day + 6) % 7) + weeks * 7);
}

/** Day `day` of the month `months` months from today's month (negative is earlier). */
export function demoMonthDay(months: number, day: number, today: string = DEMO_TODAY): string {
  const [year, month] = today.split('-').map(Number);
  return toIso(Date.UTC(year, month - 1 + months, day));
}

/**
 * Day `day` of month `month` (1 to 12) in today's year, or `years` years from it. For
 * records tied to the fiscal year, which is the calendar year: the annual plan, a goal's
 * year, the budget round. They keep their place in the year on any clock.
 */
export function demoYearDate(month: number, day: number, years = 0, today: string = DEMO_TODAY): string {
  return `${Number(today.slice(0, 4)) + years}-${pad2(month)}-${pad2(day)}`;
}

/** First day of the quarter `quarters` quarters from today's quarter (negative is earlier). */
export function demoQuarterStart(quarters: number, today: string = DEMO_TODAY): string {
  const [year, month] = today.split('-').map(Number);
  const first = Math.floor((month - 1) / 3) * 3;
  return toIso(Date.UTC(year, first + quarters * 3, 1));
}

/** "Q3 2026" for any date in that quarter. */
export function quarterLabelOf(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  return `Q${Math.floor((month - 1) / 3) + 1} ${year}`;
}
