/**
 * The Halvern pack's own clock.
 *
 * The data set is written as of 5 November 2026 (`PACK_CLOCKS.itservices`). Dates the
 * data set states are written as literals where they are used. Anything this pack
 * invents is written as a distance from this clock, through `d()` and `at()` below, so
 * it sits the same distance from the as-of date the data set gives.
 *
 * Not `packDate` / `packAt` from `../_shared`: those are anchored to the first four
 * packs' clock (2026-08-13). No wall clock is read here.
 */

import { PACK_CLOCKS } from '@/lib/demoPack';

/** The data set's as-of date. */
export const HALVERN_CLOCK: string = PACK_CLOCKS.itservices;

const DAY_MS = 86_400_000;
const CLOCK_MS = Date.parse(`${HALVERN_CLOCK}T00:00:00Z`);

/** ISO date `offset` days from the Halvern clock (negative is earlier). */
export function d(offset: number): string {
  return new Date(CLOCK_MS + offset * DAY_MS).toISOString().slice(0, 10);
}

/** ISO timestamp `offset` days from the Halvern clock at `hhmm` UTC. */
export function at(offset: number, hhmm = '09:00'): string {
  return `${d(offset)}T${hhmm}:00Z`;
}

/** ISO timestamp for a date the data set states, at `hhmm` UTC. */
export function on(isoDate: string, hhmm = '09:00'): string {
  return `${isoDate}T${hhmm}:00Z`;
}

/**
 * The ten Monday week starts the metric grid reports on, oldest first: 31 August to
 * 2 November 2026. The clock (a Thursday) falls inside the last of them.
 */
export const METRIC_WEEK_OFFSETS: readonly number[] = Object.freeze([
  -66, -59, -52, -45, -38, -31, -24, -17, -10, -3,
]);

/** Rollup timestamps for those weeks; the last week is partial, so it rolls up early. */
export const METRIC_ROLLUP_OFFSETS: readonly number[] = Object.freeze([
  -59, -52, -45, -38, -31, -24, -17, -10, -3, -1,
]);

/** Brand ids. The data set's BR-01 to BR-04 map to these in order. */
export const BRAND = Object.freeze({
  managed: 'BRD-001',
  cloud: 'BRD-002',
  secure: 'BRD-003',
  tidemark: 'BRD-004',
} as const);

export const ALL_BRANDS: readonly string[] = Object.freeze([
  BRAND.managed,
  BRAND.cloud,
  BRAND.secure,
  BRAND.tidemark,
]);

/** Region ids: one per market in the data set (DE, FR, NL, UK). */
export const REGION = Object.freeze({
  de: 'REG-DE',
  fr: 'REG-FR',
  nl: 'REG-NL',
  uk: 'REG-UK',
} as const);

export const ALL_REGIONS: readonly string[] = Object.freeze([REGION.de, REGION.fr, REGION.nl, REGION.uk]);
