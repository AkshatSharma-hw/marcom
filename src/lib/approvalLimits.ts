/**
 * Testing report, priority 2 (re-approval and limits: R01, R02, R25, R26, R28, R33). The one
 * place an amount is checked before money is asked for, approved or changed, and the one
 * threshold above which a change waits on the CMO.
 *
 * Amounts here are held (USD, as every pack's seed is written, see src/lib/money.ts). A
 * refusal states them in the company's reporting currency through `fmtMoneyIn`, so Meridian
 * reads euros and no currency is named in code.
 *
 *  - `amountProblem`: a figure must be a finite number, above zero (or zero where allowed),
 *    no finer than a cent, no larger than the single-amount ceiling, and never below a floor
 *    such as money already spent.
 *  - `CMO_APPROVAL_THRESHOLD_USD`: above it a budget, or a change to one, is the CMO's to
 *    approve (FR-PP-10). Budget and planning read the same figure.
 *  - `REAPPROVAL_STATUS`: what an approved item reads while a change to it waits.
 */

import { currencySymbol, fmtMoneyIn, HELD_CURRENCY, heldToShown, shownToHeld } from "@/lib/money";

/** FR-PP-10. Above this a budget, or a change to an approved one, is approved by the CMO. */
export const CMO_APPROVAL_THRESHOLD_USD = 250_000;

/**
 * The largest single amount a request, a plan line, a campaign budget or a reforecast may
 * carry. Above it the figure is refused outright: no one approves a typing slip of a billion.
 */
export const AMOUNT_CEILING_USD = 10_000_000;

/** What an approved item reads while a change to its money or dates waits for approval. */
export const REAPPROVAL_STATUS = "Re-approval needed";

/** "€9,337,068". A held amount as the company reads it. */
export const heldText = (held: number): string => fmtMoneyIn(held, HELD_CURRENCY);

export interface AmountLimits {
  /** Allow exactly zero (a line that is not funded yet). */
  allowZero?: boolean;
  /** The amount may not fall below this, held: money already spent or committed. */
  floor?: number;
  /** What the floor is, for the refusal: "already spent or committed". */
  floorWhat?: string;
  /** Overrides the single-amount ceiling, held. */
  ceiling?: number;
}

/**
 * Why `held` cannot be accepted as an amount, or null. Every money field that asks for,
 * approves or changes a budget reads this one rule.
 */
export function amountProblem(held: number, limits: AmountLimits = {}): string | null {
  const { allowZero = false, floor, floorWhat = "already spent or committed", ceiling = AMOUNT_CEILING_USD } = limits;
  if (typeof held !== "number" || !Number.isFinite(held)) return "Enter the amount as a number.";
  if (allowZero ? held < 0 : held <= 0) return allowZero ? "Enter zero or more." : "Enter an amount above zero.";
  if (Math.abs(held * 100 - Math.round(held * 100)) > 1e-6) return "Enter the amount to the cent at most.";
  if (held > ceiling) return `No single amount above ${heldText(ceiling)} is accepted. Split it, or raise it with finance first.`;
  if (floor !== undefined && floor > 0 && held < floor) return `This is below the ${heldText(floor)} ${floorWhat}.`;
  return null;
}

/** Whether a budget of `held`, or a change that brings one to it, is the CMO's to approve. */
export const needsCmoApproval = (held: number): boolean => held > CMO_APPROVAL_THRESHOLD_USD;

/** A typed amount as held, to the cent: what a field stated in the company's currency stores. */
export const toCents = (value: number): number => Math.round(value * 100) / 100;

/* ------------------------------------------------------------------ */
/* Report N2: an amount field is typed in the currency the page shows  */
/* ------------------------------------------------------------------ */

/** A plain decimal: no exponent, no hex, no thousands separators. "0x10" and "1e15" are not amounts. */
const PLAIN_DECIMAL = /^\d+(\.\d+)?$/;

/** A held amount as an amount field shows it: in the company's currency, to the cent. */
export const shownAmountText = (held: number): string => String(toCents(heldToShown(held, HELD_CURRENCY)));

/**
 * What an amount field holds, as held money. Text left as it was shown keeps the held figure
 * exactly, so opening and saving a form changes nothing. Anything but a plain decimal is NaN.
 */
export function heldFromAmountText(text: string, original?: number): number {
  const value = text.trim();
  if (original !== undefined && value === shownAmountText(original)) return original;
  if (!PLAIN_DECIMAL.test(value)) return Number.NaN;
  return toCents(shownToHeld(Number(value), HELD_CURRENCY));
}

/** "Planned (€)": an amount field names the currency it is typed in. */
export const amountFieldLabel = (label: string): string => `${label} (${currencySymbol(HELD_CURRENCY)})`;

/**
 * A yyyy-mm-dd date that exists. JavaScript reads "2026-02-30" as 2 March, so a date is real
 * only when it reads back as itself.
 */
export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}
