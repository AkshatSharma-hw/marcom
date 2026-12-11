/**
 * X1 Data Governance, Privacy and Consent (FR-X1.01 to FR-X1.06, SC-12).
 *
 * The consent records and the one consent rule live in `customerData.ts`; nothing
 * here decides consent for itself. This file adds what only this module reads:
 * data subject requests, preference changes, retention, the seeded enforcement
 * history, and every rule the page applies. The page holds state and calls these.
 *
 * Writes are returned as data (`ConsentWrites`, `ErasureWrites`) rather than made
 * here, so a test can prove a rule without mounting anything.
 *
 * The demo clock never moves, so anything that needs time to pass runs on
 * `privacyClock(dayOffset)` or an explicit simulate control, and says so on screen.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import {
  CONSENT_CAPTURE_SOURCES,
  CONSENT_CHANNELS,
  CONSENT_REGRANT_SOURCES,
  DATA_COLLECTIONS,
  MARKET_RULES,
  canSeePii,
  consentDecision,
  filterByConsent,
  getCustomerDataSeed,
  isValidConsent,
  maskEmail,
  maskPhone,
  type BrandRelationship,
  type ConsentChannel,
  type ConsentDecision,
  type ConsentNotice,
  type ConsentQuery,
  type ConsentRecord,
  type ConsentStatus,
  type CustomerDataSeed,
  type EnforcementLogEntry,
  type Individual,
} from './customerData';
import type { GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';

export const PRIVACY_COLLECTIONS = {
  requests: 'privacy.requests',
  preferenceChanges: 'privacy.preferenceChanges',
  retentionRecords: 'privacy.retentionRecords',
  retentionRuns: 'privacy.retentionRuns',
} as const;

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's privacy roles have no AppRole of their own, so they map to the nearest. */
export const DPO_ROLE: AppRole = 'Legal/Compliance Reviewer';
export const PRIVACY_COUNSEL_ROLE: AppRole = 'Legal/Compliance Reviewer';
export const MARKETING_OPS_ROLE: AppRole = 'Campaign Manager';
export const SECURITY_ROLE: AppRole = 'Platform Admin';

export function canCaptureConsent(role: AppRole): boolean {
  return role === DPO_ROLE || role === MARKETING_OPS_ROLE;
}

export function canLogRequest(role: AppRole): boolean {
  return role === DPO_ROLE || role === MARKETING_OPS_ROLE;
}

/** Closing a request can erase a person, so it stays with the DPO alone. */
export function canCloseRequest(role: AppRole): boolean {
  return role === DPO_ROLE;
}

/**
 * PRIV-002. A retention run deletes consumer records for good, so it stays with the
 * DPO alone. Marketing ops and the Platform Admin read the run log only (XC-020).
 */
export function canRunRetention(role: AppRole): boolean {
  return role === DPO_ROLE;
}

/** PRIV-002. Who holds the run when the button is not this person's. */
export function retentionOwnerLine(stakeholders: readonly Pick<Stakeholder, 'name' | 'role'>[]): string {
  const dpo = stakeholders.find((s) => s.role === DPO_ROLE);
  return `Retention runs are started by ${dpo?.name ?? DPO_ROLE}`;
}

/* ------------------------------------------------------------------ */
/* Clock, dates and scope                                              */
/* ------------------------------------------------------------------ */

export interface PrivacyClock {
  nowMs: number;
  nowIso: string;
  today: string;
  dayOffset: number;
}

/** The demo clock, moved on by the simulate control. Offset 0 is the demo's today. */
export function privacyClock(dayOffset = 0): PrivacyClock {
  const nowMs = DEMO_NOW_MS + dayOffset * DAY_MS;
  const nowIso = new Date(nowMs).toISOString().replace('.000Z', 'Z');
  return { nowMs, nowIso, today: nowIso.slice(0, 10), dayOffset };
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** A date lasts to its final second, matching the demo clock's end-of-day instant. */
function endOfDay(iso: string): number {
  return Date.parse(`${iso}T23:59:59Z`);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function fmtPct1(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

const pctOf = (part: number, whole: number): number => (whole === 0 ? 0 : (part / whole) * 100);

export interface PrivacyScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** Brands carry no unit of their own, so a brand belongs to the unit running most of its campaigns. */
function unitOfBrand(db: Pick<SeedDB, 'campaigns'>, brandId: string): string | undefined {
  const counts = new Map<string, number>();
  for (const campaign of db.campaigns) {
    if (campaign.brandId !== brandId) continue;
    counts.set(campaign.businessUnitId, (counts.get(campaign.businessUnitId) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function scopedBrandIds(scope: PrivacyScope, db: Pick<SeedDB, 'brands' | 'campaigns'>): string[] {
  return db.brands
    .filter((b) => !scope.brandId || b.id === scope.brandId)
    .filter((b) => !scope.businessUnitId || unitOfBrand(db, b.id) === scope.businessUnitId)
    .map((b) => b.id);
}

export function scopedMarketIds(scope: PrivacyScope, db: Pick<SeedDB, 'regions'>): string[] {
  return db.regions.filter((r) => !scope.regionId || r.id === scope.regionId).map((r) => r.id);
}

/** Every list filters through this. A record with no market passes the market test. */
export function inScope(
  row: { brandId: string; market?: string },
  brandIds: readonly string[],
  marketIds: readonly string[],
): boolean {
  return brandIds.includes(row.brandId) && (row.market === undefined || marketIds.includes(row.market));
}

export function peopleInScope(
  individuals: readonly Individual[],
  relationships: readonly BrandRelationship[],
  brandIds: readonly string[],
  marketIds: readonly string[],
): Individual[] {
  const linked = new Set(relationships.filter((r) => brandIds.includes(r.brandId)).map((r) => r.individualId));
  return individuals.filter((p) => linked.has(p.id) && marketIds.includes(p.regionId) && !p.anonymised);
}

/* ------------------------------------------------------------------ */
/* People and masking                                                  */
/* ------------------------------------------------------------------ */

export const ANONYMISED_LABEL = 'Anonymised person';

export function personName(person: Individual | undefined): string {
  if (!person) return 'Unknown person';
  return person.anonymised ? ANONYMISED_LABEL : person.name;
}

export interface MaskableValue {
  text: string;
  masked: boolean;
}

/** FR-X4.04: the masked string is the only one that leaves this function for a restricted role. */
export function emailOf(person: Individual | undefined, role: AppRole): MaskableValue {
  if (!person?.email) return { text: '', masked: false };
  return canSeePii(role) ? { text: person.email, masked: false } : { text: maskEmail(person.email), masked: true };
}

export function phoneOf(person: Individual | undefined, role: AppRole): MaskableValue {
  if (!person?.phone) return { text: '', masked: false };
  return canSeePii(role) ? { text: person.phone, masked: false } : { text: maskPhone(person.phone), masked: true };
}

/* ------------------------------------------------------------------ */
/* FR-X1.01 Consent register                                           */
/* ------------------------------------------------------------------ */

export type ConsentState = 'Valid' | 'Not valid' | 'Withdrawn' | 'Not given';

/** A grant with no source fails `isValidConsent`, so it reads as not valid here too. */
export function consentState(record: Pick<ConsentRecord, 'status' | 'source'>): ConsentState {
  if (isValidConsent(record)) return 'Valid';
  return record.status === 'Granted' ? 'Not valid' : record.status;
}

/** The records a decision reads. Coverage, the gate and the report all take this. */
export interface ConsentInput {
  individuals: readonly Individual[];
  relationships: readonly BrandRelationship[];
  consent: readonly ConsentRecord[];
  notices: readonly ConsentNotice[];
}

const decide = (query: ConsentQuery, input: ConsentInput): ConsentDecision =>
  consentDecision(query, input.consent, input.notices, input.relationships);

const contactRelationship = (
  individualId: string,
  brandId: string,
  relationships: readonly BrandRelationship[],
): BrandRelationship | undefined =>
  relationships.find((r) => r.individualId === individualId && r.brandId === brandId && r.kind === 'account-contact');

/** SC-12: a B2B contact follows the market's rule, and an individual opts in. */
export function consentBasis(
  record: Pick<ConsentRecord, 'individualId' | 'brandId' | 'market'>,
  relationships: readonly BrandRelationship[],
  names: { accountName: (id: string) => string; marketName: (id: string) => string },
): string {
  const contact = contactRelationship(record.individualId, record.brandId, relationships);
  if (!contact) return 'Individual opt-in';
  const rule = MARKET_RULES[record.market] ?? 'opt-in';
  const account = contact.accountId ? names.accountName(contact.accountId) : 'an account';
  return `Contact at ${account}, ${names.marketName(record.market)} rule: ${rule}`;
}

export interface RegisterRow {
  id: string;
  record: ConsentRecord;
  person: string;
  contact: MaskableValue;
  brand: string;
  market: string;
  state: ConsentState;
  gate: ConsentDecision;
  notice: string;
  basis: string;
  persona: string;
}

export interface RegisterNames {
  brandName: (id: string) => string;
  marketName: (id: string) => string;
  accountName: (id: string) => string;
  personaName: (id: string) => string;
}

export function registerRows(
  records: readonly ConsentRecord[],
  input: ConsentInput,
  names: RegisterNames,
  role: AppRole,
): RegisterRow[] {
  const people = new Map(input.individuals.map((p) => [p.id, p]));
  return records
    .map((record) => {
      const person = people.get(record.individualId);
      const notice = input.notices.find((n) => n.id === record.noticeId);
      const persona = input.relationships.find(
        (r) => r.individualId === record.individualId && r.brandId === record.brandId,
      )?.personaId;
      return {
        id: record.id,
        record,
        person: personName(person),
        contact: emailOf(person, role),
        brand: names.brandName(record.brandId),
        market: names.marketName(record.market),
        state: consentState(record),
        gate: decide(
          { individualId: record.individualId, brandId: record.brandId, channel: record.channel, market: record.market },
          input,
        ),
        notice: `${notice?.name ?? record.noticeId} v${record.noticeVersion}`,
        basis: consentBasis(record, input.relationships, names),
        persona: persona ? names.personaName(persona) : 'None',
      };
    })
    .sort((a, b) => b.record.date.localeCompare(a.record.date, DEFAULT_LOCALE));
}

/** What a search reads. Built from the masked value, so a masked value finds nothing. */
export function registerSearchText(row: RegisterRow): string {
  const { record } = row;
  return [row.person, row.contact.text, row.brand, row.market, record.channel, record.source, row.notice, row.basis, record.id].join(' ');
}

/** R45. Whether a notice may be used in this market: a market-specific notice only in its own. */
export const noticeServesMarket = (notice: Pick<ConsentNotice, 'markets'>, market: string): boolean =>
  !notice.markets || notice.markets.includes(market);

/**
 * Own notice first, so a new record does not reach another brand by accident. Given a
 * market with a notice of its own (Brazil's LGPD notice), that notice comes first (R45).
 */
export function currentNoticeFor(brandId: string, notices: readonly ConsentNotice[], market?: string): ConsentNotice | undefined {
  const forBrand = notices.filter((n) => n.brandIds.includes(brandId));
  const local = market ? forBrand.filter((n) => n.markets?.includes(market)) : [];
  const pool = local.length > 0 ? local : forBrand.filter((n) => !n.markets);
  return pool.sort((a, b) => a.brandIds.length - b.brandIds.length || b.version - a.version)[0];
}

export interface ConsentWrites {
  updates: { id: string; patch: Partial<ConsentRecord> }[];
  creates: ConsentRecord[];
}

function nextConsentId(consent: readonly ConsentRecord[]): string {
  const highest = Math.max(0, ...consent.map((r) => Number(r.id.replace(/\D/g, '')) || 0));
  return `CNS-${String(highest + 1).padStart(3, '0')}`;
}

type ConsentFields = Pick<ConsentRecord, 'status' | 'date' | 'source'> &
  Partial<Pick<ConsentRecord, 'purpose' | 'noticeId' | 'noticeVersion'>>;

const sameKey = (record: ConsentRecord, query: ConsentQuery): boolean =>
  record.individualId === query.individualId &&
  record.brandId === query.brandId &&
  record.channel === query.channel &&
  record.market === query.market;

/**
 * One key holds one state, so a change rewrites every row on that key. A new
 * grant beside an old withdrawal would lose to it in `consentDecision`.
 */
export function consentWrites(
  query: ConsentQuery,
  fields: ConsentFields,
  consent: readonly ConsentRecord[],
  notices: readonly ConsentNotice[],
): ConsentWrites {
  const existing = consent.filter((r) => sameKey(r, query));
  if (existing.length > 0) return { updates: existing.map((r) => ({ id: r.id, patch: fields })), creates: [] };
  const notice = currentNoticeFor(query.brandId, notices, query.market);
  return {
    updates: [],
    creates: [
      {
        id: nextConsentId(consent),
        ...query,
        purpose: notice?.purpose ?? '',
        noticeId: notice?.id ?? '',
        noticeVersion: notice?.version ?? 0,
        ...fields,
      },
    ],
  };
}

export function applyConsentWrites(consent: readonly ConsentRecord[], writes: ConsentWrites): ConsentRecord[] {
  const patched = consent.map((record) => {
    const patches = writes.updates.filter((u) => u.id === record.id);
    return patches.reduce<ConsentRecord>((row, u) => ({ ...row, ...u.patch }), record);
  });
  return [...writes.creates, ...patched];
}

export interface ConsentDraft {
  individualId: string;
  brandId: string;
  channel: string;
  market: string;
  status: string;
  purpose: string;
  date: string;
  source: string;
  noticeId: string;
}

export function emptyConsentDraft(today: string): ConsentDraft {
  return { individualId: '', brandId: '', channel: '', market: '', status: 'Granted', purpose: '', date: today, source: '', noticeId: '' };
}

/**
 * Testing report R11 and R45. What a capture is checked against beyond the form: who
 * is recording it, the person it is for, and the records already on the key. The page
 * always passes it; a bare call (a unit test of the form) checks the form alone.
 */
export interface ConsentCaptureContext {
  role: AppRole;
  individuals: readonly Pick<Individual, 'id' | 'regionId'>[];
  consent: readonly ConsentRecord[];
}

/** R11. The withdrawal standing on the draft's key, latest first, or undefined. */
export function standingWithdrawal(
  draft: Pick<ConsentDraft, 'individualId' | 'brandId' | 'channel' | 'market'>,
  consent: readonly ConsentRecord[],
): ConsentRecord | undefined {
  return consent
    .filter(
      (r) =>
        r.individualId === draft.individualId &&
        r.brandId === draft.brandId &&
        r.channel === draft.channel &&
        r.market === draft.market &&
        r.status === 'Withdrawn',
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
}

/**
 * R11. Why this role may not grant over a consumer's withdrawal, or null. A withdrawal
 * is the consumer's act: marketing never lifts it. A grant again is the consumer's
 * (preference centre) or the consent platform's, recorded by the data protection
 * officer, after the withdrawal.
 */
export function regrantRefusal(
  draft: Pick<ConsentDraft, 'status' | 'source' | 'date'>,
  withdrawal: Pick<ConsentRecord, 'id' | 'date'>,
  role: AppRole,
): string | null {
  if (draft.status !== 'Granted') return null;
  if (role !== DPO_ROLE) {
    return `The consumer withdrew this consent (${withdrawal.id}). Marketing cannot grant it again: only the consumer, in the preference centre, or the consent platform can.`;
  }
  if (!CONSENT_REGRANT_SOURCES.includes(draft.source.trim())) {
    return `A grant after a withdrawal must come from the consumer or the consent platform (${CONSENT_REGRANT_SOURCES.join(' or ')}).`;
  }
  if (draft.date <= withdrawal.date) return `A new grant must be dated after the withdrawal of ${fmtDate(withdrawal.date)}.`;
  return null;
}

export function validateConsentDraft(
  draft: ConsentDraft,
  notices: readonly ConsentNotice[],
  today: string,
  context?: ConsentCaptureContext,
): Record<string, string | undefined> {
  const errors: Record<string, string | undefined> = {};
  if (!draft.individualId) errors.individualId = 'Choose the person.';
  if (!draft.brandId) errors.brandId = 'Choose the brand this consent is for.';
  if (!draft.channel) errors.channel = 'Choose the channel.';
  if (!draft.market) errors.market = 'Choose the market.';
  if (!draft.purpose.trim()) errors.purpose = 'State the purpose.';
  const notice = notices.find((n) => n.id === draft.noticeId);
  if (!ISO_DATE.test(draft.date) || Number.isNaN(Date.parse(`${draft.date}T00:00:00Z`))) errors.date = 'Enter the date of consent.';
  else if (draft.date > today) errors.date = 'The date cannot be in the future.';
  /* R45: nobody agreed to a notice before it existed (a 1990 date is caught here). */
  else if (notice && draft.date < notice.effectiveFrom) {
    errors.date = `The date is before this notice took effect on ${fmtDate(notice.effectiveFrom)}.`;
  }
  if (!draft.source.trim()) errors.source = 'Enter how this was captured. A record with no source is not valid.';
  /* R11: the source is one the consent platform records, not free text. */
  else if (!CONSENT_CAPTURE_SOURCES.includes(draft.source.trim())) {
    errors.source = `Use a source the consent platform records: ${CONSENT_CAPTURE_SOURCES.join(', ')}.`;
  }
  if (!notice) errors.noticeId = 'Choose the notice the person saw.';
  else if (draft.brandId && !notice.brandIds.includes(draft.brandId)) errors.noticeId = 'This notice does not name the brand.';
  else if (draft.market && !noticeServesMarket(notice, draft.market)) errors.noticeId = 'This notice is not for this market.';
  else if (draft.market && !notice.markets && notices.some((n) => n.markets?.includes(draft.market) && (!draft.brandId || n.brandIds.includes(draft.brandId)))) {
    /* R45: Brazil's consent is taken under the pt-BR LGPD notice. */
    errors.noticeId = 'This market has its own notice. Record consent under it.';
  }
  if (!context) return errors;
  /* R45: consent is given in the person's own market, not any market picked. */
  const person = context.individuals.find((p) => p.id === draft.individualId);
  if (person && draft.market && draft.market !== person.regionId) {
    errors.market = "Consent is recorded in the person's own market.";
  }
  const withdrawal = standingWithdrawal(draft, context.consent);
  const refusal = withdrawal ? regrantRefusal(draft, withdrawal, context.role) : null;
  if (refusal) errors.status = refusal;
  return errors;
}

export function writesFromDraft(
  draft: ConsentDraft,
  consent: readonly ConsentRecord[],
  notices: readonly ConsentNotice[],
): ConsentWrites {
  const notice = notices.find((n) => n.id === draft.noticeId);
  return consentWrites(
    { individualId: draft.individualId, brandId: draft.brandId, channel: draft.channel as ConsentChannel, market: draft.market },
    {
      status: draft.status as ConsentStatus,
      date: draft.date,
      source: draft.source.trim(),
      purpose: draft.purpose.trim(),
      noticeId: draft.noticeId,
      noticeVersion: notice?.version ?? 0,
    },
    consent,
    notices,
  );
}

/* ------------------------------------------------------------------ */
/* SC-12 Coverage per brand and market                                 */
/* ------------------------------------------------------------------ */

export interface ChannelCoverage {
  channel: ConsentChannel;
  covered: number;
  /** Own valid record for this brand. */
  byConsent: number;
  /** A valid record for another brand, under a notice that names this one. */
  byNotice: number;
  /** A B2B contact in an opt-out market. */
  byMarketRule: number;
  pct: number;
}

export interface CoverageRow {
  id: string;
  brandId: string;
  market: string;
  population: number;
  channels: ChannelCoverage[];
  validRecords: number;
  notValidRecords: number;
}

/**
 * Who a brand can reach in a market: its own relationships, plus anyone a valid
 * record reaches, for this brand or under a notice naming it. A record that is
 * not valid adds nobody.
 */
export function brandAudience(brandId: string, market: string, input: ConsentInput): string[] {
  const people = new Map(input.individuals.map((p) => [p.id, p]));
  const ids = new Set<string>();
  for (const r of input.relationships) {
    if (r.brandId === brandId && people.get(r.individualId)?.regionId === market) ids.add(r.individualId);
  }
  for (const r of input.consent) {
    if (r.market !== market || !isValidConsent(r)) continue;
    const named = input.notices.find((n) => n.id === r.noticeId)?.brandIds.includes(brandId);
    if (r.brandId === brandId || named) ids.add(r.individualId);
  }
  return [...ids].filter((id) => !people.get(id)?.anonymised);
}

export function coverageFor(brandId: string, market: string, input: ConsentInput): CoverageRow {
  const audience = brandAudience(brandId, market, input);
  const channels = CONSENT_CHANNELS.map((channel): ChannelCoverage => {
    const line: ChannelCoverage = { channel, covered: 0, byConsent: 0, byNotice: 0, byMarketRule: 0, pct: 0 };
    for (const individualId of audience) {
      const decision = decide({ individualId, brandId, channel, market }, input);
      if (!decision.allowed) continue;
      line.covered += 1;
      if (!decision.recordId) line.byMarketRule += 1;
      else if (input.consent.find((r) => r.id === decision.recordId)?.brandId === brandId) line.byConsent += 1;
      else line.byNotice += 1;
    }
    line.pct = pctOf(line.covered, audience.length);
    return line;
  });
  const own = input.consent.filter((r) => r.brandId === brandId && r.market === market);
  return {
    id: `${brandId}|${market}`,
    brandId,
    market,
    population: audience.length,
    channels,
    validRecords: own.filter(isValidConsent).length,
    notValidRecords: own.filter((r) => consentState(r) === 'Not valid').length,
  };
}

/** Every brand and market pair with anyone in it. */
export function coverageRows(
  brandIds: readonly string[],
  marketIds: readonly string[],
  input: ConsentInput,
): CoverageRow[] {
  return brandIds
    .flatMap((brandId) => marketIds.map((market) => coverageFor(brandId, market, input)))
    .filter((row) => row.population > 0);
}

export interface CoverageTotals {
  pairs: number;
  covered: number;
  pct: number;
}

/** The unit is one person on one channel, so the channels stay comparable. */
export function coverageTotals(rows: readonly CoverageRow[]): CoverageTotals {
  const pairs = rows.reduce((sum, row) => sum + row.population * row.channels.length, 0);
  const covered = rows.reduce((sum, row) => sum + row.channels.reduce((n, c) => n + c.covered, 0), 0);
  return { pairs, covered, pct: pctOf(covered, pairs) };
}

/* ------------------------------------------------------------------ */
/* FR-X1.02 Preference centre                                          */
/* ------------------------------------------------------------------ */

/** How long a change takes to reach every downstream system. */
export const SYNC_WINDOW_HOURS = 24;
export const PREFERENCE_SOURCE = 'Preference centre';

export type PreferenceChangeStatus = 'Pending' | 'Applied' | 'Cancelled';

export interface GateReading {
  allowed: boolean;
  reason: string;
}

export interface PreferenceChange {
  id: string;
  individualId: string;
  brandId: string;
  channel: ConsentChannel;
  market: string;
  to: 'Granted' | 'Withdrawn';
  /** ISO timestamps */
  requestedAt: string;
  applyBy: string;
  status: PreferenceChangeStatus;
  appliedAt?: string;
  gateBefore?: GateReading;
  gateAfter?: GateReading;
}

export interface PreferenceLine {
  id: string;
  brandId: string;
  channel: ConsentChannel;
  market: string;
  record?: ConsentRecord;
  /** What the gate says today. A pending change does not move it. */
  decision: ConsentDecision;
  pending?: PreferenceChange;
  /** What the switch shows: the pending choice if one waits, else the gate. */
  on: boolean;
}

/** The brands a person can set a preference for, including those a notice reaches. */
export function preferenceBrands(person: Individual, input: ConsentInput): string[] {
  const brands = new Set(input.relationships.filter((r) => r.individualId === person.id).map((r) => r.brandId));
  for (const record of input.consent) {
    if (record.individualId !== person.id || record.market !== person.regionId) continue;
    brands.add(record.brandId);
    if (isValidConsent(record)) {
      input.notices.find((n) => n.id === record.noticeId)?.brandIds.forEach((id) => brands.add(id));
    }
  }
  return [...brands];
}

export function preferenceLines(
  person: Individual,
  input: ConsentInput,
  changes: readonly PreferenceChange[],
): PreferenceLine[] {
  if (person.anonymised) return [];
  return preferenceBrands(person, input).flatMap((brandId) =>
    CONSENT_CHANNELS.map((channel): PreferenceLine => {
      const query = { individualId: person.id, brandId, channel, market: person.regionId };
      const decision = decide(query, input);
      const pending = changes.find((c) => c.status === 'Pending' && sameChange(c, query));
      return {
        id: `${brandId}|${channel}`,
        brandId,
        channel,
        market: person.regionId,
        record: input.consent.find((r) => sameKey(r, query)),
        decision,
        pending,
        on: pending ? pending.to === 'Granted' : decision.allowed,
      };
    }),
  );
}

const sameChange = (change: PreferenceChange, query: ConsentQuery): boolean =>
  change.individualId === query.individualId &&
  change.brandId === query.brandId &&
  change.channel === query.channel &&
  change.market === query.market;

export type PreferenceAction =
  | { kind: 'none' }
  | { kind: 'cancel'; changeId: string }
  | { kind: 'request'; change: Omit<PreferenceChange, 'id'> };

/** Moving a switch back while a change waits cancels it, so one key holds one change. */
export function preferenceAction(
  line: PreferenceLine,
  wantOn: boolean,
  individualId: string,
  clock: PrivacyClock,
): PreferenceAction {
  if (line.on === wantOn) return { kind: 'none' };
  if (line.pending) return { kind: 'cancel', changeId: line.pending.id };
  return {
    kind: 'request',
    change: {
      individualId,
      brandId: line.brandId,
      channel: line.channel,
      market: line.market,
      to: wantOn ? 'Granted' : 'Withdrawn',
      requestedAt: clock.nowIso,
      applyBy: new Date(clock.nowMs + SYNC_WINDOW_HOURS * 3_600_000).toISOString().replace('.000Z', 'Z'),
      status: 'Pending',
    },
  };
}

const reading = (decision: ConsentDecision): GateReading => ({ allowed: decision.allowed, reason: decision.reason });

export interface SyncWindowResult {
  writes: ConsentWrites;
  settled: { id: string; patch: Partial<PreferenceChange> }[];
  consent: ConsentRecord[];
}

/**
 * FR-X1.02. The simulate control: every pending change lands, in order, and the
 * gate is read either side of it through `consentDecision`.
 */
export function applySyncWindow(changes: readonly PreferenceChange[], input: ConsentInput): SyncWindowResult {
  let working = [...input.consent];
  const writes: ConsentWrites = { updates: [], creates: [] };
  const settled: SyncWindowResult['settled'] = [];
  for (const change of changes.filter((c) => c.status === 'Pending')) {
    const query: ConsentQuery = {
      individualId: change.individualId,
      brandId: change.brandId,
      channel: change.channel,
      market: change.market,
    };
    const before = decide(query, { ...input, consent: working });
    const date = change.applyBy.slice(0, 10);
    const notice = change.to === 'Granted' ? currentNoticeFor(change.brandId, input.notices, change.market) : undefined;
    const fields: ConsentFields = { status: change.to, date, source: PREFERENCE_SOURCE };
    if (notice) Object.assign(fields, { noticeId: notice.id, noticeVersion: notice.version, purpose: notice.purpose });
    const step = consentWrites(query, fields, working, input.notices);
    working = applyConsentWrites(working, step);
    writes.updates.push(...step.updates);
    writes.creates.push(...step.creates);
    const after = decide(query, { ...input, consent: working });
    settled.push({
      id: change.id,
      patch: { status: 'Applied', appliedAt: change.applyBy, gateBefore: reading(before), gateAfter: reading(after) },
    });
  }
  return { writes, settled, consent: working };
}

export interface GateProof {
  before: GateReading | undefined;
  now: ConsentDecision;
  /** True once a withdrawal has landed and the same person fails the gate. */
  sendsStopped: boolean;
}

/** FR-X1.02 acceptance check, read live rather than from what the change remembered. */
export function gateProof(change: PreferenceChange, input: ConsentInput): GateProof {
  const now = decide(
    { individualId: change.individualId, brandId: change.brandId, channel: change.channel, market: change.market },
    input,
  );
  return {
    before: change.gateBefore,
    now,
    sendsStopped: change.status === 'Applied' && change.to === 'Withdrawn' && !now.allowed,
  };
}

/* ------------------------------------------------------------------ */
/* FR-X1.03 Enforcement                                                */
/* ------------------------------------------------------------------ */

export const ENFORCEMENT_GATES: { gate: EnforcementLogEntry['gate']; label: string; module: string }[] = [
  { gate: 'Journey send', label: 'Sends', module: 'M5.2' },
  { gate: 'Audience sync', label: 'Audience syncs', module: 'M2.2' },
  { gate: 'Ad upload', label: 'Ad uploads', module: 'M7.3' },
  { gate: 'Lifecycle message', label: 'Lifecycle messages', module: 'M7.2' },
];

export type EnforcementOrigin = 'Live' | 'Seeded history';

export interface EnforcementRow extends EnforcementLogEntry {
  origin: EnforcementOrigin;
}

/** Display only. Seed history stays in this module and never reaches the live log. */
export function mergeEnforcementLog(
  history: readonly EnforcementLogEntry[],
  live: readonly EnforcementLogEntry[],
): EnforcementRow[] {
  return [
    ...live.map((e): EnforcementRow => ({ ...e, origin: 'Live' })),
    ...history.map((e): EnforcementRow => ({ ...e, origin: 'Seeded history' })),
  ].sort((a, b) => b.at.localeCompare(a.at, DEFAULT_LOCALE));
}

export interface GateSummary {
  gate: EnforcementLogEntry['gate'];
  label: string;
  module: string;
  runs: number;
  checked: number;
  removed: number;
  lastAt: string | null;
}

export function gateSummaries(rows: readonly EnforcementLogEntry[]): GateSummary[] {
  return ENFORCEMENT_GATES.map(({ gate, label, module }) => {
    const mine = rows.filter((r) => r.gate === gate);
    return {
      gate,
      label,
      module,
      runs: mine.length,
      checked: mine.reduce((n, r) => n + r.checked, 0),
      removed: mine.reduce((n, r) => n + r.removed, 0),
      lastAt: mine.map((r) => r.at).sort().at(-1) ?? null,
    };
  });
}

export interface GateDryRun {
  checked: number;
  allowed: number;
  removed: number;
}

/** What the gate would do to a brand's whole list on a channel. Writes nothing. */
export function gateDryRun(brandId: string, channel: ConsentChannel, market: string, input: ConsentInput): GateDryRun {
  const people = new Map(input.individuals.map((p) => [p.id, p]));
  const list = brandAudience(brandId, market, input).flatMap((id) => people.get(id) ?? []);
  const result = filterByConsent(list, brandId, channel, input.consent, input.notices, input.relationships);
  return { checked: list.length, allowed: result.allowed.length, removed: result.removed.length };
}

export interface GateExample {
  label: string;
  query: ConsentQuery;
}

/** Live cases for the gate tool, so each outcome of the rule is one click away. */
export function gateExamples(
  input: ConsentInput,
  brandIds: readonly string[],
  marketIds: readonly string[],
): GateExample[] {
  const examples: GateExample[] = [];
  const reachable = new Set(input.individuals.filter((p) => !p.anonymised).map((p) => p.id));
  const queryOf = (r: ConsentRecord, brandId = r.brandId): ConsentQuery => ({
    individualId: r.individualId,
    brandId,
    channel: r.channel,
    market: r.market,
  });
  const add = (label: string, found: ConsentQuery | undefined) => {
    if (found) examples.push({ label, query: found });
  };
  const noOwnRecord = (r: ConsentRecord, brandId: string) =>
    !input.consent.some((o) => sameKey(o, queryOf(r, brandId)));
  const inBrands = input.consent.filter((r) => inScope(r, brandIds, marketIds) && reachable.has(r.individualId));
  const crossing = (covers: boolean): ConsentQuery | undefined => {
    for (const record of inBrands.filter(isValidConsent)) {
      const named = input.notices.find((n) => n.id === record.noticeId)?.brandIds ?? [];
      const other = brandIds.find(
        (id) => id !== record.brandId && named.includes(id) === covers && noOwnRecord(record, id),
      );
      if (other && decide(queryOf(record, other), input).allowed === covers) return queryOf(record, other);
    }
    return undefined;
  };
  const blocked = (r: ConsentRecord) => !decide(queryOf(r), input).allowed;
  const validOne = inBrands.find(isValidConsent);
  add('Valid consent', validOne && queryOf(validOne));
  const unsourced = inBrands.find((r) => consentState(r) === 'Not valid' && blocked(r));
  add('No source', unsourced && queryOf(unsourced));
  const withdrawn = inBrands.find((r) => r.status === 'Withdrawn');
  add('Withdrawn', withdrawn && queryOf(withdrawn));
  add('Other brand, not covered', crossing(false));
  add('Other brand, notice covers it', crossing(true));
  const optOut = inBrands.find(
    (r) => r.status === 'Not given' && MARKET_RULES[r.market] === 'opt-out' &&
      contactRelationship(r.individualId, r.brandId, input.relationships),
  );
  add('B2B contact, opt-out market', optOut && queryOf(optOut));
  const optIn = inBrands.find(
    (r) => r.status === 'Not given' && MARKET_RULES[r.market] !== 'opt-out' &&
      contactRelationship(r.individualId, r.brandId, input.relationships),
  );
  add('B2B contact, opt-in market', optIn && queryOf(optIn));
  return examples;
}

/* ------------------------------------------------------------------ */
/* FR-X1.04 Data subject requests                                      */
/* ------------------------------------------------------------------ */

export const REQUEST_TYPES = ['Access', 'Erasure', 'Correction'] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
export const IDENTITY_STATES = ['Not started', 'Passed', 'Failed'] as const;
export type IdentityState = (typeof IDENTITY_STATES)[number];
export const IDENTITY_METHODS = ['Signed-in account', 'Email verification link', 'Document check', 'Call back on file number'];
export type RequestStatus = 'Open' | 'Completed' | 'Refused';

/** A request turns amber this many days before its deadline. */
export const DSR_NEAR_DAYS = 5;
const DSR_DEFAULT_DAYS = 30;
/** The statutory response time by market, used as the default and the limit. */
export const DSR_DAYS_BY_MARKET: Record<string, number> = {
  'REG-AMER': 45,
  /* The CPG company's United States market keeps the AMER deadline. Its other markets,
     and every other company's, take the 30-day default. */
  'REG-US': 45,
  'REG-EMEA': 30,
  'REG-APAC': 30,
  'REG-MENA': 30,
};

export interface DataSubjectRequest {
  id: string;
  individualId: string;
  type: RequestType;
  brandId: string;
  market: string;
  /** ISO dates */
  receivedOn: string;
  dueOn: string;
  identityMethod: string;
  identityCheck: IdentityState;
  details: string;
  status: RequestStatus;
  closedOn?: string;
  outcome?: string;
  loggedByStakeholderId: string;
}

export function statutoryDays(market: string): number {
  return DSR_DAYS_BY_MARKET[market] ?? DSR_DEFAULT_DAYS;
}

export function defaultDueOn(receivedOn: string, market: string): string {
  return addDays(receivedOn, statutoryDays(market));
}

export type TimerState = 'Within deadline' | 'Near deadline' | 'Overdue' | 'Closed';

export interface RequestTimer {
  state: TimerState;
  /** Whole days to the deadline; negative once it has passed. */
  daysLeft: number;
  text: string;
}

const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

export function requestTimer(request: DataSubjectRequest, nowMs: number): RequestTimer {
  if (request.status !== 'Open') {
    const lateBy = request.closedOn ? daysBetween(request.dueOn, request.closedOn) : 0;
    return { state: 'Closed', daysLeft: 0, text: lateBy > 0 ? `Closed ${days(lateBy)} late` : 'Closed on time' };
  }
  const msLeft = endOfDay(request.dueOn) - nowMs;
  if (msLeft < 0) {
    const over = Math.ceil(-msLeft / DAY_MS);
    return { state: 'Overdue', daysLeft: -over, text: `${days(over)} overdue` };
  }
  const left = Math.floor(msLeft / DAY_MS);
  return {
    state: left <= DSR_NEAR_DAYS ? 'Near deadline' : 'Within deadline',
    daysLeft: left,
    text: left === 0 ? 'Due today' : `${days(left)} left`,
  };
}

export function dsrAlertId(requestId: string): string {
  return `NTF-DSR-${requestId}`;
}

/**
 * FR-X1.04. One alert per overdue request, to the DPO, however many renders or
 * reloads see it, by the same idempotent pattern as `connectorAlertsDue`. It names
 * no person, so the notification itself holds no personal data.
 */
export function dsrAlertsDue(
  requests: readonly DataSubjectRequest[],
  notifications: readonly Pick<Notification, 'id'>[],
  nowMs: number,
  dpoStakeholderId: string | undefined,
): Notification[] {
  if (!dpoStakeholderId) return [];
  const sent = new Set(notifications.map((n) => n.id));
  return requests
    .filter((r) => requestTimer(r, nowMs).state === 'Overdue' && !sent.has(dsrAlertId(r.id)))
    .map((r) => {
      const at = `${r.dueOn}T23:59:59Z`;
      return {
        id: dsrAlertId(r.id),
        recipientStakeholderId: dpoStakeholderId,
        notifKind: 'sla-breach',
        subjectEntity: 'ConsentSummary',
        subjectId: r.id,
        message: `Data subject request ${r.id} is overdue: ${r.type.toLowerCase()} request, deadline ${fmtDate(r.dueOn)}.`,
        read: false,
        at,
        createdAt: at,
        updatedAt: at,
      };
    });
}

export interface RequestDraft {
  individualId: string;
  type: string;
  brandId: string;
  identityMethod: string;
  identityCheck: string;
  receivedOn: string;
  dueOn: string;
  details: string;
}

export function emptyRequestDraft(today: string): RequestDraft {
  return { individualId: '', type: '', brandId: '', identityMethod: '', identityCheck: 'Not started', receivedOn: today, dueOn: '', details: '' };
}

export function validateRequestDraft(
  draft: RequestDraft,
  individuals: readonly Individual[],
  today: string,
): Record<string, string | undefined> {
  const errors: Record<string, string | undefined> = {};
  const person = individuals.find((p) => p.id === draft.individualId);
  if (!person) errors.individualId = 'Choose the person making the request.';
  if (!draft.type) errors.type = 'Choose the request type.';
  if (!draft.brandId) errors.brandId = 'Choose the brand the request came through.';
  if (!draft.identityMethod) errors.identityMethod = 'Choose how identity is checked.';
  if (!ISO_DATE.test(draft.receivedOn)) errors.receivedOn = 'Enter the date received.';
  else if (draft.receivedOn > today) errors.receivedOn = 'The date received cannot be in the future.';
  if (!ISO_DATE.test(draft.dueOn)) errors.dueOn = 'Enter the deadline.';
  else if (ISO_DATE.test(draft.receivedOn) && draft.dueOn < draft.receivedOn) errors.dueOn = 'The deadline cannot be before the date received.';
  else if (person && ISO_DATE.test(draft.receivedOn) && draft.dueOn > defaultDueOn(draft.receivedOn, person.regionId)) {
    errors.dueOn = `The deadline cannot be more than ${statutoryDays(person.regionId)} days after receipt in this market.`;
  }
  if (draft.type === 'Correction' && !draft.details.trim()) errors.details = 'Say what needs correcting.';
  return errors;
}

export function requestFromDraft(
  draft: RequestDraft,
  person: Individual,
  actorId: string,
): Omit<DataSubjectRequest, 'id'> {
  return {
    individualId: person.id,
    type: draft.type as RequestType,
    brandId: draft.brandId,
    market: person.regionId,
    receivedOn: draft.receivedOn,
    dueOn: draft.dueOn,
    identityMethod: draft.identityMethod,
    identityCheck: draft.identityCheck as IdentityState,
    details: draft.details.trim(),
    status: 'Open',
    loggedByStakeholderId: actorId,
  };
}

/** What stops a request being completed. Empty means it can run. */
export function completionBlockers(request: DataSubjectRequest): string[] {
  const blockers: string[] = [];
  if (request.status !== 'Open') blockers.push('This request is already closed.');
  if (request.identityCheck === 'Failed') blockers.push('The identity check failed. Refuse the request or repeat the check.');
  if (request.identityCheck === 'Not started') blockers.push('Pass the identity check first.');
  return blockers;
}

const OUTCOMES: Record<RequestType, string> = {
  Access: 'Copy of the data prepared for the person (simulated, nothing was sent).',
  Erasure: 'Profile anonymised and consent withdrawn.',
  Correction: 'Correction recorded for the data owner to apply (simulated).',
};

export function completionPatch(request: DataSubjectRequest, today: string): Partial<DataSubjectRequest> {
  return { status: 'Completed', closedOn: today, outcome: OUTCOMES[request.type] };
}

export function refusalPatch(today: string): Partial<DataSubjectRequest> {
  return { status: 'Refused', closedOn: today, outcome: 'Refused: identity could not be confirmed.' };
}

export const ERASURE_PATCH: Partial<Individual> = { anonymised: true, name: '', email: '', phone: '', deviceId: '' };

export interface ErasureWrites {
  individualId: string;
  individualPatch: Partial<Individual>;
  consent: ConsentWrites;
  cancelChangeIds: string[];
}

/**
 * FR-X1.04. Every record the person has goes to Withdrawn, and any brand and
 * channel with no record gets one: a B2B contact in an opt-out market with no row
 * would otherwise still pass the gate. A waiting preference change is cancelled,
 * or a later sync window could grant consent back to an erased person.
 */
export function erasureWrites(
  request: DataSubjectRequest,
  input: ConsentInput,
  changes: readonly PreferenceChange[],
  today: string,
): ErasureWrites {
  const fields: ConsentFields = { status: 'Withdrawn', date: today, source: `Data subject request ${request.id}` };
  const theirs = input.consent.filter((r) => r.individualId === request.individualId);
  const person = input.individuals.find((p) => p.id === request.individualId);
  const writes: ConsentWrites = { updates: theirs.map((r) => ({ id: r.id, patch: fields })), creates: [] };
  let working = [...input.consent];
  const brands = new Set(input.relationships.filter((r) => r.individualId === request.individualId).map((r) => r.brandId));
  for (const brandId of brands) {
    for (const channel of CONSENT_CHANNELS) {
      const query = { individualId: request.individualId, brandId, channel, market: person?.regionId ?? request.market };
      if (working.some((r) => sameKey(r, query))) continue;
      const step = consentWrites(query, fields, working, input.notices);
      writes.creates.push(...step.creates);
      working = applyConsentWrites(working, step);
    }
  }
  return {
    individualId: request.individualId,
    individualPatch: ERASURE_PATCH,
    consent: writes,
    cancelChangeIds: changes
      .filter((c) => c.individualId === request.individualId && c.status === 'Pending')
      .map((c) => c.id),
  };
}

/** The list a destructive confirmation shows, including what this module cannot reach. */
export function erasureLinks(
  request: DataSubjectRequest,
  input: ConsentInput,
  changes: readonly PreferenceChange[],
  accountName: (id: string) => string,
): string[] {
  const id = request.individualId;
  const links = [`${input.consent.filter((r) => r.individualId === id).length} consent records, all set to withdrawn`];
  const pending = changes.filter((c) => c.individualId === id && c.status === 'Pending').length;
  if (pending > 0) links.push(`${pending} pending preference changes, cancelled`);
  const accounts = input.relationships.filter((r) => r.individualId === id && r.accountId);
  for (const row of accounts) {
    links.push(`Contact record at ${accountName(row.accountId as string)}, which stays with the accounts module`);
  }
  return links;
}

/* ------------------------------------------------------------------ */
/* FR-X1.05 Retention                                                  */
/* ------------------------------------------------------------------ */

export type RetentionAction = 'Delete' | 'Anonymise';

export interface RetentionPolicy {
  id: string;
  dataType: string;
  periodDays: number;
  action: RetentionAction;
}

export const RETENTION_POLICIES: RetentionPolicy[] = [
  { id: 'RTP-01', dataType: 'Ad audience uploads', periodDays: 90, action: 'Delete' },
  { id: 'RTP-02', dataType: 'Event lead scans', periodDays: 365, action: 'Delete' },
  { id: 'RTP-03', dataType: 'Web and app events', periodDays: 395, action: 'Delete' },
  { id: 'RTP-04', dataType: 'Email engagement history', periodDays: 730, action: 'Anonymise' },
  { id: 'RTP-05', dataType: 'Lapsed customer profiles', periodDays: 1095, action: 'Anonymise' },
];

export interface RetentionRecord {
  id: string;
  policyId: string;
  description: string;
  brandId: string;
  market: string;
  individualId: string;
  /** ISO date */
  createdOn: string;
}

export interface RetentionRunLine {
  policyId: string;
  dataType: string;
  scanned: number;
  deleted: number;
  anonymised: number;
  kept: number;
}

export interface RetentionRun {
  id: string;
  /** ISO timestamp */
  ranAt: string;
  ranBy: string;
  scanned: number;
  deleted: number;
  anonymised: number;
  kept: number;
  lines: RetentionRunLine[];
  removedIds: string[];
  outputIds: string[];
  /** PRIV-002. The DPO's note from the confirm, if they left one. */
  note?: string;
}

export function retentionExpiry(record: Pick<RetentionRecord, 'createdOn'>, policy: Pick<RetentionPolicy, 'periodDays'>): string {
  return addDays(record.createdOn, policy.periodDays);
}

export function isPastRetention(record: RetentionRecord, policy: RetentionPolicy, nowMs: number): boolean {
  return endOfDay(retentionExpiry(record, policy)) < nowMs;
}

export interface RetentionRunResult {
  /** Personal records still held after the run. */
  output: RetentionRecord[];
  removed: RetentionRecord[];
  lines: RetentionRunLine[];
}

/**
 * FR-X1.05. The scheduled job as a pure function. An anonymised record leaves this
 * output too: all that survives of it is a count, with nothing linking to a person.
 * A record with no policy is kept, since nothing authorises removing it.
 */
export function runRetention(
  records: readonly RetentionRecord[],
  policies: readonly RetentionPolicy[],
  nowMs: number,
): RetentionRunResult {
  const expired = (r: RetentionRecord): boolean => {
    const policy = policies.find((p) => p.id === r.policyId);
    return policy !== undefined && isPastRetention(r, policy, nowMs);
  };
  const lines = policies.map((policy): RetentionRunLine => {
    const mine = records.filter((r) => r.policyId === policy.id);
    const removed = mine.filter(expired).length;
    return {
      policyId: policy.id,
      dataType: policy.dataType,
      scanned: mine.length,
      deleted: policy.action === 'Delete' ? removed : 0,
      anonymised: policy.action === 'Anonymise' ? removed : 0,
      kept: mine.length - removed,
    };
  });
  return { output: records.filter((r) => !expired(r)), removed: records.filter(expired), lines };
}

export function retentionLog(
  result: RetentionRunResult,
  ranAt: string,
  ranBy: string,
): Omit<RetentionRun, 'id'> {
  const sum = (field: 'scanned' | 'deleted' | 'anonymised'): number => result.lines.reduce((n, l) => n + l[field], 0);
  return {
    ranAt,
    ranBy,
    scanned: sum('scanned'),
    deleted: sum('deleted'),
    anonymised: sum('anonymised'),
    kept: result.output.length,
    lines: result.lines,
    removedIds: result.removed.map((r) => r.id),
    outputIds: result.output.map((r) => r.id),
  };
}

/** PRIV-002. What the preview says when the run would remove nothing; Run is held back. */
export const RETENTION_NOTHING_DUE = 'Nothing is past retention';

export interface RetentionPreview {
  scanned: number;
  deleted: number;
  anonymised: number;
  /** The consequence line. */
  text: string;
  /** Why Run is held back, or null. */
  blocked: string | null;
}

/**
 * PRIV-002. The run as a dry run, so the DPO sees what goes before anything does:
 * "This run deletes 6 and anonymises 4 records past retention (25 scanned). This
 * cannot be undone. Run now?"
 */
export function retentionPreview(
  records: readonly RetentionRecord[],
  policies: readonly RetentionPolicy[],
  nowMs: number,
): RetentionPreview {
  const log = retentionLog(runRetention(records, policies, nowMs), '', '');
  const { scanned, deleted, anonymised } = log;
  if (deleted + anonymised === 0) {
    return { scanned, deleted, anonymised, text: `No record is past retention (${scanned} scanned), so this run would remove nothing.`, blocked: RETENTION_NOTHING_DUE };
  }
  return {
    scanned,
    deleted,
    anonymised,
    text: `This run deletes ${deleted} and anonymises ${anonymised} records past retention (${scanned} scanned). This cannot be undone. Run now?`,
    blocked: null,
  };
}

export type RetentionStart =
  | { ok: true; result: RetentionRunResult; log: Omit<RetentionRun, 'id'> }
  | { ok: false; reason: string };

/**
 * PRIV-002. The one door to a retention run: only the DPO starts it, and a run
 * that would remove nothing is refused rather than logged.
 */
export function startRetentionRun(input: {
  role: AppRole;
  records: readonly RetentionRecord[];
  policies: readonly RetentionPolicy[];
  nowMs: number;
  ranAt: string;
  ranBy: string;
  stakeholders: readonly Pick<Stakeholder, 'name' | 'role'>[];
  note?: string;
}): RetentionStart {
  if (!canRunRetention(input.role)) return { ok: false, reason: `${retentionOwnerLine(input.stakeholders)}.` };
  const result = runRetention(input.records, input.policies, input.nowMs);
  if (result.removed.length === 0) return { ok: false, reason: `${RETENTION_NOTHING_DUE}.` };
  const log = retentionLog(result, input.ranAt, input.ranBy);
  return { ok: true, result, log: input.note ? { ...log, note: input.note } : log };
}

/** PRIV-002. The Platform Admin and the head of brand hear of every run. */
export const RETENTION_NOTICE_ROLES: readonly AppRole[] = [SECURITY_ROLE, 'Brand Manager'];

export const retentionNoticeId = (runId: string, recipientId: string): string => `NTF-RRN-${runId}-${recipientId}`;

/**
 * PRIV-002. "Retention run RRN-002 by <person> removed 10 records (6 deleted, 4
 * anonymised) on Oct 31, 2026." One bell item for the first seated person in each
 * notice role (the Brand Manager seated first is the head of brand), never to the
 * person who ran it. It names no consumer.
 */
export function retentionRunNotices(input: {
  run: Pick<RetentionRun, 'id' | 'ranAt' | 'ranBy' | 'deleted' | 'anonymised' | 'note'>;
  actorId: string | undefined;
  stakeholders: readonly Pick<Stakeholder, 'id' | 'role'>[];
}): Notification[] {
  const { run } = input;
  const removed = run.deleted + run.anonymised;
  const message = `Retention run ${run.id} by ${run.ranBy} removed ${removed} ${removed === 1 ? 'record' : 'records'} (${run.deleted} deleted, ${run.anonymised} anonymised) on ${fmtDate(run.ranAt)}.${run.note ? ` Note: ${run.note}` : ''}`;
  const recipients = RETENTION_NOTICE_ROLES
    .map((role) => input.stakeholders.find((s) => s.role === role)?.id)
    .filter((id): id is string => Boolean(id) && id !== input.actorId);
  return [...new Set(recipients)].map((recipientId) => ({
    id: retentionNoticeId(run.id, recipientId),
    recipientStakeholderId: recipientId,
    notifKind: 'assignment',
    subjectEntity: 'ConsentSummary',
    subjectId: run.id,
    message,
    read: false,
    at: run.ranAt,
    createdAt: run.ranAt,
    updatedAt: run.ranAt,
  }));
}

export interface PolicyStatus extends RetentionPolicy {
  held: number;
  pastRetention: number;
  nextExpiry: string | null;
}

export function policyStatuses(
  records: readonly RetentionRecord[],
  policies: readonly RetentionPolicy[],
  nowMs: number,
): PolicyStatus[] {
  return policies.map((policy) => {
    const mine = records.filter((r) => r.policyId === policy.id);
    const upcoming = mine
      .filter((r) => !isPastRetention(r, policy, nowMs))
      .map((r) => retentionExpiry(r, policy))
      .sort();
    return {
      ...policy,
      held: mine.length,
      pastRetention: mine.filter((r) => isPastRetention(r, policy, nowMs)).length,
      nextExpiry: upcoming[0] ?? null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* FR-X1.06 Annual audit report                                        */
/* ------------------------------------------------------------------ */

export type ExceptionKind = 'Consent with no source' | 'Request overdue' | 'Request closed late' | 'Held past retention';

export interface ReportException {
  id: string;
  kind: ExceptionKind;
  recordId: string;
  detail: string;
  source: string;
}

export interface RequestTypeLine {
  type: RequestType;
  received: number;
  completed: number;
  refused: number;
  open: number;
}

export interface AuditReport {
  periodStart: string;
  periodEnd: string;
  generatedAt: string;
  coverage: CoverageRow[];
  coverageTotals: CoverageTotals;
  validRecords: number;
  notValidRecords: number;
  withdrawnRecords: number;
  preferenceChangesApplied: number;
  requestLines: RequestTypeLine[];
  requestsReceived: number;
  requestsClosedOnTime: number;
  requestsClosedLate: number;
  requestsOverdue: number;
  gates: GateSummary[];
  retentionRuns: number;
  retentionRemoved: number;
  exceptions: ReportException[];
  sources: { label: string; collection: string; rows: number }[];
}

export interface AuditInput extends ConsentInput {
  requests: readonly DataSubjectRequest[];
  preferenceChanges: readonly PreferenceChange[];
  enforcement: readonly EnforcementLogEntry[];
  retentionRecords: readonly RetentionRecord[];
  retentionRuns: readonly RetentionRun[];
  policies: readonly RetentionPolicy[];
  brandIds: readonly string[];
  marketIds: readonly string[];
  brandName: (id: string) => string;
  marketName: (id: string) => string;
  clock: PrivacyClock;
}

const REPORT_DAYS = 365;

/**
 * FR-X1.06. Takes only records and logs, so there is nothing for a person to type:
 * every figure in the report traces to a collection listed in `sources`.
 */
export function buildAuditReport(input: AuditInput): AuditReport {
  const { clock, brandIds, marketIds } = input;
  const periodEnd = clock.today;
  const periodStart = addDays(periodEnd, 1 - REPORT_DAYS);
  const inPeriod = (iso: string): boolean => iso.slice(0, 10) >= periodStart && iso.slice(0, 10) <= periodEnd;
  const scoped = <T extends { brandId: string; market?: string }>(rows: readonly T[]): T[] =>
    rows.filter((r) => inScope(r, brandIds, marketIds));

  const consent = scoped(input.consent);
  const coverage = coverageRows(brandIds, marketIds, input);
  const requests = scoped(input.requests).filter((r) => inPeriod(r.receivedOn) || r.status === 'Open');
  const enforcement = scoped(input.enforcement).filter((e) => inPeriod(e.at));
  const runs = input.retentionRuns.filter((r) => inPeriod(r.ranAt));
  const held = scoped(input.retentionRecords);
  const changes = scoped(input.preferenceChanges).filter((c) => c.status === 'Applied' && inPeriod(c.requestedAt));
  const timer = (r: DataSubjectRequest) => requestTimer(r, clock.nowMs);
  const closedLate = (r: DataSubjectRequest) => r.status !== 'Open' && (r.closedOn ?? '') > r.dueOn;

  const exceptions: ReportException[] = [
    ...consent
      .filter((r) => consentState(r) === 'Not valid')
      .map((r): ReportException => ({
        id: `EXC-${r.id}`,
        kind: 'Consent with no source',
        recordId: r.id,
        detail: `${input.brandName(r.brandId)}, ${input.marketName(r.market)}, ${r.channel}: excluded from every count.`,
        source: DATA_COLLECTIONS.consent,
      })),
    ...requests
      .filter((r) => timer(r).state === 'Overdue')
      .map((r): ReportException => ({
        id: `EXC-${r.id}`,
        kind: 'Request overdue',
        recordId: r.id,
        detail: `${r.type} request, ${timer(r).text}, deadline ${fmtDate(r.dueOn)}.`,
        source: PRIVACY_COLLECTIONS.requests,
      })),
    ...requests
      .filter(closedLate)
      .map((r): ReportException => ({
        id: `EXC-${r.id}`,
        kind: 'Request closed late',
        recordId: r.id,
        detail: `${r.type} request: ${timer(r).text.toLowerCase()}, deadline ${fmtDate(r.dueOn)}.`,
        source: PRIVACY_COLLECTIONS.requests,
      })),
    ...held.flatMap((r): ReportException[] => {
      const policy = input.policies.find((p) => p.id === r.policyId);
      if (!policy || !isPastRetention(r, policy, clock.nowMs)) return [];
      return [{
        id: `EXC-${r.id}`,
        kind: 'Held past retention',
        recordId: r.id,
        detail: `${policy.dataType}: expired ${fmtDate(retentionExpiry(r, policy))}, waiting for the next run.`,
        source: PRIVACY_COLLECTIONS.retentionRecords,
      }];
    }),
  ];

  return {
    periodStart,
    periodEnd,
    generatedAt: clock.nowIso,
    coverage,
    coverageTotals: coverageTotals(coverage),
    validRecords: consent.filter(isValidConsent).length,
    notValidRecords: consent.filter((r) => consentState(r) === 'Not valid').length,
    withdrawnRecords: consent.filter((r) => r.status === 'Withdrawn').length,
    preferenceChangesApplied: changes.length,
    requestLines: REQUEST_TYPES.map((type) => {
      const mine = requests.filter((r) => r.type === type);
      return {
        type,
        received: mine.length,
        completed: mine.filter((r) => r.status === 'Completed').length,
        refused: mine.filter((r) => r.status === 'Refused').length,
        open: mine.filter((r) => r.status === 'Open').length,
      };
    }),
    requestsReceived: requests.length,
    requestsClosedOnTime: requests.filter((r) => r.status !== 'Open' && !closedLate(r)).length,
    requestsClosedLate: requests.filter(closedLate).length,
    requestsOverdue: requests.filter((r) => timer(r).state === 'Overdue').length,
    gates: gateSummaries(enforcement),
    retentionRuns: runs.length,
    retentionRemoved: runs.reduce((n, r) => n + r.deleted + r.anonymised, 0),
    exceptions,
    sources: [
      { label: 'Consent records', collection: DATA_COLLECTIONS.consent, rows: consent.length },
      { label: 'Preference changes', collection: PRIVACY_COLLECTIONS.preferenceChanges, rows: changes.length },
      { label: 'Data subject requests', collection: PRIVACY_COLLECTIONS.requests, rows: requests.length },
      { label: 'Enforcement log', collection: DATA_COLLECTIONS.enforcementLog, rows: enforcement.length },
      { label: 'Retention run log', collection: PRIVACY_COLLECTIONS.retentionRuns, rows: runs.length },
      { label: 'Records under retention', collection: PRIVACY_COLLECTIONS.retentionRecords, rows: held.length },
    ],
  };
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

export function privacyTiles(input: {
  totals: CoverageTotals;
  notValid: number;
  requests: readonly DataSubjectRequest[];
  removed: number;
  clock: PrivacyClock;
}): GovernedTileView[] {
  const { totals, notValid, requests, removed, clock } = input;
  const open = requests.filter((r) => r.status === 'Open');
  const overdue = open.filter((r) => requestTimer(r, clock.nowMs).state === 'Overdue').length;
  const near = open.filter((r) => requestTimer(r, clock.nowMs).state === 'Near deadline').length;
  const base = {
    trend: null,
    confidence: 'Modelled',
    periodLabel: `As of ${fmtDate(clock.today)}`,
    lastRefreshAt: clock.nowIso,
    stale: false,
  } as const;
  return [
    {
      ...base,
      name: 'Consent coverage',
      definition: 'Share of people and channels the consent gate would allow, per brand and market. A record with no source counts for nothing.',
      formula: 'allowed person-channel pairs / all person-channel pairs',
      unitLabel: 'per individual, per channel',
      valueText: fmtPct1(totals.pct),
      status: 'No target',
      sourceLabel: 'Seeded consent records',
    },
    {
      ...base,
      name: 'Records not valid',
      definition: 'Consent records granted with no source. They are shown but excluded from every count.',
      unitLabel: 'consent records',
      valueText: String(notValid),
      status: notValid > 0 ? 'At risk' : 'On track',
      sourceLabel: 'Seeded consent records',
    },
    {
      ...base,
      name: 'Open requests',
      definition: `Data subject requests not yet closed. Amber within ${DSR_NEAR_DAYS} days of the deadline, red once past it.`,
      unitLabel: `requests, ${overdue} overdue`,
      valueText: String(open.length),
      status: overdue > 0 ? 'Off track' : near > 0 ? 'At risk' : 'On track',
      sourceLabel: 'Seeded requests and local records',
    },
    {
      ...base,
      name: 'Removed at the gates',
      definition: 'Profiles the consent gate took out of sends, syncs and uploads, from the enforcement log.',
      unitLabel: 'profiles removed',
      valueText: String(removed),
      status: 'No target',
      sourceLabel: 'Seeded history and the live log',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface PrivacySeed {
  requests: DataSubjectRequest[];
  preferenceChanges: PreferenceChange[];
  enforcementHistory: EnforcementLogEntry[];
  retentionRecords: RetentionRecord[];
  retentionRuns: RetentionRun[];
  policies: RetentionPolicy[];
}

const idOf = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;

const stampDaysAgo = (back: number): string => privacyClock(-back).nowIso;
const dateDaysAgo = (back: number): string => privacyClock(-back).today;

/** Consumers who are no one else's demo: one relationship, not a seeded duplicate. */
function plainConsumers(customer: CustomerDataSeed): Individual[] {
  const count = (values: string[], value: string) => values.filter((v) => v === value).length;
  const emails = customer.individuals.map((p) => p.email);
  const phones = customer.individuals.map((p) => p.phone);
  return customer.individuals.filter((person) => {
    const rows = customer.relationships.filter((r) => r.individualId === person.id);
    return (
      rows.length === 1 &&
      rows[0].kind !== 'account-contact' &&
      count(emails, person.email) === 1 &&
      count(phones, person.phone) === 1
    );
  });
}

function buildRequests(db: SeedDB, customer: CustomerDataSeed, pool: Individual[]): DataSubjectRequest[] {
  const dpo = db.stakeholders.find((s) => s.role === DPO_ROLE)?.id ?? db.stakeholders[0].id;
  const brandOf = (person: Individual) =>
    customer.relationships.find((r) => r.individualId === person.id)?.brandId ?? db.brands[0].id;
  const make = (
    n: number,
    type: RequestType,
    /** Days from today to the deadline; negative is past it. */
    dueIn: number,
    identityCheck: IdentityState,
    details: string,
    closed?: { lateBy: number },
  ): DataSubjectRequest => {
    const person = pool[(n * 5) % pool.length];
    const dueOn = dateDaysAgo(-dueIn);
    const request: DataSubjectRequest = {
      id: idOf('DSR', n),
      individualId: person.id,
      type,
      brandId: brandOf(person),
      market: person.regionId,
      receivedOn: addDays(dueOn, -statutoryDays(person.regionId)),
      dueOn,
      identityMethod: IDENTITY_METHODS[n % IDENTITY_METHODS.length],
      identityCheck,
      details,
      status: 'Open',
      loggedByStakeholderId: dpo,
    };
    if (!closed) return request;
    const closedOn = addDays(dueOn, closed.lateBy);
    return { ...request, ...completionPatch(request, closedOn) };
  };
  return [
    make(1, 'Correction', 24, 'Passed', 'Preferred language held against the wrong market.'),
    make(2, 'Erasure', 3, 'Passed', 'Remove all marketing data held.'),
    make(3, 'Access', -2, 'Not started', 'Copy of all marketing data held.'),
    make(4, 'Access', -60, 'Passed', 'Copy of all marketing data held.', { lateBy: -6 }),
    make(5, 'Correction', -95, 'Passed', 'Postal region recorded incorrectly.', { lateBy: 4 }),
  ];
}

function buildPreferenceChanges(customer: CustomerDataSeed, pool: Individual[], skip: Set<string>): PreferenceChange[] {
  const changes: PreferenceChange[] = [];
  const window = SYNC_WINDOW_HOURS / 24;
  /* A withdrawal already on the register, so the history matches what the gate reads. */
  const landed = customer.consent.find(
    (r) => r.status === 'Withdrawn' && r.source === PREFERENCE_SOURCE && pool.some((p) => p.id === r.individualId),
  );
  if (landed) {
    const back = Math.max(daysBetween(landed.date, privacyClock().today), window);
    changes.push({
      id: idOf('PRF', 1),
      individualId: landed.individualId,
      brandId: landed.brandId,
      channel: landed.channel,
      market: landed.market,
      to: 'Withdrawn',
      requestedAt: stampDaysAgo(back + window),
      applyBy: stampDaysAgo(back),
      status: 'Applied',
      appliedAt: stampDaysAgo(back),
      gateBefore: { allowed: true, reason: 'Valid consent on record.' },
      gateAfter: { allowed: false, reason: `Withdrawn for ${landed.channel}.` },
    });
  }
  /* One withdrawal still inside its window, so the pending state is on show. */
  const waiting = customer.consent.find(
    (r) => r.channel === 'email' && isValidConsent(r) && !skip.has(r.individualId) && pool.some((p) => p.id === r.individualId),
  );
  if (waiting) {
    changes.push({
      id: idOf('PRF', 2),
      individualId: waiting.individualId,
      brandId: waiting.brandId,
      channel: waiting.channel,
      market: waiting.market,
      to: 'Withdrawn',
      requestedAt: stampDaysAgo(0),
      applyBy: stampDaysAgo(-window),
      status: 'Pending',
    });
  }
  return changes;
}

function buildEnforcementHistory(db: SeedDB, customer: CustomerDataSeed): EnforcementLogEntry[] {
  const plan: { gate: EnforcementLogEntry['gate']; channel: ConsentChannel; suffix: string; back: number }[] = [
    { gate: 'Audience sync', channel: 'email', suffix: 'email audience', back: 2 },
    { gate: 'Journey send', channel: 'email', suffix: 'email send', back: 5 },
    { gate: 'Ad upload', channel: 'ads', suffix: 'ad audience', back: 9 },
    { gate: 'Journey send', channel: 'SMS', suffix: 'SMS send', back: 14 },
    { gate: 'Lifecycle message', channel: 'email', suffix: 'lifecycle message', back: 21 },
  ];
  const rows: EnforcementLogEntry[] = [];
  db.brands.forEach((brand, index) => {
    const linked = new Set(customer.relationships.filter((r) => r.brandId === brand.id).map((r) => r.individualId));
    const people = customer.individuals.filter((p) => linked.has(p.id));
    if (people.length === 0) return;
    const subject = db.campaigns.find((c) => c.brandId === brand.id)?.name ?? brand.name;
    plan.forEach((step, s) => {
      /* The history is the real rule run over part of the list, not invented counts. */
      const sampled = people.filter((p) => stableFraction(`${brand.id}-${s}-${p.id}`) < 0.8);
      const list = sampled.length > 0 ? sampled : people;
      const result = filterByConsent(list, brand.id, step.channel, customer.consent, customer.notices, customer.relationships);
      rows.push({
        id: idOf('ENFH', rows.length + 1),
        gate: step.gate,
        at: stampDaysAgo(step.back + index),
        brandId: brand.id,
        channel: step.channel,
        subject: `${subject} ${step.suffix}`,
        checked: list.length,
        removed: result.removed.length,
      });
    });
  });
  return rows;
}

const LAST_JOB_DAYS_AGO = 30;

/**
 * Some records expired after the last run, so the next run has work to do. One per
 * policy expires a few days from now, so the simulated clock has something to tip.
 */
function buildRetention(db: SeedDB, pool: Individual[]): { records: RetentionRecord[]; runs: RetentionRun[] } {
  const records: RetentionRecord[] = [];
  const add = (policy: RetentionPolicy, ageDays: number, into: RetentionRecord[], n: number) => {
    const brand = db.brands[(n + into.length) % db.brands.length];
    const person = pool[(n * 3 + into.length) % pool.length];
    into.push({
      id: idOf('RTR', n),
      policyId: policy.id,
      description: `${policy.dataType}, ${brand.name}`,
      brandId: brand.id,
      market: person.regionId,
      individualId: person.id,
      createdOn: dateDaysAgo(ageDays),
    });
  };
  RETENTION_POLICIES.forEach((policy, p) => {
    const ages = [
      policy.periodDays + 3 + p,
      policy.periodDays + 11 + p,
      policy.periodDays - 2 - p,
      Math.round(policy.periodDays * 0.6),
      Math.round(policy.periodDays * 0.25),
    ];
    ages.forEach((age) => add(policy, age, records, records.length + 1));
  });
  /* The last job really ran: older records went through the same pure function. */
  const swept: RetentionRecord[] = [...records];
  RETENTION_POLICIES.forEach((policy) => {
    add(policy, policy.periodDays + LAST_JOB_DAYS_AGO + 8, swept, swept.length + 1);
  });
  const lastRun = runRetention(swept, RETENTION_POLICIES, privacyClock(-LAST_JOB_DAYS_AGO).nowMs);
  return {
    records,
    runs: [{ id: idOf('RRN', 1), ...retentionLog(lastRun, stampDaysAgo(LAST_JOB_DAYS_AGO), 'Scheduled job') }],
  };
}

const cache = new Map<DemoPackId, PrivacySeed>();

export function getPrivacySeed(pack: DemoPackId = activeDemoPackId()): PrivacySeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const customer = getCustomerDataSeed(pack);
  const pool = plainConsumers(customer);
  const requests = buildRequests(db, customer, pool);
  const { records, runs } = buildRetention(db, pool);
  const built: PrivacySeed = {
    requests,
    preferenceChanges: buildPreferenceChanges(customer, pool, new Set(requests.map((r) => r.individualId))),
    enforcementHistory: buildEnforcementHistory(db, customer),
    retentionRecords: records,
    retentionRuns: runs,
    policies: RETENTION_POLICIES,
  };
  cache.set(pack, built);
  return built;
}
