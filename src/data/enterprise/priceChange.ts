/**
 * Report R05 and R64. The one price, pack and SKU change record, for every page that
 * changes a price: the marketplace catalogue on /commerce and the 2026 price list on
 * /company-data. Pure, so each page and its tests ask the same rule.
 *
 *  - A price has a band per SKU: its list price (or, with none, the price it was seeded
 *    with) plus or minus `PRICE_BAND_PCT`. A price outside the band, or a step from the
 *    current price above `PRICE_STEP_PCT`, waits for the VP of Brand (the organizational
 *    structure: "Claims and pricing go to the VP of Brand"). The CMO decides one the VP of
 *    Brand raised, and nobody decides their own.
 *  - A price below a quarter of the band's middle or above four times it is not a price
 *    for that SKU (EUR 0.01, 999,999,999) and is refused outright, so it cannot even wait.
 *  - A list price, pack or SKU change on the price list always waits for a decision: it is
 *    the price every retailer is invoiced at.
 *  - Every change, applied at once or decided, is a record: who, what, from, to, why and
 *    who decided, which is the history each page shows and the audit trail logs.
 */

import { getCompanyDataset } from '@/data/companies';
import { DATASET_BRAND_KEYS } from '@/data/seed/packs/cpg/base';
import type { AppRole, Notification } from '@/data/types';
import { MIN_REASON_LENGTH } from '@/lib/decisionConfirm';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { DemoPackId } from '@/lib/demoPack';
import { fmtStatedPrice } from '@/lib/money';
import { orgRoleHas } from '@/lib/orgRoles';
import { OWN_DECISION_REFUSAL, isOwnDecision } from './orgApproval';

export const PRICE_CHANGE_COLLECTION = 'pricing.changes';
/** The data set's price list table, where a list price, pack or SKU change lands. */
export const PRICE_LIST_TABLE_ID = 'sales-price-list-2026';

/** Either side of the band's middle a price may sit without a decision. */
export const PRICE_BAND_PCT = 15;
/** A step from the current price above this waits for a decision, even inside the band. */
export const PRICE_STEP_PCT = 10;
/** Below this share of the band's middle, or above `PRICE_CEILING_SHARE` of it, is refused. */
export const PRICE_FLOOR_SHARE = 0.25;
export const PRICE_CEILING_SHARE = 4;

export type PriceChangeWhere = 'Marketplace catalogue' | 'Price list';
export type PriceChangeField = 'price' | 'pack' | 'sku';
/** Applied: inside the band and the step, so it took effect at once and is kept as history. */
export type PriceChangeStatus = 'Applied' | 'Waiting' | 'Approved' | 'Rejected';

export const FIELD_LABEL: Readonly<Record<PriceChangeField, string>> = { price: 'Price', pack: 'Pack', sku: 'SKU' };

export interface PriceChange {
  id: string;
  where: PriceChangeWhere;
  /** The catalogue item id, or the price list's SKU code. */
  recordId: string;
  sku: string;
  brandId: string;
  field: PriceChangeField;
  from: string | number | null;
  to: string | number;
  /** The currency a price is stated in. Empty for a pack or SKU change. */
  currency: string;
  reason: string;
  /** Why it waits, in the decider's words: "Outside the band ₹169.15 to ₹228.85". */
  waitsBecause?: string;
  raisedBy: string;
  raisedAt: string;
  status: PriceChangeStatus;
  /** The role it is routed to while it waits. */
  routedRole?: string;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

/* ------------------------------------------------------------------ */
/* Who                                                                 */
/* ------------------------------------------------------------------ */

/** The VP of Brand decides pricing; the CMO decides what the VP of Brand raised. */
export const PRICE_DECIDER_ROLE = 'VP of Brand';
export const PRICE_DECIDER_ROLES: readonly string[] = [PRICE_DECIDER_ROLE, 'CMO'];

/** Whether a role decides price changes at all (the matrix's approve cell). */
export const canDecidePriceChange = (role: string): boolean => PRICE_DECIDER_ROLES.includes(role);

/**
 * Who raises a list price, pack or SKU change: the roles the structure gives create on the
 * price list, the VP of Brand on its brands. A Brand Manager's pricing goes to the VP of
 * Brand (its row's limit); Company data is every brand's, so a one-brand role does not open it.
 */
export const canRaisePriceChange = (role: string): boolean => orgRoleHas(role, 'companydata', 'C');

/** The role a change waits on: the VP of Brand, or the CMO for the VP of Brand's own change. */
export const routedRoleFor = (raiserRole: string): string => (raiserRole === PRICE_DECIDER_ROLE ? 'CMO' : PRICE_DECIDER_ROLE);

/** Why this person may not raise a change on this brand, or null. */
export function raiseRefusal(role: string, heldBrandIds: readonly string[], brandId: string): string | null {
  if (!canRaisePriceChange(role)) return 'Pricing goes to the VP of Brand, who raises a price, pack or SKU change on the price list.';
  return heldBrandIds.includes(brandId) ? null : 'This brand is not assigned to you, so its prices are not yours to change.';
}

/** Why this person may not decide this change, or null. Nobody decides their own. */
export function priceDecisionRefusal(change: Pick<PriceChange, 'status' | 'raisedBy'>, actor: { id: string; role: string }): string | null {
  if (change.status !== 'Waiting') return 'This change has already been decided.';
  if (!canDecidePriceChange(actor.role)) return 'A price change is decided by the VP of Brand, or by the CMO.';
  return isOwnDecision(actor.id, change.raisedBy) ? OWN_DECISION_REFUSAL : null;
}

/* ------------------------------------------------------------------ */
/* The band                                                            */
/* ------------------------------------------------------------------ */

export interface PriceBand {
  /** The band's middle: the list price, else the price the SKU was seeded with. */
  reference: number;
  min: number;
  max: number;
  /** Below or above these the value is not a price for this SKU. */
  floor: number;
  ceiling: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function priceBand(reference: number): PriceBand {
  return {
    reference,
    min: round2(reference * (1 - PRICE_BAND_PCT / 100)),
    max: round2(reference * (1 + PRICE_BAND_PCT / 100)),
    floor: round2(reference * PRICE_FLOOR_SHARE),
    ceiling: round2(reference * PRICE_CEILING_SHARE),
  };
}

export const bandText = (band: PriceBand, currency: string): string =>
  `${fmtStatedPrice(band.min, currency)} to ${fmtStatedPrice(band.max, currency)}`;

export type PriceVerdict =
  | { ok: false; error: string }
  | { ok: true; value: number; waitsBecause: string | null };

/**
 * A typed price against its SKU's band and current price: refused (not a number, not a
 * price for this SKU), applied at once, or waiting for a decision and why.
 */
export function priceVerdict(input: { text: string; current: number | null; reference: number | null; currency: string }): PriceVerdict {
  const text = input.text.trim().replace(/,/g, '');
  if (text === '') return { ok: false, error: 'Enter a price.' };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, error: 'Enter a price above zero, with at most two decimals.' };
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: 'Enter a price above zero.' };
  const reference = input.reference ?? input.current;
  if (reference === null || reference <= 0) {
    /* No list price and no price yet: nothing to measure it against, so a person decides it. */
    return { ok: true, value, waitsBecause: 'This SKU has no list price to measure a price against.' };
  }
  const band = priceBand(reference);
  if (value < band.floor || value > band.ceiling) {
    return {
      ok: false,
      error: `${fmtStatedPrice(value, input.currency)} is not a price for this SKU. Its band is ${bandText(band, input.currency)}; a price below ${fmtStatedPrice(band.floor, input.currency)} or above ${fmtStatedPrice(band.ceiling, input.currency)} is refused.`,
    };
  }
  if (value < band.min || value > band.max) {
    return { ok: true, value, waitsBecause: `Outside the band ${bandText(band, input.currency)}.` };
  }
  if (input.current !== null && input.current > 0) {
    const stepPct = (Math.abs(value - input.current) / input.current) * 100;
    if (stepPct > PRICE_STEP_PCT) {
      return { ok: true, value, waitsBecause: `A ${stepPct.toFixed(1)}% change from ${fmtStatedPrice(input.current, input.currency)}, above the ${PRICE_STEP_PCT}% a change may make without a decision.` };
    }
  }
  return { ok: true, value, waitsBecause: null };
}

/** A pack as written on the price list: "1 L", "750 ml", "25-count tea bag box". */
export function packProblem(text: string, current: string | null): string | null {
  const pack = text.trim();
  if (pack === '') return 'Enter the pack, such as "1 L" or "750 ml".';
  if (pack.length > 40) return 'Keep the pack to 40 characters.';
  if (!/\d/.test(pack)) return 'A pack names its size, such as "1 L" or "750 ml".';
  return pack === current ? 'That is the pack already listed.' : null;
}

/** A SKU code as the data set writes them: "SKU-BW-GB-1L5". Unique on the list. */
export function skuProblem(text: string, current: string, taken: readonly string[]): string | null {
  const sku = text.trim().toUpperCase();
  if (!/^SKU(-[A-Z0-9]+){3}$/.test(sku)) return 'Write the SKU as the list does: SKU-<brand>-<market>-<pack>, such as SKU-BW-GB-2L.';
  if (sku === current) return 'That is the SKU already listed.';
  return taken.includes(sku) ? `${sku} is already on the price list.` : null;
}

export const reasonProblem = (reason: string): string | null =>
  reason.trim().length < MIN_REASON_LENGTH ? `Give a reason of at least ${MIN_REASON_LENGTH} characters. The decider and the audit trail read it.` : null;

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

/** The change waiting on one record and field, if any: a second one is refused while it waits. */
export const waitingChangeOn = (changes: readonly PriceChange[], where: PriceChangeWhere, recordId: string): PriceChange | undefined =>
  changes.find((c) => c.status === 'Waiting' && c.where === where && c.recordId === recordId);

/** A record's history, newest first. */
export const historyOf = (changes: readonly PriceChange[], where: PriceChangeWhere, recordId?: string): PriceChange[] =>
  changes
    .filter((c) => c.where === where && (recordId === undefined || c.recordId === recordId))
    .sort((a, b) => (b.decidedAt ?? b.raisedAt).localeCompare(a.decidedAt ?? a.raisedAt, DEFAULT_LOCALE) || b.id.localeCompare(a.id, DEFAULT_LOCALE));

export type PriceOutcome = { ok: true; patch: Partial<PriceChange> } | { ok: false; error: string };

export function decidePriceChange(
  change: Pick<PriceChange, 'status' | 'raisedBy'>,
  decision: 'Approved' | 'Rejected',
  actor: { id: string; role: string },
  note: string,
  at: string,
): PriceOutcome {
  const refused = priceDecisionRefusal(change, actor);
  if (refused) return { ok: false, error: refused };
  if (decision === 'Rejected' && note.trim().length < MIN_REASON_LENGTH) {
    return { ok: false, error: `Say why it is rejected, in at least ${MIN_REASON_LENGTH} characters.` };
  }
  return { ok: true, patch: { status: decision, decidedBy: actor.id, decidedAt: at, ...(note.trim() ? { note: note.trim() } : {}) } };
}

/** A change's value as people read it: a price in its currency, a pack or SKU as written. */
export function changeValueText(value: string | number | null, change: Pick<PriceChange, 'field' | 'currency'>): string {
  if (value === null || value === '') return 'none';
  return change.field === 'price' && typeof value === 'number' ? fmtStatedPrice(value, change.currency) : String(value);
}

/** "SKU-BW-GB-1L list price £6.99 → £7.49" */
export function changeSummary(change: Pick<PriceChange, 'sku' | 'field' | 'from' | 'to' | 'currency' | 'where'>): string {
  const what = change.field === 'price' ? (change.where === 'Price list' ? 'list price' : 'marketplace price') : change.field === 'pack' ? 'pack' : 'SKU code';
  return `${change.sku} ${what} ${changeValueText(change.from, change)} → ${changeValueText(change.to, change)}`;
}

/* ------------------------------------------------------------------ */
/* Notices                                                             */
/* ------------------------------------------------------------------ */

export const PRICE_NOTICE_PREFIX = 'NTF-PRC-';
/** A catalogue change opens the catalogue; a price list change, the Sales tab of Company data. */
export const priceNoticeOpensCatalogue = (id: string): boolean => id.startsWith(`${PRICE_NOTICE_PREFIX}CAT-`);

const noticeId = (change: Pick<PriceChange, 'id' | 'where'>, step: string, recipient: string): string =>
  `${PRICE_NOTICE_PREFIX}${change.where === 'Marketplace catalogue' ? 'CAT' : 'PL'}-${step}-${change.id}-${recipient}`;

const bell = (id: string, to: string, change: Pick<PriceChange, 'id'>, message: string, at: string): Notification => ({
  id, recipientStakeholderId: to, notifKind: 'assignment', subjectEntity: 'Policy', subjectId: change.id, message,
  read: false, at, createdAt: at, updatedAt: at,
});

/** The deciders hear a change waits on them; the raiser never hears of their own. */
export function priceAskNotices(
  change: PriceChange,
  people: readonly { id: string; role: string; name: string }[],
  at: string,
): Notification[] {
  const raiser = people.find((p) => p.id === change.raisedBy)?.name ?? change.raisedBy;
  return people
    .filter((p) => p.role === change.routedRole && p.id !== change.raisedBy)
    .map((p) => bell(noticeId(change, 'ASK', p.id), p.id, change, `${change.id} waits on you: ${changeSummary(change)}, raised by ${raiser}.`, at));
}

/** The raiser hears the decision, with the reason on a rejection. */
export function priceDecidedNotices(change: PriceChange, deciderName: string, at: string): Notification[] {
  if (!change.decidedBy || change.decidedBy === change.raisedBy) return [];
  const why = change.status === 'Rejected' && change.note ? ` Reason: ${change.note}` : '';
  return [bell(noticeId(change, 'DEC', change.raisedBy), change.raisedBy, change, `${change.id} ${change.status.toLowerCase()} by ${deciderName}: ${changeSummary(change)}.${why}`, at)];
}

/* ------------------------------------------------------------------ */
/* The price list                                                      */
/* ------------------------------------------------------------------ */

export interface PriceListRow {
  skuCode: string;
  /** The app's brand id, mapped from the data set's ("BW-001" is Brightwash, BRD-004). */
  brandId: string;
  marketCode: string;
  pack: string;
  listPriceLocal: number;
  currency: string;
}

type CellRow = Readonly<Record<string, string | number | boolean | null>>;

const appBrandOf = (datasetBrand: string): string =>
  Object.entries(DATASET_BRAND_KEYS).find(([, key]) => key === datasetBrand)?.[0] ?? datasetBrand;

/** The data set's price list as typed rows. Empty where the company has none. */
export function priceListOf(pack: DemoPackId): PriceListRow[] {
  const table = getCompanyDataset(pack)?.departments.flatMap((d) => d.tables).find((t) => t.id === PRICE_LIST_TABLE_ID);
  return (table?.rows ?? []).map((row: CellRow) => ({
    skuCode: String(row.skuCode),
    brandId: appBrandOf(String(row.brandId)),
    marketCode: String(row.marketCode),
    pack: String(row.pack),
    listPriceLocal: Number(row.listPriceLocal),
    currency: String(row.currency),
  }));
}

/** One SKU's list price and currency, for the marketplace band. */
export function listPriceOf(pack: DemoPackId, sku: string): { price: number; currency: string } | null {
  const row = priceListOf(pack).find((r) => r.skuCode === sku);
  return row && Number.isFinite(row.listPriceLocal) ? { price: row.listPriceLocal, currency: row.currency } : null;
}

const FIELD_COLUMN: Readonly<Record<PriceChangeField, 'listPriceLocal' | 'pack' | 'skuCode'>> = {
  price: 'listPriceLocal', pack: 'pack', sku: 'skuCode',
};

/**
 * The price list as it stands: each approved change laid over the data set's row, oldest
 * first, so a later change wins. A SKU change keeps the row and renames it, and any
 * change after it is keyed by the new code.
 */
export function priceListWithChanges<R extends CellRow>(rows: readonly R[], changes: readonly PriceChange[]): R[] {
  const approved = changes
    .filter((c) => c.where === 'Price list' && c.status === 'Approved')
    .sort((a, b) => (a.decidedAt ?? '').localeCompare(b.decidedAt ?? '', DEFAULT_LOCALE) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
  return rows.map((row) => {
    let current: Record<string, string | number | boolean | null> = { ...row };
    for (const change of approved) {
      if (change.recordId !== current.skuCode) continue;
      current = { ...current, [FIELD_COLUMN[change.field]]: change.to };
    }
    return current as R;
  });
}

/** A brand's raisers and deciders are told by name; this keeps a role on the type for routing. */
export type PricePerson = { id: string; role: AppRole; name: string };
