/**
 * M8.1 Marketing Analytics, Attribution and MMM.
 *
 * `src/services/attribution.ts` holds the five calculators. `attributionTotals` in
 * connectors.ts is the one definition of a channel's totals, so this module adds them up
 * and never counts a conversion its own way. Everything here is a pure function of the
 * records it is handed, so a test can prove each rule without mounting anything.
 *
 * B2B reads as pipeline attribution and account influence, B2C as revenue attribution and
 * MMM per product. A brand rolls up to the enterprise as the sum of its brands.
 *
 * The MMM is real arithmetic on seeded inputs: ordinary least squares over weekly data,
 * with an adstock carry-over and a log saturation on each channel. Nothing is hardcoded,
 * so changing an input changes the fit. No model service exists, so a run is local.
 *
 * Seeded states exist so each acceptance check has something to show, on every brand:
 *   - a default model per brand with a logged change and its comparison (FR-8.1.01)
 *   - journeys below the minimum, so some paths are hidden (FR-8.1.02)
 *   - an input set with missing spend weeks, which cannot run (FR-8.1.03)
 *   - a channel with no true effect, whose interval crosses zero (FR-8.1.04)
 *   - a model run for the forecast to date itself from (FR-8.1.05)
 *   - an adjustment with no confidence label, which cannot publish (FR-8.1.06)
 */

import { fmtMoneyIn, reportingCurrency, shownCurrency, usdPerUnit } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification, SeedDB, Stakeholder } from '@/data/types';
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import {
  ATTRIBUTION_MODELS,
  campaignConversionTotal,
  deriveTouchpoints,
  getAttributionModel,
  type AttributionModelKey,
  type Touchpoint,
} from '@/services/attribution';
import {
  TOUCH_CHANNEL_LABELS,
  addDays,
  fmtMoney,
  getAccountsSeed,
  opportunityStatus,
  type Account,
  type AccountContact,
  type AccountTouch,
  type Opportunity,
} from './accounts';
import { getAdtechSeed, type ConversionRecord } from './adtech';
import { getChannelCreativeSeed, type ChannelRegisterEntry } from './channelCreative';
import {
  CURRENT_MIX_PERIOD,
  FINANCE_PARTNER_ROLE,
  MIX_PERIODS,
  getChannelsSeed,
  moneyHint,
  type ChannelLine,
  type ChannelPeriodFact,
} from './channels';
import {
  getCommerceSeed,
  toEnterpriseCurrency,
  weeklySalesTotal,
  type PartnerOrder,
  type PurchaseRecord,
  type SalesFact,
  type WeeklySalesTotal,
} from './commerce';
import {
  LAST_FEED_WEEK,
  attributionSources,
  attributionTotals,
  getConnectorsSeed,
  inPeriod,
  mondayOf,
  periodLabel,
  periodRange,
  plusDays,
  type AttributionSource,
  type ResultRow,
  type RetailRow,
} from './connectors';
import { getCustomerDataSeed, type BrandRelationship } from './customerData';
import { personaOf } from './customers';
import { businessModelOf, getEnterpriseDB } from './index';
import { confidenceFor, getLoopSeed, type ConfidenceLabel, type LoopTest } from './loop';
import {
  ENTERPRISE_CURRENCY,
  ENTERPRISE_VIEW_ROLES,
  currentKpi,
  currentKpis,
  getScorecardSeed,
  type GovernedKpi,
  type GovernedTileView,
} from './scorecard';
import { splitExact, stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, MeasureUnit, ModelApplicability } from './types';
import { term, unitWord } from './vocabulary';
import { OWN_DECISION_REFUSAL, isOwnDecision, verdictNoteProblem, type ReviewVerdict } from './orgApproval';

export const ATTRIBUTION_COLLECTIONS = {
  settings: 'attribution.settings',
  modelChanges: 'attribution.modelChanges',
  inputSets: 'attribution.inputSets',
  runs: 'attribution.runs',
  adjustments: 'attribution.adjustments',
  publications: 'attribution.publications',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** Approves models and sets each brand's default. */
export const ANALYTICS_DIRECTOR_ROLE: AppRole = 'CMO';
/** Sets MMM inputs and runs the model. */
export const ECONOMETRICIAN_ROLE: AppRole = 'Campaign Manager';
/** Produces reports, so publishes figures. */
export const DATA_ANALYST_ROLE: AppRole = 'Campaign Manager';
/** Validates a run against the finance record. */
export const FINANCE_VALIDATOR_ROLE: AppRole = FINANCE_PARTNER_ROLE;

export const ATTRIBUTION_ROLE_NOTE =
  'The analytics director is the CMO, who approves models and sets each brand\'s default. The econometrician and the data analyst are the Campaign Manager. The finance partner is the Executive, who validates a run. Validation is a record for information and does not hold up publishing.';

export const canSetDefaultModel = (role: AppRole): boolean => role === ANALYTICS_DIRECTOR_ROLE;
export const canEditMmm = (role: AppRole): boolean => role === ECONOMETRICIAN_ROLE;
export const canApproveRun = (role: AppRole): boolean => role === ANALYTICS_DIRECTOR_ROLE;
export const canValidateRun = (role: AppRole): boolean => role === FINANCE_VALIDATOR_ROLE;
export const canPublishFigures = (role: AppRole): boolean => role === DATA_ANALYST_ROLE || role === ANALYTICS_DIRECTOR_ROLE;

/** SC-04. The enterprise roles see every brand, and everyone else the brands they hold. */
export function attributionBrandIds(
  role: AppRole,
  actorBrandIds: readonly string[],
  brands: readonly { id: string }[],
): string[] {
  return brands.map((b) => b.id).filter((id) => ENTERPRISE_VIEW_ROLES.includes(role) || actorBrandIds.includes(id));
}

/* ------------------------------------------------------------------ */
/* B2B and B2C lens                                                    */
/* ------------------------------------------------------------------ */

export interface AttributionLens {
  title: string;
  /** What the money figure is called. */
  valueLabel: string;
  /** SC-07. */
  unit: MeasureUnit;
  showsPipeline: boolean;
  showsRevenue: boolean;
  /** Whether the money figures read "per account" or "per individual", or as one total. */
  moneyPerUnit: boolean;
}

/** B2B reads as pipeline and accounts, B2C as revenue and individuals. */
function businessModelLens(model: BusinessModel): AttributionLens {
  if (model === 'B2B') {
    return { title: 'Pipeline attribution and account influence', valueLabel: 'Pipeline attributed', unit: 'account', showsPipeline: true, showsRevenue: false, moneyPerUnit: true };
  }
  if (model === 'B2C') {
    return { title: 'Revenue attribution', valueLabel: 'Revenue attributed', unit: 'individual', showsPipeline: false, showsRevenue: true, moneyPerUnit: true };
  }
  return { title: 'Pipeline and revenue attribution', valueLabel: 'Pipeline and revenue attributed', unit: 'individual', showsPipeline: true, showsRevenue: true, moneyPerUnit: true };
}

/**
 * ATTR-001. The business model decides what the page shows; a company that names its
 * attributed money in its own words (its configuration, XC-B2B) reads that name on every
 * brand and the roll-up alike, as one total.
 */
export function attributionLens(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): AttributionLens {
  const lens = businessModelLens(model);
  const wording = DEMO_PACKS[pack].attributionWording;
  return wording ? { ...lens, ...wording, moneyPerUnit: false } : lens;
}

/* ------------------------------------------------------------------ */
/* FR-8.1.01 Five models side by side                                  */
/* ------------------------------------------------------------------ */

export type ModelCredit = Record<AttributionModelKey, number>;

const blankCredit = (): ModelCredit => ({ 'first-touch': 0, 'last-touch': 0, linear: 0, 'time-decay': 0, 'position-based': 0 });

export const modelLabel = (key: AttributionModelKey): string => getAttributionModel(key).label;

/** The live records attribution reads, passed together so no caller forgets one. */
export interface AttributionRecords {
  db: SeedDB;
  channels: readonly ChannelRegisterEntry[];
  results: readonly ResultRow[];
  retailRows: readonly RetailRow[];
  conversions: readonly ConversionRecord[];
}

export interface ChannelModelRow {
  /** ChannelRegisterEntry id. */
  id: string;
  name: string;
  sources: AttributionSource[];
  touches: number;
  connectorRows: number;
  connectorCredited: number;
  adtechCredited: number;
  viewThrough: number;
  credited: ModelCredit;
}

export interface ModelComparison {
  periodId: string;
  rows: ChannelModelRow[];
  /** Seed conversions on a campaign with no delivered touch, so no model can place them. */
  unattributed: number;
  totals: ModelCredit;
}

/** One period, every channel with something to show, all five models from `attributionTotals`. */
export function modelComparison(
  records: AttributionRecords,
  campaignIds: readonly string[],
  periodId: string,
): ModelComparison {
  const { db, channels, results, retailRows, conversions } = records;
  const rows = channels.flatMap((channel): ChannelModelRow[] => {
    const sources = attributionSources(channel, conversions);
    if (sources.length === 0) return [];
    const credited = blankCredit();
    let last = null as ReturnType<typeof attributionTotals> | null;
    for (const { key } of ATTRIBUTION_MODELS) {
      last = attributionTotals({ db, channel, campaignIds, periodId, modelKey: key, results, retailRows, conversions });
      credited[key] = last.credited;
    }
    if (!last) return [];
    const hasData = last.touches > 0 || last.connectorRows > 0 || last.adtechCredited > 0 || Object.values(credited).some((v) => v > 0);
    if (!hasData) return [];
    return [{
      id: channel.id,
      name: channel.name,
      sources,
      touches: last.touches,
      connectorRows: last.connectorRows,
      connectorCredited: last.connectorCredited,
      adtechCredited: last.adtechCredited,
      viewThrough: last.viewThrough,
      credited,
    }];
  });

  const period = { ...db, metricResults: db.metricResults.filter((m) => inPeriod(m.period, periodId)) };
  const unattributed = campaignIds
    .filter((id) => deriveTouchpoints(db, id).length === 0)
    .reduce((total, id) => total + campaignConversionTotal(period, id), 0);
  const totals = blankCredit();
  for (const { key } of ATTRIBUTION_MODELS) {
    totals[key] = rows.reduce((total, row) => total + row.credited[key], unattributed);
  }
  return { periodId, rows, unattributed, totals };
}

/** The default a brand starts with: long B2B journeys value both ends, B2C the recent touch. */
export function startingModel(model: BusinessModel): AttributionModelKey {
  if (model === 'B2B') return 'position-based';
  return model === 'B2C' ? 'time-decay' : 'linear';
}

/** FR-8.1.01. One row per brand, set by the analytics director. */
export interface BrandModelSetting {
  id: string;
  brandId: string;
  modelKey: AttributionModelKey;
  setBy: string;
  /** ISO date */
  setOn: string;
}

export interface ModelShift {
  channelId: string;
  name: string;
  before: number;
  after: number;
}

/** The log entry, keeping the comparison as it stood when the change was made. */
export interface ModelChange {
  id: string;
  brandId: string;
  from: AttributionModelKey;
  to: AttributionModelKey;
  periodId: string;
  reason: string;
  changedBy: string;
  /** ISO timestamp */
  changedAt: string;
  shifts: ModelShift[];
}

export function defaultModelOf(settings: readonly BrandModelSetting[], brandId: string, model: BusinessModel): AttributionModelKey {
  return settings.find((s) => s.brandId === brandId)?.modelKey ?? startingModel(model);
}

/** The before and after for every channel, biggest movement first. */
export function modelShifts(
  rows: readonly ChannelModelRow[],
  from: AttributionModelKey,
  to: AttributionModelKey,
): ModelShift[] {
  return rows
    .map((row) => ({ channelId: row.id, name: row.name, before: row.credited[from], after: row.credited[to] }))
    .sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before) || a.name.localeCompare(b.name, DEFAULT_LOCALE));
}

export type DraftErrors = Record<string, string | undefined>;

export interface ModelChangeDraft {
  to: AttributionModelKey | '';
  reason: string;
}

export function validateModelChange(draft: ModelChangeDraft, current: AttributionModelKey): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.to) errors.to = 'Choose the new default model.';
  else if (draft.to === current) errors.to = 'That is already the default. Choose a different model.';
  if (!draft.reason.trim()) errors.reason = 'Say why the default is changing.';
  return errors;
}

export type ModelChangeResult =
  | { ok: true; setting: Omit<BrandModelSetting, 'id'>; change: Omit<ModelChange, 'id'> }
  | { ok: false; errors: DraftErrors };

/** FR-8.1.01. The setting and its log entry come from one call, so neither can go alone. */
export function changeDefaultModel(input: {
  role: AppRole;
  brandId: string;
  current: AttributionModelKey;
  draft: ModelChangeDraft;
  rows: readonly ChannelModelRow[];
  periodId: string;
  actorId: string;
  at?: string;
}): ModelChangeResult {
  const { role, brandId, current, draft, rows, periodId, actorId, at = DEMO_NOW_ISO } = input;
  if (!canSetDefaultModel(role)) return { ok: false, errors: { form: 'Only the analytics director sets the default model.' } };
  const errors = validateModelChange(draft, current);
  if (Object.keys(errors).length > 0 || !draft.to) return { ok: false, errors };
  return {
    ok: true,
    setting: { brandId, modelKey: draft.to, setBy: actorId, setOn: at.slice(0, 10) },
    change: {
      brandId,
      from: current,
      to: draft.to,
      periodId,
      reason: draft.reason.trim(),
      changedBy: actorId,
      changedAt: at,
      shifts: modelShifts(rows, current, draft.to),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Brand roll-up                                                       */
/* ------------------------------------------------------------------ */

export interface BrandRollupRow {
  id: string;
  name: string;
  model: BusinessModel;
  defaultModel: AttributionModelKey;
  credited: ModelCredit;
  /** Credit under this brand's own default. */
  defaultCredited: number;
  /** In the brand's reporting currency. */
  value: number;
  currency: string;
}

export interface EnterpriseRollup {
  rows: BrandRollupRow[];
  credited: ModelCredit;
  defaultCredited: number;
  /** In the company's reporting currency, so a total never adds euros to dollars. */
  value: number;
  currency: string;
}

/**
 * The enterprise figure is the sum of its brands, built from those rows and nothing else.
 * ATTR-001. It is summed in the company's reporting currency: a brand already in it adds as
 * it stands, and only a brand in another currency converts, at the company's one rate.
 */
export function enterpriseRollup(rows: readonly BrandRollupRow[], pack: DemoPackId = activeDemoPackId()): EnterpriseRollup {
  const credited = blankCredit();
  for (const row of rows) for (const { key } of ATTRIBUTION_MODELS) credited[key] += row.credited[key];
  const currency = reportingCurrency(pack);
  const inReporting = (r: BrandRollupRow): number =>
    r.currency === currency ? r.value : (r.value * usdPerUnit(r.currency, pack)) / usdPerUnit(currency, pack);
  return {
    rows: [...rows],
    credited,
    defaultCredited: rows.reduce((total, r) => total + r.defaultCredited, 0),
    value: rows.reduce((total, r) => total + inReporting(r), 0),
    currency,
  };
}

/* ------------------------------------------------------------------ */
/* FR-8.1.02 Journeys and paths                                        */
/* ------------------------------------------------------------------ */

export type JourneyKind = 'account' | 'profile';
export type JourneySource = 'AdTech conversion' | 'Partner order' | 'Opportunity' | 'Purchase';

export const JOURNEY_KIND_LABEL: Record<JourneyKind, string> = { account: 'B2B accounts', profile: 'B2C profiles' };

/** A path shows its last touches, so journeys of any length can group together. */
export const MAX_PATH_TOUCHES = 4;
/** Below this many conversions a path is hidden: too few to call typical. */
export const MIN_PATH_CONVERSIONS = 3;
/** A sales call has no register channel, so it travels under its own id. */
export const SALES_TOUCH_CHANNEL = 'sales-outreach';

export interface JourneyTouch extends Touchpoint {
  personaId?: string;
}

/** One conversion and the touches that led to it, oldest first. */
export interface Journey {
  id: string;
  kind: JourneyKind;
  source: JourneySource;
  brandId: string;
  regionId: string;
  productId: string;
  /** Account or individual id. */
  subjectId: string;
  /** ISO date or timestamp of the conversion. */
  at: string;
  value: number;
  currency: string;
  touches: JourneyTouch[];
}

export function channelLabel(id: string, channels: readonly Pick<ChannelRegisterEntry, 'id' | 'name'>[]): string {
  /* ATTR-004: a retailer-selling company's sales touches are its account team's visits. */
  if (id === SALES_TOUCH_CHANNEL) return term(TOUCH_CHANNEL_LABELS.sales);
  return channels.find((c) => c.id === id)?.name ?? id;
}

const byTime = <T extends { at: string }>(a: T, b: T): number => a.at.localeCompare(b.at, DEFAULT_LOCALE);

/** An account touch names a channel kind, so it finds the register row of that kind. */
function touchChannelId(touch: Pick<AccountTouch, 'channel'>, channels: readonly Pick<ChannelRegisterEntry, 'id' | 'kind'>[]): string {
  if (touch.channel === 'sales') return SALES_TOUCH_CHANNEL;
  return channels.find((c) => c.kind === touch.channel)?.id ?? SALES_TOUCH_CHANNEL;
}

export interface AccountJourneyInput {
  accounts: readonly Pick<Account, 'id' | 'regionId'>[];
  contacts: readonly Pick<AccountContact, 'id' | 'personaId'>[];
  touches: readonly AccountTouch[];
  channels: readonly Pick<ChannelRegisterEntry, 'id' | 'kind'>[];
}

function accountTouchesBefore(input: AccountJourneyInput, accountId: string, brandId: string, at: string): JourneyTouch[] {
  const day = at.slice(0, 10);
  return input.touches
    .filter((t) => t.accountId === accountId && t.brandId === brandId && t.date <= day)
    .map((t): JourneyTouch => ({
      channelId: touchChannelId(t, input.channels),
      at: t.date,
      personaId: input.contacts.find((c) => c.id === t.contactId)?.personaId,
    }))
    .sort(byTime);
}

/** B2B. A conversion is an account-counted AdTech return or a partner order on the account. */
export function accountJourneys(
  input: AccountJourneyInput & {
    conversions: readonly ConversionRecord[];
    partnerOrders: readonly PartnerOrder[];
    currencyOf: (brandId: string) => string;
  },
  periodId: string,
): Journey[] {
  const regionOf = (accountId: string): string => input.accounts.find((a) => a.id === accountId)?.regionId ?? '';
  const fromAds = input.conversions
    .filter((c) => c.unit === 'account' && c.accountId !== '' && inPeriod(c.at, periodId))
    .map((c): Journey => ({
      id: c.id,
      kind: 'account',
      source: 'AdTech conversion',
      brandId: c.brandId,
      regionId: regionOf(c.accountId),
      productId: c.productId,
      subjectId: c.accountId,
      at: c.at,
      value: c.value,
      currency: input.currencyOf(c.brandId),
      touches: [...accountTouchesBefore(input, c.accountId, c.brandId, c.at), { channelId: c.channelId, at: c.at }],
    }));
  const fromOrders = input.partnerOrders
    .filter((o) => inPeriod(o.orderedOn, periodId))
    .map((o): Journey => ({
      id: o.id,
      kind: 'account',
      source: 'Partner order',
      brandId: o.brandId,
      regionId: o.regionId,
      productId: o.productId,
      subjectId: o.accountId,
      at: o.orderedOn,
      value: o.amount,
      currency: o.currency,
      touches: accountTouchesBefore(input, o.accountId, o.brandId, o.orderedOn),
    }));
  return [...fromAds, ...fromOrders];
}

/**
 * B2B pipeline. Each open or won opportunity with a touch on its account in the period is
 * spread across those touches. Lost deals are not pipeline.
 */
export function pipelineJourneys(
  input: AccountJourneyInput & { opportunities: readonly Opportunity[] },
  periodId: string,
): Journey[] {
  return input.opportunities.flatMap((o): Journey[] => {
    if (opportunityStatus(o.stage) === 'Lost') return [];
    const touches = input.touches
      .filter((t) => t.accountId === o.accountId && t.brandId === o.brandId && inPeriod(t.date, periodId))
      .map((t): JourneyTouch => ({
        channelId: touchChannelId(t, input.channels),
        at: t.date,
        personaId: input.contacts.find((c) => c.id === t.contactId)?.personaId,
      }))
      .sort(byTime);
    if (touches.length === 0) return [];
    return [{
      id: o.id,
      kind: 'account',
      source: 'Opportunity',
      brandId: o.brandId,
      regionId: input.accounts.find((a) => a.id === o.accountId)?.regionId ?? '',
      productId: '',
      subjectId: o.accountId,
      at: o.closeDate,
      value: o.value,
      currency: o.currency,
      touches,
    }];
  });
}

/**
 * B2C. A conversion is a purchase on a profile or an individual-counted AdTech return. No
 * per-person touch log exists, so each one draws its touches from what the brand delivered
 * before that date, by a stable hash on its id. The page says so.
 */
export function profileJourneys(
  input: {
    db: SeedDB;
    channels: readonly Pick<ChannelRegisterEntry, 'id' | 'channelId'>[];
    purchases: readonly PurchaseRecord[];
    conversions: readonly ConversionRecord[];
    relationships: readonly BrandRelationship[];
    pack: DemoPackId;
    currencyOf: (brandId: string) => string;
  },
  periodId: string,
): Journey[] {
  const { db, channels, purchases, conversions, relationships, pack, currencyOf } = input;
  const registerIdOf = (seedChannelId: string): string => channels.find((c) => c.channelId === seedChannelId)?.id ?? seedChannelId;
  const delivered = new Map<string, Touchpoint[]>();
  const pool = (brandId: string): Touchpoint[] => {
    const known = delivered.get(brandId);
    if (known) return known;
    const touches = db.campaigns
      .filter((c) => c.brandId === brandId)
      .flatMap((c) => deriveTouchpoints(db, c.id))
      .sort(byTime);
    delivered.set(brandId, touches);
    return touches;
  };
  const drawn = (key: string, brandId: string, at: string, personaId?: string): JourneyTouch[] => {
    const before = pool(brandId).filter((t) => t.at.slice(0, 10) < at.slice(0, 10));
    const seen = before.filter((_, index) => stableFraction(`${key}-${index}`) < 0.5);
    const length = 1 + Math.floor(stableFraction(`length-${key}`) * MAX_PATH_TOUCHES);
    return (seen.length > 0 ? seen : before).slice(-length).map((t) => ({ channelId: registerIdOf(t.channelId), at: t.at, personaId }));
  };

  const fromPurchases = purchases.filter((p) => inPeriod(p.orderedOn, periodId)).map((purchase): Journey => {
    const relationship = relationships.find((r) => r.individualId === purchase.individualId && r.brandId === purchase.brandId);
    return {
      id: purchase.id,
      kind: 'profile',
      source: 'Purchase',
      brandId: purchase.brandId,
      regionId: purchase.regionId,
      productId: purchase.productId,
      subjectId: purchase.individualId,
      at: purchase.orderedOn,
      value: purchase.amount,
      currency: purchase.currency,
      touches: drawn(purchase.id, purchase.brandId, purchase.orderedOn, relationship ? personaOf(relationship, pack).personaId : undefined),
    };
  });
  const fromAds = conversions
    .filter((c) => c.unit === 'individual' && inPeriod(c.at, periodId))
    .map((c): Journey => ({
      id: c.id,
      kind: 'profile',
      source: 'AdTech conversion',
      brandId: c.brandId,
      regionId: '',
      productId: c.productId,
      subjectId: c.id,
      at: c.at,
      value: c.value,
      currency: currencyOf(c.brandId),
      touches: [...drawn(c.id, c.brandId, c.at).slice(1 - MAX_PATH_TOUCHES), { channelId: c.channelId, at: c.at }],
    }));
  return [...fromPurchases, ...fromAds];
}

export interface JourneyPath {
  /** The kind and channel sequence. */
  id: string;
  kind: JourneyKind;
  /** The last touches, up to `MAX_PATH_TOUCHES`. */
  sequence: string[];
  touches: number;
  /** Across whole journeys, which can run longer than the sequence shown. */
  averageTouches: number;
  conversions: number;
  value: number;
  sharePct: number;
}

export interface TouchCountRow {
  id: string;
  touches: number;
  conversions: number;
  paths: number;
}

export interface PathView {
  minimum: number;
  currency: string;
  visible: JourneyPath[];
  hiddenPaths: number;
  hiddenConversions: number;
  /** Whole journeys by length, on visible paths only, so a hidden path stays hidden. */
  byTouches: TouchCountRow[];
}

/** Several currencies convert to the enterprise currency, as `weeklySalesTotal` does. */
function journeyCurrency(journeys: readonly Pick<Journey, 'currency'>[]): { currency: string; convert: (value: number, from: string) => number } {
  const currencies = new Set(journeys.map((j) => j.currency));
  if (currencies.size === 1) return { currency: journeys[0].currency, convert: (value) => value };
  return { currency: ENTERPRISE_CURRENCY, convert: toEnterpriseCurrency };
}

/** FR-8.1.02. Paths below the minimum are hidden, and only their count stays. */
export function journeyPaths(journeys: readonly Journey[], minimum: number = MIN_PATH_CONVERSIONS): PathView {
  const { currency, convert } = journeyCurrency(journeys);
  const groups = new Map<string, JourneyPath>();
  const lengths = new Map<string, number[]>();
  for (const journey of journeys) {
    if (journey.touches.length === 0) continue;
    const sequence = journey.touches.slice(-MAX_PATH_TOUCHES).map((t) => t.channelId);
    const id = `${journey.kind}:${sequence.join('>')}`;
    const path = groups.get(id) ?? { id, kind: journey.kind, sequence, touches: sequence.length, averageTouches: 0, conversions: 0, value: 0, sharePct: 0 };
    path.conversions += 1;
    path.value += convert(journey.value, journey.currency);
    groups.set(id, path);
    lengths.set(id, [...(lengths.get(id) ?? []), journey.touches.length]);
  }
  const all = [...groups.values()];
  const totalConversions = all.reduce((total, p) => total + p.conversions, 0);
  const visible = all
    .filter((p) => p.conversions >= minimum)
    .map((p) => ({
      ...p,
      averageTouches: meanOf(lengths.get(p.id) ?? []),
      sharePct: totalConversions > 0 ? (p.conversions / totalConversions) * 100 : 0,
    }))
    .sort((a, b) => b.conversions - a.conversions || a.id.localeCompare(b.id, DEFAULT_LOCALE));
  const hidden = all.filter((p) => p.conversions < minimum);
  const shown = visible.flatMap((p) => (lengths.get(p.id) ?? []).map((touches) => ({ touches, path: p.id })));
  const counts = [...new Set(shown.map((s) => s.touches))].sort((a, b) => a - b);
  return {
    minimum,
    currency,
    visible,
    hiddenPaths: hidden.length,
    hiddenConversions: hidden.reduce((total, p) => total + p.conversions, 0),
    byTouches: counts.map((touches) => {
      const own = shown.filter((s) => s.touches === touches);
      return { id: String(touches), touches, paths: new Set(own.map((s) => s.path)).size, conversions: own.length };
    }),
  };
}

export interface ValueChannelRow {
  id: string;
  credited: ModelCredit;
}

export interface ValueAttribution {
  currency: string;
  rows: ValueChannelRow[];
  total: number;
  /** Value on journeys with no touch to credit. */
  unattributed: number;
}

/** Pipeline or revenue spread across the journeys' touches by all five models. */
export function valueAttribution(journeys: readonly Journey[]): ValueAttribution {
  if (journeys.length === 0) return { currency: ENTERPRISE_CURRENCY, rows: [], total: 0, unattributed: 0 };
  const { currency, convert } = journeyCurrency(journeys);
  const rows = new Map<string, ModelCredit>();
  let total = 0;
  let unattributed = 0;
  for (const journey of journeys) {
    const value = convert(journey.value, journey.currency);
    total += value;
    if (journey.touches.length === 0) {
      unattributed += value;
      continue;
    }
    for (const model of ATTRIBUTION_MODELS) {
      for (const share of model.attribute({ campaignId: journey.id, value }, journey.touches)) {
        const credit = rows.get(share.channelId) ?? blankCredit();
        credit[model.key] += share.value;
        rows.set(share.channelId, credit);
      }
    }
  }
  return {
    currency,
    total,
    unattributed,
    rows: [...rows.entries()].map(([id, credited]) => ({ id, credited })).sort((a, b) => b.credited.linear - a.credited.linear),
  };
}

export interface PersonaCutRow {
  /** CustomerPersona id. */
  id: string;
  conversions: number;
  value: number;
}

export interface PersonaCut {
  currency: string;
  rows: PersonaCutRow[];
  /** Journeys with no persona on any touch, which stay out of the cut. */
  withoutPersona: number;
}

/**
 * Attribution cut by persona, where a touch carries one. The calculator groups by whatever
 * id it is handed, so passing the persona as the channel spreads credit across personas.
 */
export function personaCut(journeys: readonly Journey[], modelKey: AttributionModelKey): PersonaCut {
  const { currency, convert } = journeys.length > 0 ? journeyCurrency(journeys) : { currency: ENTERPRISE_CURRENCY, convert: (v: number) => v };
  const model = getAttributionModel(modelKey);
  const rows = new Map<string, PersonaCutRow>();
  let withoutPersona = 0;
  for (const journey of journeys) {
    const touches = journey.touches.flatMap((t) => (t.personaId ? [{ channelId: t.personaId, at: t.at }] : []));
    if (touches.length === 0) {
      withoutPersona += 1;
      continue;
    }
    for (const share of model.attribute({ campaignId: journey.id, value: convert(journey.value, journey.currency) }, touches)) {
      const row = rows.get(share.channelId) ?? { id: share.channelId, conversions: 0, value: 0 };
      row.conversions += share.weight;
      row.value += share.value;
      rows.set(share.channelId, row);
    }
  }
  return { currency, withoutPersona, rows: [...rows.values()].sort((a, b) => b.value - a.value) };
}

export interface AccountInfluenceRow {
  id: string;
  name: string;
  tier: string;
  brandId: string;
  regionId: string;
  touches: number;
  channels: string[];
  lastTouch: string;
  openPipeline: number;
  wonValue: number;
  currency: string;
  influence: 'Pipeline influenced' | 'Touched, no pipeline';
}

/** Account-level influence: who marketing touched in the period, and the pipeline behind them. */
export function accountInfluence(
  input: Omit<AccountJourneyInput, 'accounts' | 'contacts'> & {
    accounts: readonly Pick<Account, 'id' | 'name' | 'tier' | 'regionId'>[];
    opportunities: readonly Opportunity[];
    brandIds: readonly string[];
    currencyOf: (brandId: string) => string;
  },
  periodId: string,
): AccountInfluenceRow[] {
  const { accounts, touches, opportunities, brandIds, channels, currencyOf } = input;
  const inScope = touches.filter((t) => brandIds.includes(t.brandId) && inPeriod(t.date, periodId));
  const pairs = [...new Set(inScope.map((t) => `${t.accountId}|${t.brandId}`))];
  return pairs.flatMap((pair): AccountInfluenceRow[] => {
    const [accountId, brandId] = pair.split('|');
    const account = accounts.find((a) => a.id === accountId);
    if (!account) return [];
    const own = inScope.filter((t) => t.accountId === accountId && t.brandId === brandId);
    const deals = opportunities.filter((o) => o.accountId === accountId && o.brandId === brandId);
    const worth = (status: 'Open' | 'Won'): number =>
      deals.filter((o) => opportunityStatus(o.stage) === status).reduce((total, o) => total + o.value, 0);
    const openPipeline = worth('Open');
    const wonValue = worth('Won');
    return [{
      id: pair,
      name: account.name,
      tier: account.tier,
      brandId,
      regionId: account.regionId,
      touches: own.length,
      channels: [...new Set(own.map((t) => touchChannelId(t, channels)))],
      lastTouch: own.map((t) => t.date).sort().at(-1) ?? '',
      openPipeline,
      wonValue,
      currency: currencyOf(brandId),
      influence: openPipeline + wonValue > 0 ? 'Pipeline influenced' : 'Touched, no pipeline',
    }];
  }).sort((a, b) => b.openPipeline + b.wonValue - (a.openPipeline + a.wonValue) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* FR-8.1.03 MMM inputs                                                */
/* ------------------------------------------------------------------ */

export const MMM_WEEKS = 52;
/** Below this there is too little history to separate the channels. */
export const MIN_MMM_WEEKS = 26;
export const MMM_CONFIDENCE_PCT = 95;
const MAX_ADSTOCK_DECAY = 0.9;

/** One week of the inputs. A null spend is a week nobody supplied, which blocks a run. */
export interface MmmWeek {
  /** ISO date of the Monday. */
  weekStart: string;
  /** In the set's currency. */
  sales: number | null;
  /** True for a week read from `weeklySalesTotal`, false for seeded back history. */
  actual: boolean;
  /** Average selling price. */
  price: number;
  /** Share of outlets or partners carrying the product, in percent. */
  distributionPct: number;
  /** 1 is an average week. */
  seasonalIndex: number;
  /** By ChannelRegisterEntry id. */
  spend: Record<string, number | null>;
}

/** What the econometrician sets. An empty product is a whole-brand model. */
export interface MmmInputSet {
  id: string;
  name: string;
  brandId: string;
  productId: string;
  currency: string;
  salesSource: string;
  /** The product's share of brand spend. 1 for a whole-brand set. */
  spendShare: number;
  channelIds: string[];
  weeks: MmmWeek[];
  adstockDecay: number;
  usePrice: boolean;
  useDistribution: boolean;
  useSeasonality: boolean;
}

export interface MissingSpend {
  channelId: string;
  weeks: string[];
}

const isHeld = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);

/** FR-8.1.03. Every channel and week with no spend supplied. A zero is a real value. */
export function missingSpendWeeks(set: Pick<MmmInputSet, 'channelIds' | 'weeks'>): MissingSpend[] {
  return set.channelIds.flatMap((channelId) => {
    const weeks = set.weeks.filter((w) => !isHeld(w.spend[channelId])).map((w) => w.weekStart);
    return weeks.length > 0 ? [{ channelId, weeks }] : [];
  });
}

export interface RunBlocker {
  field: 'role' | 'spend' | 'sales' | 'weeks' | 'decay' | 'model';
  message: string;
  /** The weeks at fault, listed on the page. */
  weeks?: string[];
}

/** What stops a run. Empty means it can go. */
export function mmmRunBlockers(
  set: MmmInputSet,
  nameOf: (channelId: string) => string = (id) => id,
  weekLabel: (weekStart: string) => string = (week) => week,
): RunBlocker[] {
  const blockers: RunBlocker[] = missingSpendWeeks(set).map(({ channelId, weeks }) => ({
    field: 'spend',
    message: `${nameOf(channelId)} has no spend for ${weeks.length === 1 ? '1 week' : `${weeks.length} weeks`}: ${weeks.map(weekLabel).join(', ')}.`,
    weeks,
  }));
  const noSales = set.weeks.filter((w) => !isHeld(w.sales)).map((w) => w.weekStart);
  if (noSales.length > 0) {
    blockers.push({ field: 'sales', message: `Sales are missing for: ${noSales.map(weekLabel).join(', ')}.`, weeks: noSales });
  }
  if (set.weeks.length < MIN_MMM_WEEKS) {
    blockers.push({ field: 'weeks', message: `The model needs at least ${MIN_MMM_WEEKS} weeks and this set has ${set.weeks.length}.` });
  }
  if (set.adstockDecay < 0 || set.adstockDecay > MAX_ADSTOCK_DECAY) {
    blockers.push({ field: 'decay', message: `Carry-over must be between 0 and ${MAX_ADSTOCK_DECAY}.` });
  }
  return blockers;
}

export interface MmmSettingsDraft {
  adstockDecay: string;
  usePrice: boolean;
  useDistribution: boolean;
  useSeasonality: boolean;
}

export function validateMmmSettings(draft: MmmSettingsDraft): DraftErrors {
  const decay = Number(draft.adstockDecay);
  if (draft.adstockDecay.trim() === '' || !Number.isFinite(decay) || decay < 0 || decay > MAX_ADSTOCK_DECAY) {
    return { adstockDecay: `Carry-over must be a number between 0 and ${MAX_ADSTOCK_DECAY}.` };
  }
  return {};
}

export const spendFillKey = (channelId: string, weekStart: string): string => `${channelId}|${weekStart}`;

/** Entered amounts, by `spendFillKey`. Blank leaves a week missing. */
export function validateSpendFills(fills: Readonly<Record<string, string>>): DraftErrors {
  const errors: DraftErrors = {};
  for (const [key, raw] of Object.entries(fills)) {
    if (raw.trim() === '') continue;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount < 0) errors[key] = 'Spend must be a number, 0 or more.';
  }
  return errors;
}

/** The weeks with the entered spend written in. Nothing else on the set changes. */
export function applySpendFills(weeks: readonly MmmWeek[], fills: Readonly<Record<string, string>>): MmmWeek[] {
  return weeks.map((week) => {
    const spend = { ...week.spend };
    for (const [key, raw] of Object.entries(fills)) {
      const [channelId, weekStart] = key.split('|');
      if (weekStart === week.weekStart && raw.trim() !== '') spend[channelId] = Number(raw);
    }
    return { ...week, spend };
  });
}

/* ------------------------------------------------------------------ */
/* The regression                                                      */
/* ------------------------------------------------------------------ */

const sumOf = (values: readonly number[]): number => values.reduce((total, v) => total + v, 0);
const meanOf = (values: readonly number[]): number => (values.length > 0 ? sumOf(values) / values.length : 0);

/** Geometric carry-over: this week's spend plus a share of what was still working. */
export function adstock(series: readonly number[], decay: number): number[] {
  const out: number[] = [];
  series.forEach((value, index) => out.push(value + (index > 0 ? decay * out[index - 1] : 0)));
  return out;
}

/** Diminishing returns, so doubling spend does less than double the effect. */
export const saturate = (value: number, scale: number): number => Math.log(1 + value / scale);

/** Two-sided 95% critical value of Student's t, by the Cornish-Fisher expansion. */
export function tCritical95(df: number): number {
  const z = 1.959964;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2);
}

function invert(matrix: readonly number[][]): number[][] | null {
  const size = matrix.length;
  const rows = matrix.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let r = column + 1; r < size; r += 1) if (Math.abs(rows[r][column]) > Math.abs(rows[pivot][column])) pivot = r;
    if (Math.abs(rows[pivot][column]) < 1e-9) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    const lead = rows[column][column];
    rows[column] = rows[column].map((v) => v / lead);
    for (let r = 0; r < size; r += 1) {
      if (r === column) continue;
      const factor = rows[r][column];
      if (factor !== 0) rows[r] = rows[r].map((v, c) => v - factor * rows[column][c]);
    }
  }
  return rows.map((row) => row.slice(size));
}

export interface OlsFit {
  /** The intercept first, then one per column in the order given. */
  coefficients: number[];
  standardErrors: number[];
  fitted: number[];
  observations: number;
  parameters: number;
  degreesOfFreedom: number;
  rSquared: number;
  adjustedRSquared: number;
  /** Root mean squared error, in the units of `y`. */
  rmse: number;
  /** Mean absolute percentage error, in percent. */
  mapePct: number;
  /** Residual standard error, which the forecast interval reads. */
  residualError: number;
  durbinWatson: number;
}

/**
 * Ordinary least squares with an intercept. Columns are centred and scaled first, so a
 * price near 100 and a share near 0.5 stay well conditioned, then the results are mapped
 * back. Null when the columns cannot be separated or there are too few rows.
 */
export function fitOls(columns: readonly (readonly number[])[], y: readonly number[]): OlsFit | null {
  const n = y.length;
  const p = columns.length + 1;
  if (n <= p) return null;
  const means = columns.map(meanOf);
  const scales = columns.map((column, j) => Math.sqrt(meanOf(column.map((v) => (v - means[j]) ** 2))));
  if (scales.some((s) => s < 1e-12)) return null;

  const design = y.map((_, i) => [1, ...columns.map((column, j) => (column[i] - means[j]) / scales[j])]);
  const gram = Array.from({ length: p }, (_, a) =>
    Array.from({ length: p }, (__, b) => design.reduce((total, row) => total + row[a] * row[b], 0)),
  );
  const inverse = invert(gram);
  if (!inverse) return null;
  const moment = Array.from({ length: p }, (_, a) => design.reduce((total, row, i) => total + row[a] * y[i], 0));
  const scaled = inverse.map((row) => row.reduce((total, v, b) => total + v * moment[b], 0));

  const fitted = design.map((row) => row.reduce((total, v, a) => total + v * scaled[a], 0));
  const residuals = y.map((v, i) => v - fitted[i]);
  const rss = sumOf(residuals.map((e) => e ** 2));
  const yMean = meanOf(y);
  const tss = sumOf(y.map((v) => (v - yMean) ** 2));
  const df = n - p;
  const variance = rss / df;

  const slopes = scaled.slice(1).map((g, j) => g / scales[j]);
  const intercept = scaled[0] - sumOf(slopes.map((b, j) => b * means[j]));
  /* The intercept mixes every centred term, so its variance reads the whole covariance. */
  const weights = [1, ...means.map((m, j) => -m / scales[j])];
  const interceptVariance = weights.reduce(
    (total, wa, a) => total + weights.reduce((inner, wb, b) => inner + wa * wb * inverse[a][b], 0),
    0,
  ) * variance;

  const rSquared = tss > 0 ? 1 - rss / tss : 0;
  return {
    coefficients: [intercept, ...slopes],
    standardErrors: [
      Math.sqrt(Math.max(interceptVariance, 0)),
      ...slopes.map((_, j) => Math.sqrt(Math.max(inverse[j + 1][j + 1] * variance, 0)) / scales[j]),
    ],
    fitted,
    observations: n,
    parameters: p,
    degreesOfFreedom: df,
    rSquared,
    adjustedRSquared: 1 - (1 - rSquared) * ((n - 1) / df),
    rmse: Math.sqrt(rss / n),
    mapePct: meanOf(y.map((v, i) => (v !== 0 ? Math.abs(residuals[i] / v) : 0))) * 100,
    residualError: Math.sqrt(variance),
    durbinWatson: rss > 0 ? sumOf(residuals.slice(1).map((e, i) => (e - residuals[i]) ** 2)) / rss : 0,
  };
}

/* ------------------------------------------------------------------ */
/* FR-8.1.03 and FR-8.1.04 The run and its results                     */
/* ------------------------------------------------------------------ */

export const NOT_DISTINGUISHABLE = 'Not distinguishable from zero';
export type ChannelSignal = 'Positive' | 'Negative' | typeof NOT_DISTINGUISHABLE;

/** FR-8.1.04. An interval that touches or crosses zero says nothing either way. */
export function channelSignal(low: number, high: number): ChannelSignal {
  if (low <= 0 && high >= 0) return NOT_DISTINGUISHABLE;
  return low > 0 ? 'Positive' : 'Negative';
}

export interface MmmChannelResult {
  channelId: string;
  spend: number;
  averageWeeklySpend: number;
  /** The scale of the saturation curve: this channel's average carried-over spend. */
  saturationScale: number;
  coefficient: number;
  standardError: number;
  /** 95% interval on the coefficient. */
  coefficientLow: number;
  coefficientHigh: number;
  /** Sales over the window this channel's spend explains, with its 95% interval. */
  contribution: number;
  contributionLow: number;
  contributionHigh: number;
  /** Of modelled sales. */
  sharePct: number;
  /** Contribution per unit of spend. */
  returnOnSpend: number;
  signal: ChannelSignal;
}

/**
 * Report R62. What a reader without spend rights may not have of a channel result: the
 * spend itself and every figure spend can be worked back from. Contribution divided by
 * sales per unit of spend is the spend (EUR 1,107,204 / 4.947 is about EUR 224k), and the
 * interval brackets the contribution, so all four are masked together, on screen, in the
 * sort and in the CSV. The share of sales stays: it names no amount.
 */
export const MMM_SPEND_DERIVED_FIELDS = ['spend', 'contribution', 'contributionLow', 'contributionHigh', 'returnOnSpend'] as const;
export type MmmSpendDerivedField = (typeof MMM_SPEND_DERIVED_FIELDS)[number];

/** A channel result's figure for a reader: the value, or null where spend is hidden from them. */
export function mmmFigure(result: Pick<MmmChannelResult, MmmSpendDerivedField>, field: MmmSpendDerivedField, spendHidden: boolean): number | null {
  return spendHidden ? null : result[field];
}

export interface MmmDriver {
  term: 'Baseline' | 'Price' | 'Distribution' | 'Seasonality';
  coefficient: number;
  standardError: number;
  low: number;
  high: number;
}

/** Report R39: a run can also be sent back for changes or rejected, with a reason. */
export type RunStatus = 'Awaiting approval' | 'Approved' | 'Changes requested' | 'Rejected';

export interface MmmRun {
  id: string;
  inputSetId: string;
  brandId: string;
  productId: string;
  currency: string;
  /** ISO timestamp */
  ranAt: string;
  ranBy: string;
  status: RunStatus;
  approvedBy: string;
  approvedOn: string;
  /** Report R39. Why the run was sent back or rejected, and by whom. */
  decisionNote?: string;
  decidedBy?: string;
  validatedBy: string;
  validatedOn: string;
  adstockDecay: number;
  fit: Omit<OlsFit, 'coefficients' | 'standardErrors' | 'fitted'>;
  drivers: MmmDriver[];
  channels: MmmChannelResult[];
  /** Channels the model could not use, with the reason. */
  dropped: { channelId: string; reason: string }[];
  totalSales: number;
  baseSales: number;
  series: { weekStart: string; actual: number; fitted: number }[];
}

export type MmmRunResult = { ok: true; run: Omit<MmmRun, 'id'> } | { ok: false; blockers: RunBlocker[] };

/** FR-8.1.03. Re-reads every blocker first, so nothing can run past a missing week. */
export function runMmm(
  set: MmmInputSet,
  input: { actorId: string; at?: string; nameOf?: (channelId: string) => string; weekLabel?: (weekStart: string) => string },
): MmmRunResult {
  const { actorId, at = DEMO_NOW_ISO, nameOf, weekLabel } = input;
  const blockers = mmmRunBlockers(set, nameOf, weekLabel);
  if (blockers.length > 0) return { ok: false, blockers };

  const decay = set.adstockDecay;
  const y = set.weeks.map((w) => w.sales ?? 0);
  const dropped: MmmRun['dropped'] = [];
  const drivers = set.channelIds.flatMap((channelId) => {
    const spend = set.weeks.map((w) => w.spend[channelId] ?? 0);
    const carried = adstock(spend, decay);
    const scale = meanOf(carried);
    if (scale <= 0) {
      dropped.push({ channelId, reason: 'No spend in the window.' });
      return [];
    }
    return [{ channelId, spend, scale, column: carried.map((v) => saturate(v, scale)) }];
  });
  const extras: { term: MmmDriver['term']; column: number[] }[] = [
    ...(set.usePrice ? [{ term: 'Price' as const, column: set.weeks.map((w) => w.price) }] : []),
    ...(set.useDistribution ? [{ term: 'Distribution' as const, column: set.weeks.map((w) => w.distributionPct) }] : []),
    ...(set.useSeasonality ? [{ term: 'Seasonality' as const, column: set.weeks.map((w) => w.seasonalIndex) }] : []),
  ];
  const fit = fitOls([...drivers.map((d) => d.column), ...extras.map((e) => e.column)], y);
  if (!fit) {
    return { ok: false, blockers: [{ field: 'model', message: 'The inputs move together too closely to separate, or there are too few weeks for this many inputs.' }] };
  }

  const critical = tCritical95(fit.degreesOfFreedom);
  const totalSales = sumOf(y);
  const channels = drivers.map((driver, index): MmmChannelResult => {
    const coefficient = fit.coefficients[index + 1];
    const standardError = fit.standardErrors[index + 1];
    const coefficientLow = coefficient - critical * standardError;
    const coefficientHigh = coefficient + critical * standardError;
    const exposure = sumOf(driver.column);
    const spend = sumOf(driver.spend);
    const contribution = coefficient * exposure;
    return {
      channelId: driver.channelId,
      spend,
      averageWeeklySpend: spend / set.weeks.length,
      saturationScale: driver.scale,
      coefficient,
      standardError,
      coefficientLow,
      coefficientHigh,
      contribution,
      contributionLow: coefficientLow * exposure,
      contributionHigh: coefficientHigh * exposure,
      sharePct: totalSales > 0 ? (contribution / totalSales) * 100 : 0,
      returnOnSpend: spend > 0 ? contribution / spend : 0,
      signal: channelSignal(coefficientLow, coefficientHigh),
    };
  });
  const driverFrom = (term: MmmDriver['term'], position: number): MmmDriver => {
    const coefficient = fit.coefficients[position];
    const standardError = fit.standardErrors[position];
    return { term, coefficient, standardError, low: coefficient - critical * standardError, high: coefficient + critical * standardError };
  };
  const { coefficients: _c, standardErrors: _s, fitted, ...stats } = fit;

  return {
    ok: true,
    run: {
      inputSetId: set.id,
      brandId: set.brandId,
      productId: set.productId,
      currency: set.currency,
      ranAt: at,
      ranBy: actorId,
      status: 'Awaiting approval',
      approvedBy: '',
      approvedOn: '',
      validatedBy: '',
      validatedOn: '',
      adstockDecay: decay,
      fit: stats,
      drivers: [driverFrom('Baseline', 0), ...extras.map((e, i) => driverFrom(e.term, drivers.length + 1 + i))],
      channels,
      dropped,
      totalSales,
      baseSales: totalSales - sumOf(channels.map((c) => c.contribution)),
      series: set.weeks.map((w, i) => ({ weekStart: w.weekStart, actual: y[i], fitted: fitted[i] })),
    },
  };
}

export const approvalPatch = (actorId: string, at: string = TODAY): Pick<MmmRun, 'status' | 'approvedBy' | 'approvedOn'> => ({
  status: 'Approved',
  approvedBy: actorId,
  approvedOn: at,
});

/**
 * Report R38, R39. Why this person cannot decide this run, or null: the analytics director
 * decides, never the person who ran it.
 */
export function runDecisionBlock(run: Pick<MmmRun, 'status' | 'ranBy'>, actor: { id: string; role: AppRole }): string | null {
  if (run.status !== 'Awaiting approval') return 'This run is not waiting on a decision.';
  if (isOwnDecision(actor.id, run.ranBy)) return OWN_DECISION_REFUSAL;
  return canApproveRun(actor.role) ? null : 'Only the analytics director decides a model run.';
}

/** Report R39. Approve a run, send it back for changes or reject it; the last two say why. */
export function decideRun(
  run: Pick<MmmRun, 'status' | 'ranBy'>,
  verdict: ReviewVerdict,
  actor: { id: string; role: AppRole },
  note: string,
  at: string = TODAY,
): { ok: true; patch: Partial<MmmRun> } | { ok: false; error: string } {
  const blocked = runDecisionBlock(run, actor);
  if (blocked) return { ok: false, error: blocked };
  const problem = verdictNoteProblem(verdict, note);
  if (problem) return { ok: false, error: problem };
  if (verdict === 'Approved') return { ok: true, patch: approvalPatch(actor.id, at) };
  return { ok: true, patch: { status: verdict, decisionNote: note.trim(), decidedBy: actor.id } };
}

export const validationPatch = (actorId: string, at: string = TODAY): Pick<MmmRun, 'validatedBy' | 'validatedOn'> => ({
  validatedBy: actorId,
  validatedOn: at,
});

/* WF-010 step 9, ATTR-005: the MMM run's hand-offs, in the bell. */

export const MMM_ASK_PREFIX = 'NTF-MMM-ASK-';
export const MMM_APPROVED_PREFIX = 'NTF-MMM-OK-';
/** Told with the run's author when a run is approved, on the brands they hold. */
export const PERFORMANCE_ANALYST_ROLE: AppRole = 'Performance Marketing Analyst';

type RunPerson = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds'>;

const runNotice = (id: string, recipientId: string, kind: Notification['notifKind'], runId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId: recipientId, notifKind: kind, subjectEntity: 'MetricResult', subjectId: runId, message, read: false, at, createdAt: at, updatedAt: at,
});

const runLabel = (run: Pick<MmmRun, 'ranAt'>, brandName: string) => `MMM run of ${fmtDateShort(run.ranAt)} for ${brandName}`;

/**
 * Every run waiting on approval is in the CMO's bell once: "MMM run of Oct 30 for Sparkle Dish
 * is waiting on your approval." The person who ran it is not asked to approve it.
 */
export function mmmApprovalAsks(input: {
  runs: readonly Pick<MmmRun, 'id' | 'brandId' | 'ranAt' | 'ranBy' | 'status'>[];
  people: readonly RunPerson[];
  brandName: (brandId: string) => string;
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { runs, people, brandName, existingIds, at } = input;
  const approvers = people.filter((p) => canApproveRun(p.role));
  return runs.flatMap((run) => run.status !== 'Awaiting approval' ? [] : approvers.flatMap((p) => {
    const id = `${MMM_ASK_PREFIX}${run.id}-${p.id}`;
    if (p.id === run.ranBy || !p.brandIds.includes(run.brandId) || existingIds.includes(id)) return [];
    return [runNotice(id, p.id, 'approval-due', run.id, `${runLabel(run, brandName(run.brandId))} is waiting on your approval.`, at)];
  }));
}

/**
 * After approval, the run's author and the brand's Performance Marketing Analysts hear: "MMM
 * run of Oct 30 for Sparkle Dish was approved by Chief Marketing Officer, Meridian. It is ready
 * to publish." The approver is not told of their own decision.
 */
export function mmmApprovedNotices(input: {
  run: Pick<MmmRun, 'id' | 'brandId' | 'ranAt' | 'ranBy'>;
  actorId: string;
  people: readonly RunPerson[];
  brandName: string;
  existingIds: readonly string[];
  at: string;
}): Notification[] {
  const { run, actorId, people, brandName, existingIds, at } = input;
  const approver = people.find((p) => p.id === actorId)?.name ?? actorId;
  const message = `${runLabel(run, brandName)} was approved by ${approver}. It is ready to publish.`;
  const ids = [
    run.ranBy,
    ...people.filter((p) => p.role === PERFORMANCE_ANALYST_ROLE && p.brandIds.includes(run.brandId)).map((p) => p.id),
  ].filter((id, i, all) => id && id !== actorId && all.indexOf(id) === i);
  return ids
    .map((id) => runNotice(`${MMM_APPROVED_PREFIX}${run.id}-${id}`, id, 'assignment', run.id, message, at))
    .filter((n) => !existingIds.includes(n.id));
}

/** ATTR-005. The step owners, by the name of the person who holds the role. */
export function runSignoffNames(people: readonly Pick<Stakeholder, 'name' | 'role'>[]): { director: string; finance: string } {
  const holder = (role: AppRole) => people.find((p) => p.role === role)?.name;
  return {
    director: holder(ANALYTICS_DIRECTOR_ROLE) ?? 'the CMO',
    finance: `${holder(FINANCE_VALIDATOR_ROLE) ?? 'the Chief Executive'} (acting as CFO)`,
  };
}

/** Newest first, with the id as the tie-break so two runs on one clock still order. */
export function runsNewestFirst<T extends Pick<MmmRun, 'id' | 'ranAt'>>(runs: readonly T[]): T[] {
  return [...runs].sort((a, b) => b.ranAt.localeCompare(a.ranAt, DEFAULT_LOCALE) || b.id.localeCompare(a.id, DEFAULT_LOCALE));
}

/** The run a set's results read: the newest approved one, else the newest. */
export function currentRun(runs: readonly MmmRun[], inputSetId: string): MmmRun | undefined {
  const own = runsNewestFirst(runs.filter((r) => r.inputSetId === inputSetId));
  return own.find((r) => r.status === 'Approved') ?? own[0];
}

export interface ResponsePoint {
  /** Multiple of the channel's average weekly spend. */
  multiple: number;
  weeklySpend: number;
  response: number;
  low: number;
  high: number;
}

/** FR-8.1.04. Weekly sales response at a steady spend, from nothing to twice the average. */
export function responseCurve(channel: MmmChannelResult, decay: number, steps = 20): ResponsePoint[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const multiple = (index / steps) * 2;
    const weeklySpend = channel.averageWeeklySpend * multiple;
    const exposure = saturate(weeklySpend / (1 - decay), channel.saturationScale);
    return {
      multiple,
      weeklySpend,
      response: channel.coefficient * exposure,
      low: channel.coefficientLow * exposure,
      high: channel.coefficientHigh * exposure,
    };
  });
}

/** Shares further apart than this, in percentage points, get a reconciliation note. */
export const RECONCILIATION_LEVEL_PTS = 10;

export interface MtaComparisonRow {
  id: string;
  name: string;
  mmmSharePct: number | null;
  mtaSharePct: number | null;
  differencePts: number | null;
  flagged: boolean;
  signal: ChannelSignal | null;
  note: string;
}

/** FR-8.1.04. Why the two readings differ, and what to do next. */
export function reconciliationNote(input: {
  name: string;
  differencePts: number;
  model: string;
  signal: ChannelSignal;
}): string {
  const { name, differencePts, model, signal } = input;
  const gap = Math.abs(differencePts).toFixed(1);
  const reason = differencePts > 0
    ? `MMM gives ${name} ${gap} points more than ${model}. Touch tracking misses effects without a click, such as reach, so check touch coverage before moving budget.`
    : `MMM gives ${name} ${gap} points less than ${model}. Touch credit can include conversions that would have happened anyway, so confirm with an incrementality test.`;
  return signal === NOT_DISTINGUISHABLE ? `${reason} The MMM estimate is not distinguishable from zero, so treat it as unproven.` : reason;
}

/**
 * FR-8.1.04. Shares are compared on the channels the model holds, so neither side is
 * marked down for a channel the other cannot see. A channel with credit but no spend in
 * the model is listed and left uncompared rather than flagged.
 */
export function compareMmmWithMta(input: {
  run: Pick<MmmRun, 'channels'>;
  /** Conversions credited by the brand's default model, by register channel id. */
  mtaCredit: Readonly<Record<string, number>>;
  modelName: string;
  nameOf: (channelId: string) => string;
  levelPts?: number;
}): MtaComparisonRow[] {
  const { run, mtaCredit, modelName, nameOf, levelPts = RECONCILIATION_LEVEL_PTS } = input;
  const inModel = new Set(run.channels.map((c) => c.channelId));
  const mmmTotal = sumOf(run.channels.map((c) => Math.max(c.contribution, 0)));
  const mtaTotal = sumOf(run.channels.map((c) => mtaCredit[c.channelId] ?? 0));

  const compared = run.channels.map((channel): MtaComparisonRow => {
    const name = nameOf(channel.channelId);
    const mmmSharePct = mmmTotal > 0 ? (Math.max(channel.contribution, 0) / mmmTotal) * 100 : 0;
    if (mtaTotal <= 0) {
      return { id: channel.channelId, name, mmmSharePct, mtaSharePct: null, differencePts: null, flagged: false, signal: channel.signal, note: 'No touch-based credit to compare with yet.' };
    }
    const mtaSharePct = ((mtaCredit[channel.channelId] ?? 0) / mtaTotal) * 100;
    const differencePts = mmmSharePct - mtaSharePct;
    const flagged = Math.abs(differencePts) > levelPts;
    return {
      id: channel.channelId,
      name,
      mmmSharePct,
      mtaSharePct,
      differencePts,
      flagged,
      signal: channel.signal,
      note: flagged ? reconciliationNote({ name, differencePts, model: modelName, signal: channel.signal }) : '',
    };
  });
  const outside = Object.entries(mtaCredit)
    .filter(([id, credit]) => credit > 0 && !inModel.has(id))
    .map(([id]): MtaComparisonRow => ({
      id,
      name: nameOf(id),
      mmmSharePct: null,
      mtaSharePct: null,
      differencePts: null,
      flagged: false,
      signal: null,
      note: 'Has touch-based credit but no spend in this model, so the two cannot be compared.',
    }));
  return [...compared.sort((a, b) => Math.abs(b.differencePts ?? 0) - Math.abs(a.differencePts ?? 0)), ...outside];
}

/** Credit by channel across the periods MTA holds, for comparison with a year of MMM. */
export function mtaCreditByChannel(
  records: AttributionRecords,
  campaignIds: readonly string[],
  modelKey: AttributionModelKey,
): Record<string, number> {
  const { db, channels, results, retailRows, conversions } = records;
  const credit: Record<string, number> = {};
  for (const channel of channels) {
    if (attributionSources(channel, conversions).length === 0) continue;
    const total = sumOf(MIX_PERIODS.map((p) =>
      attributionTotals({ db, channel, campaignIds, periodId: p.id, modelKey, results, retailRows, conversions }).credited,
    ));
    if (total > 0) credit[channel.id] = total;
  }
  return credit;
}

/* ------------------------------------------------------------------ */
/* FR-8.1.05 Forecast                                                  */
/* ------------------------------------------------------------------ */

export interface ForecastScenario {
  id: string;
  name: string;
  description: string;
  spendChangePct: number;
  /** The spend change reaches paid channels only. */
  paidOnly: boolean;
  priceChangePct: number;
  distributionChangePts: number;
}

export const CURRENT_PLAN: ForecastScenario = {
  id: 'current-plan',
  name: 'Current plan',
  description: 'The channel plan as it stands, with price and distribution held.',
  spendChangePct: 0,
  paidOnly: false,
  priceChangePct: 0,
  distributionChangePts: 0,
};

export const FORECAST_SCENARIOS: readonly ForecastScenario[] = [
  { ...CURRENT_PLAN, id: 'paid-up', name: 'Paid media up 20%', description: 'Every paid channel gets 20% more than planned.', spendChangePct: 20, paidOnly: true },
  { ...CURRENT_PLAN, id: 'all-down', name: 'All spend down 15%', description: 'Every channel gets 15% less than planned.', spendChangePct: -15 },
  { ...CURRENT_PLAN, id: 'price-up', name: 'Price up 3%', description: 'Plan spend, with the average price 3% higher.', priceChangePct: 3 },
  { ...CURRENT_PLAN, id: 'distribution-up', name: 'Distribution up 5 points', description: 'Plan spend, with five more points of distribution.', distributionChangePts: 5 },
];

export interface ForecastQuarter {
  id: string;
  label: string;
  weekStarts: string[];
}

export function nextQuarter(periodId: string = CURRENT_MIX_PERIOD.id): ForecastQuarter {
  const [year, quarter] = periodId.split('-Q').map(Number);
  const id = quarter === 4 ? `${year + 1}-Q1` : `${year}-Q${quarter + 1}`;
  return { id, label: `Q${id.slice(-1)} ${id.slice(0, 4)}`, weekStarts: mondaysIn(id) };
}

/** The plan's weekly spend per channel: its live lines spread over the quarter. */
export function planWeeklySpend(
  set: Pick<MmmInputSet, 'brandId' | 'channelIds' | 'spendShare'>,
  lines: readonly Pick<ChannelLine, 'brandId' | 'channelId' | 'budget'>[],
  weeks: number,
): Record<string, number> {
  return Object.fromEntries(set.channelIds.map((channelId) => {
    const planned = lines.filter((l) => l.brandId === set.brandId && l.channelId === channelId).reduce((total, l) => total + l.budget, 0);
    return [channelId, (planned * set.spendShare) / weeks];
  }));
}

export interface ForecastSide {
  sales: number;
  salesLow: number;
  salesHigh: number;
  /** Null where pipeline does not apply. */
  pipeline: number | null;
  spend: number;
}

export interface ForecastResult {
  quarter: ForecastQuarter;
  runId: string;
  /** FR-8.1.05. Shown with every forecast. */
  lastRunAt: string;
  runStatus: RunStatus;
  currency: string;
  plan: ForecastSide;
  scenario: ForecastSide;
  weeks: { weekStart: string; plan: number; scenario: number }[];
  assumptions: string[];
  pipelineNote: string;
}

const TRAILING_WEEKS = 13;

export function forecast(input: {
  run: MmmRun;
  set: MmmInputSet;
  lines: readonly Pick<ChannelLine, 'brandId' | 'channelId' | 'budget'>[];
  channels: readonly Pick<ChannelRegisterEntry, 'id' | 'name' | 'peso'>[];
  scenario: ForecastScenario;
  /** Open opportunities on the brand. Null where the brand has no pipeline to carry. */
  openPipeline: number | null;
  periodId?: string;
}): ForecastResult {
  const { run, set, lines, channels, scenario, openPipeline, periodId } = input;
  const quarter = nextQuarter(periodId);
  const plan = planWeeklySpend(set, lines, quarter.weekStarts.length);
  const latest = set.weeks[set.weeks.length - 1];
  const decay = run.adstockDecay;
  const driver = (term: MmmDriver['term']): number => run.drivers.find((d) => d.term === term)?.coefficient ?? 0;
  const seasonOf = (weekStart: string): number =>
    set.weeks.find((w) => w.weekStart === plusDays(weekStart, -364))?.seasonalIndex ?? 1;
  const isPaid = (channelId: string): boolean => channels.find((c) => c.id === channelId)?.peso === 'Paid';

  const project = (chosen: ForecastScenario) => {
    const spendOf = (channelId: string): number =>
      (plan[channelId] ?? 0) * (!chosen.paidOnly || isPaid(channelId) ? 1 + chosen.spendChangePct / 100 : 1);
    const media = sumOf(run.channels.map((c) => c.coefficient * saturate(spendOf(c.channelId) / (1 - decay), c.saturationScale)));
    const price = driver('Price') * latest.price * (1 + chosen.priceChangePct / 100);
    const distribution = driver('Distribution') * (latest.distributionPct + chosen.distributionChangePts);
    const weeks = quarter.weekStarts.map((weekStart) => driver('Baseline') + media + price + distribution + driver('Seasonality') * seasonOf(weekStart));
    return { weeks, spend: sumOf(set.channelIds.map(spendOf)) * quarter.weekStarts.length };
  };

  const trailing = sumOf(set.weeks.slice(-TRAILING_WEEKS).map((w) => w.sales ?? 0));
  const coverage = openPipeline !== null && openPipeline > 0 && trailing > 0 ? openPipeline / trailing : null;
  const half = tCritical95(run.fit.degreesOfFreedom) * run.fit.residualError * Math.sqrt(quarter.weekStarts.length);
  const side = (projected: { weeks: number[]; spend: number }): ForecastSide => {
    const sales = sumOf(projected.weeks);
    return {
      sales,
      salesLow: sales - half,
      salesHigh: sales + half,
      pipeline: coverage === null ? null : coverage * sales,
      spend: projected.spend,
    };
  };

  const base = project(CURRENT_PLAN);
  const chosen = project(scenario);
  const money = (value: number): string => fmtMoney(value, set.currency);
  const reach = scenario.paidOnly ? 'paid channels' : 'all channels';
  const assumptions = [
    `Model run ${fmtDateShort(run.ranAt)}, R-squared ${run.fit.rSquared.toFixed(3)}, carry-over ${run.adstockDecay.toFixed(2)}.`,
    `Plan spend of ${money(base.spend)} for ${quarter.label}, from the live channel lines spread evenly over ${quarter.weekStarts.length} weeks${set.spendShare < 1 ? `, at this product's ${(set.spendShare * 100).toFixed(1)}% share of brand spend` : ''}.`,
    `Spend holds steady through the quarter, so carry-over has settled.`,
    `Average price stays at ${fmtMoneyIn(latest.price, set.currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} and distribution at ${latest.distributionPct.toFixed(1)}%.`,
    `Seasonality repeats the same weeks last year.`,
    ...(scenario.id === CURRENT_PLAN.id ? [] : [
      `Scenario: ${scenario.name}.`,
      ...(scenario.spendChangePct !== 0 ? [`Spend on ${reach} changes by ${scenario.spendChangePct}%.`] : []),
      ...(scenario.priceChangePct !== 0 ? [`Price changes by ${scenario.priceChangePct}%.`] : []),
      ...(scenario.distributionChangePts !== 0 ? [`Distribution changes by ${scenario.distributionChangePts} points.`] : []),
    ]),
    `The range is the ${MMM_CONFIDENCE_PCT}% band from weekly model error, and leaves out uncertainty in the coefficients.`,
    ...(coverage === null ? [] : [`Pipeline holds today's coverage of ${coverage.toFixed(2)} times the last ${TRAILING_WEEKS} weeks of sales.`]),
  ];

  return {
    quarter,
    runId: run.id,
    lastRunAt: run.ranAt,
    runStatus: run.status,
    currency: set.currency,
    plan: side(base),
    scenario: side(chosen),
    weeks: quarter.weekStarts.map((weekStart, index) => ({ weekStart, plan: base.weeks[index], scenario: chosen.weeks[index] })),
    assumptions,
    pipelineNote: coverage === null
      ? openPipeline === null ? 'Pipeline does not apply here: B2C is measured as revenue.' : `No open ${term('pipeline')} on this brand to project from.`
      : '',
  };
}

/* ------------------------------------------------------------------ */
/* FR-8.1.06 Confidence labels and publishing                          */
/* ------------------------------------------------------------------ */

export type FigureKind = 'Attribution' | 'MMM' | 'Forecast' | 'Adjustment';

/** An analyst's own number. It stays unpublished until someone labels it. */
export interface FigureAdjustment {
  id: string;
  brandId: string;
  title: string;
  value: number;
  currency: string;
  unit: MeasureUnit | '';
  kpiId: string;
  periodId: string;
  label: ConfidenceLabel | null;
  rationale: string;
  enteredBy: string;
  /** ISO date */
  enteredOn: string;
  /** Report R33. The second person who confirmed the figure; cleared when it is edited. */
  confirmedBy?: string;
  confirmedOn?: string;
}

/**
 * Report R33. A manual figure stays within this share of the brand's modelled sales, either
 * way, and a second person with publishing rights confirms it before it can be published.
 */
export const ADJUSTMENT_LIMIT_PCT = 10;

/** Report R33. The largest manual figure for a brand, either way: a share of its approved model's sales. */
export function adjustmentBound(brandId: string, runs: readonly Pick<MmmRun, 'brandId' | 'status' | 'totalSales'>[]): number | null {
  const run = runs.find((r) => r.brandId === brandId && r.status === 'Approved');
  return run ? Math.round((Math.abs(run.totalSales) * ADJUSTMENT_LIMIT_PCT) / 100) : null;
}

/** Report R33. Why this person cannot confirm the figure, or null. */
export function confirmAdjustmentRefusal(adjustment: Pick<FigureAdjustment, 'enteredBy' | 'confirmedBy'>, role: AppRole, actorId: string): string | null {
  if (!canPublishFigures(role)) return 'Only the data analyst or the analytics director confirms figures.';
  if (adjustment.confirmedBy) return 'This figure is confirmed already.';
  if (isOwnDecision(actorId, adjustment.enteredBy)) return 'A second person confirms a manual figure: not the one who entered it.';
  return null;
}

export interface PublishableFigure {
  id: string;
  kind: FigureKind;
  title: string;
  brandId: string;
  value: number | null;
  currency: string;
  /** SC-07. */
  unit: MeasureUnit | '';
  /** The dictionary KPI a test must stand behind. Empty leaves the number unlabelled. */
  kpiId: string;
  periodLabel: string;
  /** The run behind a modelled figure. */
  runId: string;
  manualLabel: ConfidenceLabel | null;
  rationale: string;
  /** Report R33. A manual figure's bound, either way, and its second person. */
  bound?: number | null;
  confirmedBy?: string;
}

/** What reached the scorecard. Later changes to the model leave it as it was. */
export interface FigurePublication {
  id: string;
  figureId: string;
  kind: FigureKind;
  title: string;
  brandId: string;
  value: number;
  currency: string;
  unit: MeasureUnit;
  kpiId: string;
  kpiVersion: number;
  label: ConfidenceLabel;
  periodLabel: string;
  runId: string;
  publishedBy: string;
  /** ISO timestamp */
  publishedAt: string;
}

const kpiApplies = (applies: ModelApplicability, model: BusinessModel): boolean =>
  applies === 'both' || model === 'mixed' || applies === model;

/**
 * The dictionary KPI a money figure sits under: the first currency KPI for the brand's
 * model. That is Pipeline created for B2B. The dictionary holds no revenue KPI for B2C,
 * so a B2C figure takes the nearest one until the analytics director adds one.
 */
export function figureKpi(model: BusinessModel, dictionary: readonly GovernedKpi[]): GovernedKpi | undefined {
  return currentKpis(dictionary).find((k) => k.format === 'currency' && kpiApplies(k.applies, model));
}

/**
 * FR-8.1.06. A manual number states its own label. Anything else takes it from
 * `confidenceFor`, as a scorecard cell does: Tested when a significant test stands behind
 * the KPI on this brand, otherwise Modelled. No KPI means nothing to read a label from.
 */
export function figureConfidence(
  figure: Pick<PublishableFigure, 'kind' | 'kpiId' | 'brandId' | 'manualLabel'>,
  tests: readonly LoopTest[],
): ConfidenceLabel | null {
  if (figure.kind === 'Adjustment') return figure.manualLabel;
  return figure.kpiId ? confidenceFor(figure.kpiId, figure.brandId, [...tests]) : null;
}

export interface FigureBlocker {
  field: 'role' | 'figure' | 'unit' | 'kpiId' | 'confidence' | 'rationale' | 'run' | 'published' | 'confirmation';
  message: string;
}

export interface PublishContext {
  role: AppRole;
  tests: readonly LoopTest[];
  dictionary: readonly GovernedKpi[];
  runs: readonly Pick<MmmRun, 'id' | 'status'>[];
  publications: readonly Pick<FigurePublication, 'figureId' | 'value' | 'label'>[];
}

/** FR-8.1.06 with SC-07 and FR-8.3.01, in the scorecard's words. Empty means it may publish. */
export function figureBlockers(figure: PublishableFigure, ctx: PublishContext): FigureBlocker[] {
  const blockers: FigureBlocker[] = [];
  if (!canPublishFigures(ctx.role)) {
    blockers.push({ field: 'role', message: 'Only the data analyst or the analytics director publishes figures.' });
  }
  if (figure.value === null) blockers.push({ field: 'figure', message: 'There is no figure to publish.' });
  if (!figure.unit) blockers.push({ field: 'unit', message: 'This number has no unit label, so it cannot be published.' });
  if (figure.kpiId && !currentKpi([...ctx.dictionary], figure.kpiId)) {
    blockers.push({ field: 'kpiId', message: `${figure.kpiId} is not in the KPI dictionary, so this number cannot be published.` });
  }
  const label = figureConfidence(figure, ctx.tests);
  if (!label) blockers.push({ field: 'confidence', message: 'This number has no confidence label, so it cannot be published.' });
  if (figure.kind === 'Adjustment') {
    if (label && label !== 'Judgement') blockers.push({ field: 'confidence', message: 'A manual figure can only carry the Judgement label.' });
    if (!figure.rationale.trim()) blockers.push({ field: 'rationale', message: 'Say what the judgement rests on.' });
    /* Report R33: bounded, and confirmed by a second person, before it reaches the scorecard. */
    if (figure.value !== null && !Number.isFinite(figure.value)) blockers.push({ field: 'figure', message: 'The figure is not a number.' });
    else if (figure.value !== null && figure.bound != null && Math.abs(figure.value) > figure.bound) {
      blockers.push({ field: 'figure', message: `A manual figure stays within ${ADJUSTMENT_LIMIT_PCT}% of the brand's modelled sales, either way.` });
    }
    if (!figure.confirmedBy) blockers.push({ field: 'confirmation', message: 'A second person confirms a manual figure before it is published.' });
  }
  if (figure.runId && ctx.runs.find((r) => r.id === figure.runId)?.status !== 'Approved') {
    blockers.push({ field: 'run', message: 'The analytics director has not approved this model run.' });
  }
  if (ctx.publications.some((p) => p.figureId === figure.id && p.value === figure.value && p.label === label)) {
    blockers.push({ field: 'published', message: 'This number is already on the scorecard.' });
  }
  return blockers;
}

export type PublishResult =
  | { ok: true; record: Omit<FigurePublication, 'id'> }
  | { ok: false; blockers: FigureBlocker[] };

/** Re-reads the gate at the moment of writing, so no button can get a number past it. */
export function publishFigure(
  figure: PublishableFigure,
  ctx: PublishContext,
  actorId: string,
  at: string = DEMO_NOW_ISO,
): PublishResult {
  const blockers = figureBlockers(figure, ctx);
  const label = figureConfidence(figure, ctx.tests);
  if (blockers.length > 0 || !label || figure.value === null || !figure.unit) return { ok: false, blockers };
  return {
    ok: true,
    record: {
      figureId: figure.id,
      kind: figure.kind,
      title: figure.title,
      brandId: figure.brandId,
      value: figure.value,
      currency: figure.currency,
      unit: figure.unit,
      kpiId: figure.kpiId,
      kpiVersion: currentKpi([...ctx.dictionary], figure.kpiId)?.version ?? 0,
      label,
      periodLabel: figure.periodLabel,
      runId: figure.runId,
      publishedBy: actorId,
      publishedAt: at,
    },
  };
}

export interface AdjustmentDraft {
  title: string;
  value: string;
  label: ConfidenceLabel | '';
  rationale: string;
}

/**
 * Saving a draft needs a title and a sound number. The label is the publish gate's job.
 * Report R33: a plain number within the brand's bound, when one is known.
 */
export function validateAdjustment(draft: AdjustmentDraft, bound: number | null = null): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.title.trim()) errors.title = 'Name the figure.';
  const text = draft.value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) errors.value = 'Enter the figure as a number.';
  else if (bound !== null && Math.abs(Number(text)) > bound) {
    errors.value = `A manual figure stays within ${ADJUSTMENT_LIMIT_PCT}% of the brand's modelled sales, either way.`;
  }
  return errors;
}

export function figureFromAdjustment(adjustment: FigureAdjustment, bound: number | null = null): PublishableFigure {
  return {
    id: adjustment.id,
    kind: 'Adjustment',
    title: adjustment.title,
    brandId: adjustment.brandId,
    value: adjustment.value,
    currency: adjustment.currency,
    unit: adjustment.unit,
    kpiId: adjustment.kpiId,
    periodLabel: periodLabel(adjustment.periodId),
    runId: '',
    manualLabel: adjustment.label,
    rationale: adjustment.rationale,
    bound,
    ...(adjustment.confirmedBy ? { confirmedBy: adjustment.confirmedBy } : {}),
  };
}

/** A brand's attribution total, ready for the gate. The id holds the period and the model. */
export function attributionFigure(input: {
  brandId: string;
  model: BusinessModel;
  currency: string;
  periodId: string;
  modelKey: AttributionModelKey;
  value: number | null;
  dictionary: readonly GovernedKpi[];
}): PublishableFigure {
  const { brandId, model, currency, periodId, modelKey, value, dictionary } = input;
  const kpi = figureKpi(model, dictionary);
  return {
    id: `ATT-${brandId}-${periodId}-${modelKey}`,
    kind: 'Attribution',
    title: `${attributionLens(model).valueLabel}, ${modelLabel(modelKey).toLowerCase()} model`,
    brandId,
    value,
    currency,
    unit: kpi?.units[0] ?? '',
    kpiId: kpi?.kpiId ?? '',
    periodLabel: periodLabel(periodId),
    runId: '',
    manualLabel: null,
    rationale: '',
  };
}

/** The two figures a run offers: what marketing contributed, and next quarter's sales. */
export function runFigures(input: {
  run: MmmRun;
  setName: string;
  model: BusinessModel;
  forecastSales: number | null;
  quarterLabel: string;
  dictionary: readonly GovernedKpi[];
}): PublishableFigure[] {
  const { run, setName, model, forecastSales, quarterLabel, dictionary } = input;
  const kpi = figureKpi(model, dictionary);
  const base = {
    brandId: run.brandId,
    currency: run.currency,
    unit: kpi?.units[0] ?? ('' as const),
    kpiId: kpi?.kpiId ?? '',
    runId: run.id,
    manualLabel: null,
    rationale: '',
  };
  const latest = run.series[run.series.length - 1];
  const window = latest ? `${run.series.length} weeks to ${fmtDateShort(latest.weekStart)}` : '';
  return [
    { ...base, id: `MMM-${run.id}`, kind: 'MMM', title: `Marketing contribution, ${setName}`, value: sumOf(run.channels.map((c) => c.contribution)), periodLabel: window },
    { ...base, id: `FCT-${run.id}`, kind: 'Forecast', title: `Sales forecast, ${setName}`, value: forecastSales, periodLabel: quarterLabel },
  ];
}

/* ------------------------------------------------------------------ */
/* Reading it together                                                 */
/* ------------------------------------------------------------------ */

export interface JourneyRecords extends AttributionRecords, Omit<AccountJourneyInput, 'channels' | 'accounts'> {
  accounts: readonly Account[];
  opportunities: readonly Opportunity[];
  purchases: readonly PurchaseRecord[];
  partnerOrders: readonly PartnerOrder[];
  relationships: readonly BrandRelationship[];
  pack: DemoPackId;
  currencyOf: (brandId: string) => string;
}

export interface JourneySet {
  /** B2B conversions. */
  accounts: Journey[];
  /** B2C purchases. */
  profiles: Journey[];
  /** B2B opportunities. */
  pipeline: Journey[];
}

/** Every journey in scope for a period. Brand always, region where the record carries one. */
export function journeysFor(
  records: JourneyRecords,
  brandIds: readonly string[],
  periodId: string,
  regionId?: string,
): JourneySet {
  const inScope = (journey: Journey): boolean =>
    brandIds.includes(journey.brandId) && (!regionId || journey.regionId === regionId || journey.regionId === '');
  return {
    accounts: accountJourneys(records, periodId).filter(inScope),
    profiles: profileJourneys(records, periodId).filter(inScope),
    pipeline: pipelineJourneys(records, periodId).filter(inScope),
  };
}

export function brandRollupRows(input: {
  records: JourneyRecords;
  brandIds: readonly string[];
  campaignIdsOf: (brandId: string) => string[];
  periodId: string;
  settings: readonly BrandModelSetting[];
  modelOf: (brandId: string) => BusinessModel;
  nameOf: (brandId: string) => string;
  regionId?: string;
}): BrandRollupRow[] {
  const { records, brandIds, campaignIdsOf, periodId, settings, modelOf, nameOf, regionId } = input;
  return brandIds.map((brandId): BrandRollupRow => {
    const model = modelOf(brandId);
    const defaultModel = defaultModelOf(settings, brandId, model);
    const { totals } = modelComparison(records, campaignIdsOf(brandId), periodId);
    const journeys = journeysFor(records, [brandId], periodId, regionId);
    const value = [...journeys.pipeline, ...journeys.profiles].reduce((total, j) => total + j.value, 0);
    return {
      id: brandId,
      name: nameOf(brandId),
      model,
      defaultModel,
      credited: totals,
      defaultCredited: totals[defaultModel],
      value,
      currency: records.currencyOf(brandId),
    };
  });
}

/** The header tiles, each with its definition, unit, period, refresh, source and label. */
export function attributionTiles(input: {
  lens: AttributionLens;
  credited: number;
  modelName: string;
  value: number;
  currency: string;
  periodId: string;
  run: MmmRun | undefined;
  /** Names the set behind the two model tiles, which read one set even in a roll-up. */
  setName: string;
  forecastResult: ForecastResult | null;
  confidence: ConfidenceLabel | null;
}): GovernedTileView[] {
  const { lens, credited, modelName, value, currency, periodId, run, setName, forecastResult, confidence } = input;
  /* ATTR-001. A company that reads its money as one total shows the currency alone. */
  const moneyUnit = (code: string): string => (lens.moneyPerUnit ? `${shownCurrency(code)} per ${lens.unit}` : shownCurrency(code));
  const base = {
    version: 1,
    status: 'No target' as const,
    trend: null,
    periodLabel: periodLabel(periodId),
    lastRefreshAt: DEMO_NOW_ISO,
    stale: false,
    confidence,
  };
  return [
    {
      ...base,
      name: 'Conversions credited',
      definition: 'Conversions in the period credited to a channel; the channel pages show the same figure.',
      formula: 'Delivery credit + connector conversions + AdTech conversions',
      unitLabel: `conversions, ${modelName.toLowerCase()} model`,
      valueText: Math.round(credited).toLocaleString(DEFAULT_LOCALE),
      /* Credit is an allocation, so no test stands behind it whatever the KPI's label. */
      confidence: 'Modelled',
      sourceLabel: 'Seed metrics, connector results and AdTech conversions; simulated',
    },
    {
      ...base,
      name: lens.valueLabel,
      definition: lens.showsPipeline && !lens.showsRevenue
        ? 'Open and won opportunities with a marketing touch on the account in the period.'
        : 'Value on journeys that reached a conversion in the period, spread across their touches.',
      formula: `Sum of ${term('opportunity')} value and purchase amount`,
      unitLabel: moneyUnit(currency),
      valueText: fmtMoney(value, currency),
      valueHint: moneyHint(value, currency),
      sourceLabel: `CRM ${term('opportunities')} and purchases; simulated`,
    },
    {
      ...base,
      name: 'Model fit',
      definition: 'Share of the weekly variation in sales the latest MMM run explains.',
      formula: 'R-squared of the regression',
      unitLabel: run ? `R-squared, ${run.fit.observations} weeks, ${setName}` : 'R-squared',
      valueText: run ? run.fit.rSquared.toFixed(3) : 'No run yet',
      confidence: 'Modelled',
      periodLabel: run ? `Run ${fmtDateShort(run.ranAt)}` : 'No run yet',
      lastRefreshAt: run?.ranAt ?? null,
      sourceLabel: 'Local regression on seeded inputs',
    },
    {
      ...base,
      /* ATTR-002. The forecast reads one input set even in a roll-up, so its name says which. */
      name: forecastResult ? `Sales forecast ${forecastResult.quarter.label}${setName ? `, ${setName} only` : ''}` : 'Sales forecast, next quarter',
      definition: 'Next quarter\'s sales under the current plan, from the latest model run.',
      formula: 'Baseline + media response + price + distribution + seasonality',
      unitLabel: forecastResult ? moneyUnit(forecastResult.currency) : unitWord(lens.unit),
      valueText: forecastResult ? fmtMoney(forecastResult.plan.sales, forecastResult.currency) : 'No run yet',
      valueHint: forecastResult ? moneyHint(forecastResult.plan.sales, forecastResult.currency) : undefined,
      periodLabel: forecastResult?.quarter.label ?? 'Next quarter',
      lastRefreshAt: forecastResult?.lastRunAt ?? null,
      sourceLabel: 'Local regression on seeded inputs',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface AttributionSeed {
  settings: BrandModelSetting[];
  modelChanges: ModelChange[];
  inputSets: MmmInputSet[];
  runs: MmmRun[];
  adjustments: FigureAdjustment[];
  publications: FigurePublication[];
}

const SEED_DECAY = 0.4;
/** What a unit of media returns in the seeded history, held inside a sensible share of sales. */
const SEED_RETURN = 3.5;
const SEED_MEDIA_SHARE: readonly [number, number] = [0.12, 0.35];
/** Weekly noise, as a share of the media effect, so a small budget stays readable. */
const SEED_NOISE = 0.08;
/** How much of a real week's gap the seasonal index explains. */
const SEED_INDEX_FIT = 0.93;

const pad = (value: number, width = 3): string => String(value).padStart(width, '0');

/** The model's weeks, oldest first, ending at the last full week. */
export function mmmWeekStarts(end: string = LAST_FEED_WEEK, count: number = MMM_WEEKS): string[] {
  return Array.from({ length: count }, (_, index) => plusDays(end, -7 * (count - 1 - index)));
}

function mondaysIn(periodId: string): string[] {
  const { start, end } = periodRange(periodId);
  const first = mondayOf(start);
  const mondays: string[] = [];
  for (let week = first < start ? plusDays(first, 7) : first; week <= end; week = plusDays(week, 7)) mondays.push(week);
  return mondays;
}

/** Uneven on purpose: real media runs in flights, and flat spend tells a regression nothing. */
function flightWeight(key: string): number {
  const burst = stableFraction(`burst-${key}`);
  if (burst < 0.25) return 0.15;
  return burst > 0.8 ? 2.2 : 0.7 + 0.6 * stableFraction(`level-${key}`);
}

/** Each quarter's M5.1 period fact spread over its Mondays, so the quarter's total holds. */
export function weeklySpendFromFacts(
  facts: readonly ChannelPeriodFact[],
  brandId: string,
  channelId: string,
): Map<string, number> {
  const weeks = new Map<string, number>();
  for (const period of MIX_PERIODS) {
    const fact = facts.find((f) => f.brandId === brandId && f.channelId === channelId && f.periodId === period.id);
    const mondays = mondaysIn(period.id);
    const parts = splitExact(fact?.spend ?? 0, mondays.map((m) => flightWeight(`${brandId}-${channelId}-${m}`)), 100);
    mondays.forEach((monday, index) => weeks.set(monday, parts[index]));
  }
  return weeks;
}

interface SeedSetInput {
  id: string;
  name: string;
  brandId: string;
  productId: string;
  currency: string;
  salesSource: string;
  spendShare: number;
  channelIds: string[];
  /** The channel the seeded history gives no effect, so its interval crosses zero. */
  nullChannelId: string;
  actual: readonly WeeklySalesTotal[];
  spendOf: (channelId: string, weekStart: string) => number;
  salt: number;
}

/**
 * The last eight weeks are real `weeklySalesTotal` figures. Commerce holds no more, so the
 * earlier weeks are back history built from the spend, price and distribution with noise on
 * top. Real weeks are not moved: the seasonal index takes up most of their gap instead.
 */
function seedInputSet(input: SeedSetInput): MmmInputSet {
  const { id, name, brandId, productId, currency, salesSource, spendShare, channelIds, nullChannelId, actual, spendOf, salt } = input;
  const key = `${id}-${salt}`;
  const weekStarts = mmmWeekStarts();
  const sold = new Map(actual.map((a) => [a.weekStart, a]));
  const level = meanOf(actual.map((a) => a.amount));
  const units = sumOf(actual.map((a) => a.units));
  const basePrice = units > 0 ? sumOf(actual.map((a) => a.amount)) / units : 1;

  /* A bigger budget buys a bigger effect, at less than its size, so returns stay in one range. */
  const totals = channelIds.map((c) => sumOf(weekStarts.map((w) => spendOf(c, w))));
  const strengths = channelIds.map((c, index) =>
    (c === nullChannelId ? 0 : Math.sqrt(totals[index]) * (0.6 + 0.8 * stableFraction(`${key}-${c}-effect`))));
  const strengthTotal = sumOf(strengths) || 1;
  const salesTotal = level * weekStarts.length;
  const mediaShare = Math.min(SEED_MEDIA_SHARE[1], Math.max(SEED_MEDIA_SHARE[0], (SEED_RETURN * sumOf(totals)) / (salesTotal || 1)));
  const exposure = channelIds.map((c) => {
    const carried = adstock(weekStarts.map((w) => spendOf(c, w)), SEED_DECAY);
    const scale = meanOf(carried) || 1;
    const column = carried.map((v) => saturate(v, scale));
    const average = meanOf(column) || 1;
    return column.map((v) => v / average);
  });

  const weeks = weekStarts.map((weekStart, index): MmmWeek => {
    const media = mediaShare * sumOf(exposure.map((column, c) => (strengths[c] / strengthTotal) * column[index]));
    const real = sold.get(weekStart);
    const promotion = stableFraction(`${key}-promo-${weekStart}`) < 0.1;
    const drift = 1 + 0.02 * (stableFraction(`${key}-price-${weekStart}`) - 0.5);
    const priceIndex = real && real.units > 0 ? real.amount / real.units / basePrice : promotion ? 0.94 : drift;
    const distributionPct = 60 + (15 * index) / (MMM_WEEKS - 1) + 3 * (stableFraction(`${key}-dist-${weekStart}`) - 0.5);
    const explained = 1 - mediaShare + media - 0.9 * (priceIndex - 1) + (0.6 * (distributionPct - 67.5)) / 100;
    const spend = Object.fromEntries(channelIds.map((c) => [c, spendOf(c, weekStart)]));
    const shared = { weekStart, price: Math.round(basePrice * priceIndex * 100) / 100, distributionPct: Math.round(distributionPct * 10) / 10, spend };
    if (real) {
      const seasonalIndex = 1 + SEED_INDEX_FIT * (real.amount / level - explained);
      return { ...shared, sales: real.amount, actual: true, seasonalIndex: Math.round(seasonalIndex * 1000) / 1000 };
    }
    const seasonalIndex = 1 + 0.08 * Math.sin((2 * Math.PI * index) / MMM_WEEKS + 1);
    const noise = 2 * SEED_NOISE * mediaShare * sumOf([1, 2, 3].map((n) => stableFraction(`${key}-noise-${n}-${weekStart}`) - 0.5));
    return { ...shared, sales: Math.round(level * (explained + seasonalIndex - 1 + noise)), actual: false, seasonalIndex: Math.round(seasonalIndex * 1000) / 1000 };
  });

  return {
    id, name, brandId, productId, currency, salesSource, spendShare, channelIds, weeks,
    adstockDecay: SEED_DECAY, usePrice: true, useDistribution: true, useSeasonality: true,
  };
}

/** A seed that shows the check: the no-effect channel crosses zero and nothing reads negative. */
function seedShowsTheCheck(result: MmmRunResult, nullChannelId: string): boolean {
  if (result.ok === false) return false;
  const { channels } = result.run;
  return channels.find((c) => c.channelId === nullChannelId)?.signal === NOT_DISTINGUISHABLE
    && channels.every((c) => c.signal !== 'Negative');
}

const SEED_SALTS = 16;

function seedSets(pack: DemoPackId): MmmInputSet[] {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const { periodFacts } = getChannelsSeed(pack);
  const { salesFacts } = getCommerceSeed(pack);
  const register = getChannelCreativeSeed(pack).channels;
  const sets: MmmInputSet[] = [];

  for (const brand of db.brands) {
    const brandSales = weeklySalesTotal(salesFacts, { brandIds: [brand.id] });
    const channelIds = [...new Set(periodFacts.filter((f) => f.brandId === brand.id).map((f) => f.channelId))].sort();
    if (brandSales.length === 0 || channelIds.length === 0) continue;
    const spendByChannel = new Map(channelIds.map((c) => [c, weeklySpendFromFacts(periodFacts, brand.id, c)]));
    const totalSpend = (c: string): number => sumOf([...(spendByChannel.get(c)?.values() ?? [])]);
    const nullChannelId = channelIds.find((c) => register.find((r) => r.id === c)?.kind === 'intranet')
      ?? [...channelIds].sort((a, b) => totalSpend(a) - totalSpend(b))[0];

    const model = businessModelOf(brand.id, edb);
    const brandTotal = sumOf(brandSales.map((w) => w.amount));
    const products = edb.products.filter((p) => p.brandId === brand.id && weeklySalesTotal(salesFacts, { productIds: [p.id] }).length > 0);
    /* B2C models per product. B2B and mixed brands model the whole brand. */
    const targets = model === 'B2C' && products.length > 0
      ? products.map((p) => ({ productId: p.id, name: `${brand.name} ${p.name}`, actual: weeklySalesTotal(salesFacts, { productIds: [p.id] }) }))
      : [{ productId: '', name: brand.name, actual: brandSales }];

    const first = sets.length;
    for (const target of targets) {
      const id = `MIS-${pad(sets.length + 1)}`;
      const spendShare = target.productId ? sumOf(target.actual.map((w) => w.amount)) / brandTotal : 1;
      const spendOf = (channelId: string, weekStart: string): number =>
        Math.round((spendByChannel.get(channelId)?.get(weekStart) ?? 0) * spendShare);
      const base = {
        id,
        name: target.name,
        brandId: brand.id,
        productId: target.productId,
        currency: target.actual[0].currency,
        salesSource: `weeklySalesTotal, last ${target.actual.length} weeks; seeded back history before that`,
        spendShare,
        channelIds,
        nullChannelId,
        actual: target.actual,
        spendOf,
      };
      let chosen = seedInputSet({ ...base, salt: 0 });
      for (let salt = 0; salt < SEED_SALTS; salt += 1) {
        const candidate = seedInputSet({ ...base, salt });
        if (seedShowsTheCheck(runMmm(candidate, { actorId: '' }), nullChannelId)) {
          chosen = candidate;
          break;
        }
      }
      sets.push(chosen);
    }

    /* FR-8.1.03. The newest import left gaps on the two biggest channels. */
    const [largest, second] = [...channelIds].sort((a, b) => totalSpend(b) - totalSpend(a));
    const source = sets[first];
    const count = source.weeks.length;
    const gaps = new Map<string, string[]>([
      [largest, [count - 3, count - 4, count - 9].map((i) => source.weeks[i].weekStart)],
      ...(second ? ([[second, [count - 6, count - 7].map((i) => source.weeks[i].weekStart)]] as [string, string[]][]) : []),
    ]);
    sets.push({
      ...source,
      id: `MIS-${pad(sets.length + 1)}`,
      name: `${source.name}, latest import`,
      weeks: source.weeks.map((week) => {
        const spend = { ...week.spend };
        for (const [channelId, weeks] of gaps) if (weeks.includes(week.weekStart)) spend[channelId] = null;
        return { ...week, spend };
      }),
    });
  }
  return sets;
}

function seedRuns(sets: readonly MmmInputSet[], ids: { analyst: string; director: string; finance: string }): MmmRun[] {
  const runs: MmmRun[] = [];
  const ranAt = (days: number): string => `${addDays(TODAY, -days)}T09:00:00.000Z`;
  const seenBrands = new Set<string>();
  for (const set of sets) {
    const result = runMmm(set, { actorId: ids.analyst, at: ranAt(6) });
    if (result.ok === false) continue;
    runs.push({
      ...result.run,
      id: `MRN-${pad(runs.length + 1)}`,
      ...approvalPatch(ids.director, addDays(TODAY, -5)),
      ...validationPatch(ids.finance, addDays(TODAY, -4)),
    });
    if (seenBrands.has(set.brandId)) continue;
    seenBrands.add(set.brandId);
    /* A newer run with a longer carry-over, waiting on the analytics director. */
    const newer = runMmm({ ...set, adstockDecay: 0.5 }, { actorId: ids.analyst, at: ranAt(1) });
    if (newer.ok) runs.push({ ...newer.run, id: `MRN-${pad(runs.length + 1)}` });
  }
  return runs;
}

function build(pack: DemoPackId): AttributionSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const connectors = getConnectorsSeed(pack);
  const roleHolder = (role: AppRole): string => db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
  const director = roleHolder(ANALYTICS_DIRECTOR_ROLE);
  const analyst = roleHolder(DATA_ANALYST_ROLE);
  const finance = roleHolder(FINANCE_VALIDATOR_ROLE);
  const records: AttributionRecords = {
    db,
    channels: getChannelCreativeSeed(pack).channels,
    results: connectors.results,
    retailRows: connectors.retailRows,
    conversions: getAdtechSeed(pack).conversions,
  };
  const changedOn = addDays(TODAY, -30);

  const settings = db.brands.map((brand, index): BrandModelSetting => ({
    id: `AMS-${pad(index + 1)}`,
    brandId: brand.id,
    modelKey: startingModel(businessModelOf(brand.id, edb)),
    setBy: director,
    setOn: changedOn,
  }));

  const modelChanges = settings.flatMap((setting): Omit<ModelChange, 'id'>[] => {
    const campaignIds = db.campaigns.filter((c) => c.brandId === setting.brandId).map((c) => c.id);
    const { rows } = modelComparison(records, campaignIds, CURRENT_MIX_PERIOD.id);
    if (rows.length === 0) return [];
    const from: AttributionModelKey = 'last-touch';
    return [{
      brandId: setting.brandId,
      from,
      to: setting.modelKey,
      periodId: CURRENT_MIX_PERIOD.id,
      reason: 'Last touch hid the channels that open a journey.',
      changedBy: director,
      changedAt: `${changedOn}T10:00:00.000Z`,
      shifts: modelShifts(rows, from, setting.modelKey),
    }];
  }).map((change, index) => ({ ...change, id: `AMC-${pad(index + 1)}` }));

  const inputSets = seedSets(pack);
  const runs = seedRuns(inputSets, { analyst, director, finance });

  const { dictionary } = getScorecardSeed(pack);
  const tests = getLoopSeed(pack).tests;
  const adjustments: FigureAdjustment[] = [];
  const publications: FigurePublication[] = [];
  const held = new Set<string>();
  for (const run of runs.filter((r) => r.status === 'Approved')) {
    if (held.has(run.brandId)) continue;
    held.add(run.brandId);
    const model = businessModelOf(run.brandId, edb);
    const kpi = figureKpi(model, dictionary);
    const set = inputSets.find((s) => s.id === run.inputSetId);
    adjustments.push({
      id: `AFA-${pad(adjustments.length + 1)}`,
      brandId: run.brandId,
      title: 'Offline sales adjustment',
      value: Math.round(run.totalSales * 0.02),
      currency: run.currency,
      unit: kpi?.units[0] ?? '',
      kpiId: kpi?.kpiId ?? '',
      periodId: CURRENT_MIX_PERIOD.id,
      label: null,
      rationale: '',
      enteredBy: analyst,
      enteredOn: addDays(TODAY, -2),
    });
    const [figure] = runFigures({ run, setName: set?.name ?? run.brandId, model, forecastSales: null, quarterLabel: nextQuarter().label, dictionary });
    const published = publishFigure(figure, { role: ANALYTICS_DIRECTOR_ROLE, tests, dictionary, runs, publications }, analyst, `${addDays(TODAY, -3)}T11:00:00.000Z`);
    if (published.ok) publications.push({ ...published.record, id: `AFP-${pad(publications.length + 1)}` });
  }
  return { settings, modelChanges, inputSets, runs, adjustments, publications };
}

const cache = new Map<DemoPackId, AttributionSeed>();

export function getAttributionSeed(pack: DemoPackId = activeDemoPackId()): AttributionSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in the seed against its pack. Empty means healthy. */
export function assertAttributionLinks(seed: AttributionSeed, db: SeedDB, edb: EnterpriseDB): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, message: string): void => {
    if (!ok) problems.push(message);
  };
  const brand = (id: string): boolean => db.brands.some((b) => b.id === id);
  const person = (id: string): boolean => db.stakeholders.some((s) => s.id === id);
  const product = (id: string): boolean => id === '' || edb.products.some((p) => p.id === id);
  for (const s of seed.settings) check(brand(s.brandId) && person(s.setBy), `${s.id} -> brand or setter`);
  for (const c of seed.modelChanges) check(brand(c.brandId) && person(c.changedBy) && c.shifts.length > 0, `${c.id} -> brand, actor or comparison`);
  for (const set of seed.inputSets) check(brand(set.brandId) && product(set.productId) && set.weeks.length === MMM_WEEKS, `${set.id} -> brand, product or weeks`);
  for (const run of seed.runs) {
    check(seed.inputSets.some((s) => s.id === run.inputSetId), `${run.id} -> input set`);
    check(person(run.ranBy), `${run.id} -> ran by`);
  }
  for (const a of seed.adjustments) check(brand(a.brandId) && person(a.enteredBy), `${a.id} -> brand or author`);
  for (const p of seed.publications) check(seed.runs.some((r) => r.id === p.runId), `${p.id} -> run`);
  return problems;
}
