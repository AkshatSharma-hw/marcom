/**
 * XC-006. One money rule for every figure, export and chart.
 *
 * The app holds money in USD (`HELD_CURRENCY`), as every pack's seed is written. Each
 * company reports in one currency: Meridian (the cpg pack) in EUR, the others in USD.
 * A held amount is shown in the reporting currency, converted at one rate, so in a
 * company that reports in EUR nothing reads in dollars. A brand that reports in its own
 * currency keeps it (that is the brand's choice, read from its profile); in Meridian
 * every brand reports in EUR.
 *
 * The currency and the rates are each company's own settings (`money` on its entry in
 * src/lib/demoPack.ts). Meridian's is the data set's 1.0710 USD per EUR, October 2026,
 * which replaced the illustrative 1.08 that routed moves just under its approval limit
 * to the CFO.
 */
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from "@/lib/demoPack";

/** The currency every amount is held in. */
export const HELD_CURRENCY = "USD";

/** The company's money settings, from its configuration (src/lib/demoPack.ts). */
const moneyOf = (pack: DemoPackId = activeDemoPackId()) => DEMO_PACKS[pack].money;

/** USD per one unit of `code`, at the company's rate. A currency with no rate counts as USD. */
export function usdPerUnit(code: string, pack?: DemoPackId): number {
  return code === HELD_CURRENCY ? 1 : moneyOf(pack).usdPerUnit[code] ?? 1;
}

/** The company's reporting currency. */
export function reportingCurrency(pack?: DemoPackId): string {
  return moneyOf(pack).reportingCurrency;
}

/** The currency a figure stated in `code` is shown in: a held (USD) figure reads in the reporting currency. */
export function shownCurrency(code: string): string {
  return code === HELD_CURRENCY ? reportingCurrency() : code;
}

/** A value stated in `code`, in the currency it is shown in. */
export function shownValue(value: number, code: string): number {
  const shown = shownCurrency(code);
  if (shown === code) return value;
  return (value * usdPerUnit(code)) / usdPerUnit(shown);
}

/** A held amount in the currency it is shown in for `code` (the brand's, or the company's). */
export function heldToShown(held: number, code: string): number {
  return held / usdPerUnit(shownCurrency(code));
}

/** An amount a person typed in the shown currency, as held. */
export function shownToHeld(typed: number, code: string): number {
  return typed * usdPerUnit(shownCurrency(code));
}

const localeOf = (code: string): string => (code === "EUR" ? "en-GB" : "en-US");

/**
 * The one money formatter. `value` is stated in `code`; a held USD figure in a company
 * that reports in EUR is converted and reads "€3,876,751". Whole units by default;
 * negatives in EUR read "−€12,963".
 */
export function fmtMoneyIn(value: number, code: string, options: Intl.NumberFormatOptions = {}): string {
  const shown = shownCurrency(code);
  const text = new Intl.NumberFormat(localeOf(shown), {
    style: "currency",
    currency: shown,
    maximumFractionDigits: 0,
    ...options,
  }).format(shownValue(value, code));
  return shown === "EUR" ? text.replace(/^-/, "−") : text;
}

/**
 * Report R05, R64. A shelf or list price the data states in its market's own currency
 * ("₹199.00", "£6.99", "R$89.90", "$6.49"), read as stated and never converted: a price
 * list is set per market, so a US price is a dollar price even in a company that reports
 * in euros. Two decimals, as prices are written.
 */
export function fmtStatedPrice(value: number, code: string): string {
  return new Intl.NumberFormat(localeOf(code), { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

/**
 * The symbol a figure stated in `code` reads with, for a column heading such as
 * "Committed (€)". A held figure reads in the reporting currency, so this follows the
 * company's configuration.
 */
export function currencySymbol(code: string = HELD_CURRENCY): string {
  const shown = shownCurrency(code);
  const part = new Intl.NumberFormat(localeOf(shown), { style: "currency", currency: shown })
    .formatToParts(0)
    .find((p) => p.type === "currency");
  return part?.value ?? shown;
}

/** Whether amounts are converted for display, so a "converted at" hint has nothing to add. */
export const convertsForDisplay = (): boolean => reportingCurrency() !== HELD_CURRENCY;

/**
 * A value stated in `code`, in the company's reporting currency. A column that lists
 * several brands' money needs one currency to sum and to head it.
 */
export function inReportingCurrency(value: number, code: string = HELD_CURRENCY): number {
  const to = reportingCurrency();
  return code === to ? value : (value * usdPerUnit(code)) / usdPerUnit(to);
}

/** XC-006. A CSV money heading names the currency its numbers are in: "Amount (EUR)". */
export function csvMoneyLabel(label: string): string {
  return `${label} (${reportingCurrency()})`;
}

/**
 * XC-006. A CSV money cell: a plain number in the reporting currency, whole units unless
 * `digits` says otherwise ("832000" under "Amount (EUR)"). A cell that is not a number
 * (a mask, an empty cell) is left as it is.
 */
export function csvMoney(value: number | string, code: string = HELD_CURRENCY, digits = 0): number | string {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(inReportingCurrency(value, code) * factor) / factor;
}

/** XC-006. What a list column says about its CSV: its heading, its cell, and for money the currency the cell is stated in. */
export interface CsvColumn<T> {
  label: string;
  csv?: (row: T) => string | number;
  /** For a money column: the currency its `csv` numbers are stated in (held money is USD), for each row. */
  money?: string | ((row: T) => string);
  /** Decimals a money cell keeps in the export, for a price per unit such as a CPM bid. */
  moneyDigits?: number;
}

/**
 * XC-006. A list column's CSV heading and cell. A money column exports a plain number in the
 * reporting currency under a heading that names it ("Budget (EUR)"); a mask stays a mask.
 */
export function csvCell<T>(column: CsvColumn<T>, row: T): [string, string | number] {
  const value = column.csv ? column.csv(row) : "";
  if (!column.money) return [column.label, value];
  const code = typeof column.money === "function" ? column.money(row) : column.money;
  return [csvMoneyLabel(column.label), csvMoney(value, code, column.moneyDigits)];
}

/**
 * XC-006. Whether a KPI or figure unit is a currency code ("USD", "EUR"), so it is
 * formatted as money in the currency it is stated in rather than printed after the number.
 */
export function isMoneyUnit(unit: string | undefined): unit is string {
  if (!unit) return false;
  return unit === HELD_CURRENCY || unit === reportingCurrency() || unit in moneyOf().usdPerUnit;
}
