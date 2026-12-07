/** Shared display formatters — every page renders numbers through these. */

import { DEMO_PACKS, activeDemoPackId, type MoneyShortForm } from "@/lib/demoPack";
import { HELD_CURRENCY, fmtMoneyIn, shownCurrency, shownValue } from "@/lib/money";

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** A held amount in the company's reporting currency: '$120,000', or '€112,045' at Meridian (XC-006). */
export function fmtCurrency(value: number): string {
  return fmtMoneyIn(value, HELD_CURRENCY);
}

/** The platform's short form, from the UI guidelines ("$71.23M", "$260.8K"). */
const PLATFORM_SHORT_FORM: MoneyShortForm = { millionDigits: 2, thousandDigits: 1, thousandFrom: 1e4 };

/** Largest unit first. `from` is where the unit starts being used. The company's money settings set the decimals. */
function shortSteps(): { unit: number; suffix: string; digits: number; from: number }[] {
  const form = DEMO_PACKS[activeDemoPackId()].money.shortForm ?? PLATFORM_SHORT_FORM;
  return [
    { unit: 1e9, suffix: "B", digits: form.millionDigits, from: 1e9 },
    { unit: 1e6, suffix: "M", digits: form.millionDigits, from: 1e6 },
    { unit: 1e3, suffix: "K", digits: form.thousandDigits, from: form.thousandFrom },
  ];
}

/**
 * A headline amount in the company's short form: the platform's '$4.15M', '$727.6K',
 * '$9,500', or at Meridian '€51.9M', '€486K', '€90' (XC-006).
 *
 * For the large value on a tile, where the guidelines ask for the short form
 * and a seven-figure amount does not fit a tile at laptop widths. Tables, forms
 * and anything a person reconciles against keep `fmtCurrency`: there the exact
 * figure is the point. Below the thousands step the full amount is already short.
 */
export function fmtCurrencyShort(heldOrStated: number, stated = HELD_CURRENCY): string {
  /* A held figure reads in the reporting currency (XC-006). */
  const code = shownCurrency(stated);
  const value = shownValue(heldOrStated, stated);
  const size = Math.abs(value);
  const steps = shortSteps();
  const fits = steps.findIndex((s) => size >= s.from);
  if (fits === -1) {
    return fmtMoneyIn(value, code);
  }
  // 999,960 rounds to "1,000.0K": when rounding fills the unit, use the next one up.
  let index = fits;
  const rounded = (i: number) => Number((size / steps[i].unit).toFixed(steps[i].digits));
  while (index > 0 && rounded(index) >= 1000) index -= 1;
  const step = steps[index];
  const scaled = fmtMoneyIn(value / step.unit, code, { minimumFractionDigits: 0, maximumFractionDigits: step.digits });
  return `${scaled}${step.suffix}`;
}

/**
 * XC-006. A value whose unit is a currency code (a KPI in "EUR", or "USD" for held money),
 * in the currency it is shown in. A small amount keeps its cents ("€9.5" basket value); a
 * larger one reads whole, or in the short form on a tile.
 */
export function fmtUnitMoney(value: number, unit: string, short = false): string {
  if (Math.abs(shownValue(value, unit)) < 100) {
    return fmtMoneyIn(value, unit, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  return short ? fmtCurrencyShort(value, unit) : fmtMoneyIn(value, unit);
}

/**
 * '3 communications' / '1 communication'.
 *
 * For free-text nouns. `countLabel` in lib/entityNouns does the same job when
 * the noun is an entity name; this is for the rest — segments, activities,
 * steps — which were being written as `${n.length} things` and read as
 * "1 communications" on any record that had exactly one.
 *
 * `many` defaults to the -s form; pass it for anything irregular.
 */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Largest unit first, with the decimals each shows (XC-006's short form). */
const COUNT_STEPS = [
  { unit: 1e9, suffix: "B", digits: 1 },
  { unit: 1e6, suffix: "M", digits: 1 },
  { unit: 1e3, suffix: "K", digits: 0 },
] as const;

/**
 * A count in the tiles' short form, XC-006's money format without the currency:
 * one decimal from a million ('18.0M', '8.4M'), none from a thousand ('486K'),
 * the whole number below that ('90').
 */
export function fmtCountShort(value: number): string {
  const sign = value < 0 ? "−" : "";
  const size = Math.abs(value);
  let index = COUNT_STEPS.findIndex((s) => size >= s.unit);
  if (index === -1) return `${sign}${Math.round(size)}`;
  // 999,600 rounds to "1000K": when rounding fills the unit, use the next one up.
  const rounded = (i: number) => Number((size / COUNT_STEPS[i].unit).toFixed(COUNT_STEPS[i].digits));
  while (index > 0 && rounded(index) >= 1000) index -= 1;
  const step = COUNT_STEPS[index];
  return `${sign}${(size / step.unit).toFixed(step.digits)}${step.suffix}`;
}

/** '1.2M' */
export function fmtCompact(value: number): string {
  return compact.format(value);
}

/** '73%' from a 0–1 fraction. */
export function fmtPct(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

/** 'Aug 13, 2026' from an ISO date or timestamp. */
export function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** 'Aug 13, 2026, 11:55' — UTC, so a run reads the same everywhere. */
export function fmtStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

/** 'Aug 13' — short form for tight table cells. */
export function fmtDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
