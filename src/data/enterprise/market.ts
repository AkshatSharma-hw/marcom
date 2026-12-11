/**
 * M3.1 Market and Competitive Intelligence: PESTEL and SWOT entries, the sizing
 * model, competitor profiles and their feed, the source log, the executive view
 * and the refinement workflow. Every rule and acceptance check is a pure function
 * here; the page only calls them.
 *
 * Market figures are held per category, one category per sized business unit,
 * and shared by the brands in it. Klue and Crayon are not connected: their feed is
 * local and labelled simulated, and a sync only ever runs from a simulate button.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a PESTEL entry older than its refresh cycle (FR-3.1.01)
 *   - one sizing approved and locked, one in review, the rest draft (FR-3.1.02)
 *   - reviewed and unreviewed feed items (FR-3.1.03)
 *   - a figure with no source, which the log flags (FR-3.1.04)
 *   - a growth figure on a stale source, so a tile shows stale (FR-3.1.05)
 *   - proposals in review, approved with history, and rejected (FR-3.1.06)
 */

import { usdPerUnit } from '@/lib/money';
import { convertsForDisplay, fmtMoneyIn } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Competitor, MarketSizing, Notification, SeedDB, ShareOfVoice } from '@/data/types';
import { notifyEach, type DecisionEvent } from '@/lib/notifyItem';
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import {
  getBrandMarketSeed,
  isStale,
  type SourceConfidence,
  type SourceEntry,
  type TargetSegment,
} from './brandMarket';
import { businessModelOf, getEnterpriseDB } from './index';
import { getListeningSeed, type PublishedSummary } from './listening';
import type { ConfidenceLabel } from './loop';
import { type GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB } from './types';

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's market intelligence analyst. */
export const MARKET_ANALYST_ROLE: AppRole = 'Campaign Manager';
/** The spec's strategy lead, who approves. */
export const STRATEGY_LEAD_ROLE: AppRole = 'CMO';
/** The spec's product marketing, who edit competitor records. */
export const PRODUCT_MARKETING_ROLE: AppRole = 'Brand Manager';
/** The spec's finance, who review sizing. */
export const FINANCE_ROLE: AppRole = 'Executive';

/**
 * MKT-001. Who the page names as the analyst: the Market Research Analyst, who holds the
 * market rights in the organizational structure. The Campaign Manager keeps its rights here
 * (it stands in for the spec's analyst and owns the seeded entries), but is not named.
 */
export const MARKET_ANALYST_NAME = 'The Market Research Analyst';
export const MARKET_ROLE_NOTE = 'Analyst is the Market Research Analyst, with the Junior Analyst; strategy lead is the CMO.';
/** MKT-001. "Read only for your role. The Market Research Analyst edits these entries." */
export const MARKET_EDITS_NOTE = `${MARKET_ANALYST_NAME} edits these entries.`;

/**
 * Competitive analysis and trend entries: the analysts, and the Junior Analyst. XC-020: the
 * Platform Admin reads market intelligence and is on none of these lists. MKT-002: a market
 * edit right counts on every tab, so the Product Marketing Associate (market VCE) adds
 * entries, records a source refresh and proposes a figure, as it edits competitors.
 */
const ANALYSIS_ROLES: readonly AppRole[] = withOrgRights<AppRole>([MARKET_ANALYST_ROLE], 'market', 'C');
/** Market sizing. The Junior Analyst's C and E stop at competitive analysis and trend data. */
const ANALYST_ROLES: readonly AppRole[] = ANALYSIS_ROLES.filter((role) => role !== 'Junior Analyst');
const REVIEWER_ROLES: readonly AppRole[] = [STRATEGY_LEAD_ROLE];
const FINANCE_ROLES: readonly AppRole[] = [FINANCE_ROLE];
const COMPETITOR_ROLES: readonly AppRole[] = [MARKET_ANALYST_ROLE, PRODUCT_MARKETING_ROLE];
const COMPETITOR_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>(COMPETITOR_ROLES, 'market', 'E');

export const canEditMarket = (role: AppRole): boolean => ANALYST_ROLES.includes(role);
export const canApproveSizing = (role: AppRole): boolean => REVIEWER_ROLES.includes(role);
export const canReviewSizing = (role: AppRole): boolean => FINANCE_ROLES.includes(role);
export const canReopenSizing = (role: AppRole): boolean => canEditMarket(role) || canApproveSizing(role);
export const canEditCompetitor = (role: AppRole): boolean => COMPETITOR_EDIT_ROLES.includes(role);
export const canEditAnalysis = (role: AppRole): boolean => ANALYSIS_ROLES.includes(role);
export const canTickFeedItem = (role: AppRole): boolean => canEditCompetitor(role) || canApproveSizing(role);

/** Collection ids. Sources and target segments are shared, see `BRAND_COLLECTIONS`. */
export const MARKET_COLLECTIONS = {
  analysis: 'market.analysis',
  sizingModels: 'market.sizingModels',
  figures: 'market.figures',
  proposals: 'market.proposals',
  competitors: 'market.competitorProfiles',
  feed: 'market.competitorFeed',
  feedSources: 'market.feedSources',
} as const;

export type MarketErrors = Record<string, string | undefined>;

/** Nothing saves while a field still has an error. */
export const hasErrors = (errors: MarketErrors): boolean => Object.values(errors).some(Boolean);

export interface MarketScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
  /**
   * MKT-003. The brands the reader holds; null or absent means every brand. "All" for a
   * one-brand person means all of theirs, so a category, segment or figure on brands they
   * do not hold is out of scope even with no brand picked.
   */
  heldBrandIds?: readonly string[] | null;
}

/** Whether a list of brands touches the reader's held brands. An empty list is shared. */
const holdsAnyBrand = (scope: MarketScope, brandIds: readonly string[]): boolean =>
  !scope.heldBrandIds || brandIds.length === 0 || brandIds.some((id) => scope.heldBrandIds?.includes(id));

const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function daysBefore(iso: string, days: number): string {
  return new Date(Date.parse(iso) - days * 86_400_000).toISOString().slice(0, 10);
}

const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** The next free id for a prefix, so two adds never collide. */
export function nextMarketId(prefix: string, rows: readonly { id: string }[]): string {
  const taken = rows.map((row) => Number(row.id.slice(prefix.length + 1))).filter(Number.isFinite);
  return `${prefix}-${String(Math.max(0, ...taken) + 1).padStart(3, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Categories and the business-model lens                              */
/* ------------------------------------------------------------------ */

/** One per sized business unit. Figures live here, not on a brand. */
export interface MarketCategory {
  id: string;
  businessUnitId: string;
  sizingId: string;
  name: string;
  /** Brands that run in the unit. They set the business model. */
  directBrandIds: string[];
  /** Those brands and their parents: everyone who shares this category's figures. */
  brandIds: string[];
  model: BusinessModel;
}

export interface MarketLens {
  model: BusinessModel;
  title: string;
  /** What a bottom-up model counts. */
  unitNoun: string;
}

const LENSES: Record<BusinessModel, Omit<MarketLens, 'model'>> = {
  B2B: { title: 'Industry and analyst analysis', unitNoun: 'accounts' },
  B2C: { title: 'Category and consumer behaviour analysis', unitNoun: 'households' },
  mixed: { title: 'Industry, category and consumer analysis', unitNoun: 'customers' },
};

export function lensOfModel(model: BusinessModel): MarketLens {
  return { model, ...LENSES[model] };
}

/** One model across the brands reads as that model; anything else reads as mixed. */
export function lensForBrands(brandIds: readonly string[], edb: EnterpriseDB = getEnterpriseDB()): MarketLens {
  const models = new Set(brandIds.map((id) => businessModelOf(id, edb)));
  return lensOfModel(models.size === 1 ? [...models][0] : 'mixed');
}

export function categoriesInScope(categories: readonly MarketCategory[], scope: MarketScope): MarketCategory[] {
  return categories.filter(
    (c) =>
      (!scope.businessUnitId || c.businessUnitId === scope.businessUnitId) &&
      (!scope.brandId || c.brandIds.includes(scope.brandId)) &&
      holdsAnyBrand(scope, c.brandIds),
  );
}

/** A segment with no brands is shared by every brand. */
export function segmentInScope(
  segment: Pick<TargetSegment, 'brandIds'>,
  scope: MarketScope,
  categories: readonly MarketCategory[],
): boolean {
  if (segment.brandIds.length === 0) return true;
  if (scope.brandId && !segment.brandIds.includes(scope.brandId)) return false;
  if (!holdsAnyBrand(scope, segment.brandIds)) return false;
  if (!scope.businessUnitId) return true;
  return categories.some(
    (c) => c.businessUnitId === scope.businessUnitId && c.brandIds.some((id) => segment.brandIds.includes(id)),
  );
}

/** The category a segment reads against: its first brand's, else the first. */
export function categoryOfSegment(
  segment: Pick<TargetSegment, 'brandIds'>,
  categories: readonly MarketCategory[],
): MarketCategory | undefined {
  const brandId = segment.brandIds[0];
  return categories.find((c) => c.directBrandIds.includes(brandId)) ?? categories.find((c) => c.brandIds.includes(brandId)) ?? categories[0];
}

/**
 * MKT-003. The segment a page opens on: the first one on a brand in scope (the picked
 * brand, else a held one), so a Silk Hair reader starts on Silk Hair's own segment and
 * not on a shared one that reads against another category. Falls back to the first.
 */
export function defaultSegment<T extends Pick<TargetSegment, 'brandIds'>>(segments: readonly T[], scope: MarketScope): T | undefined {
  const own = (s: T): boolean =>
    s.brandIds.length > 0 &&
    (scope.brandId ? s.brandIds.includes(scope.brandId) : !!scope.heldBrandIds && holdsAnyBrand(scope, s.brandIds));
  return segments.find(own) ?? segments[0];
}

/**
 * MKT-003. Why this reader may not add, edit or delete PESTEL and SWOT entries on a
 * segment, or null. Entries belong to the category the segment reads against (the one
 * they were written for), so a role that holds analysis rights edits them only when it
 * holds a brand in that category.
 */
export function analysisWriteRefusal(
  role: AppRole,
  segment: Pick<TargetSegment, 'brandIds'>,
  scope: MarketScope,
  categories: readonly MarketCategory[],
): string | null {
  if (!canEditAnalysis(role)) return MARKET_EDITS_NOTE;
  const category = categoryOfSegment(segment, categories);
  if (category && !holdsAnyBrand(scope, category.brandIds)) {
    return `Entries here read against ${category.name}, outside your brands.`;
  }
  return null;
}

/** MKT-003. Why this reader may not propose a change to a figure, or null. */
export function figureWriteRefusal(
  figure: Pick<MarketFigure, 'categoryId' | 'brandId'> | undefined,
  scope: MarketScope,
  categories: readonly MarketCategory[],
): string | null {
  if (!figure) return null;
  return figureInScope(figure, { heldBrandIds: scope.heldBrandIds }, categories)
    ? null
    : 'This figure is on a category outside your brands, so you cannot propose a change to it.';
}

export function competitorInScope(
  competitor: Pick<Competitor, 'focusBrandIds'>,
  scope: MarketScope,
  categories: readonly MarketCategory[],
): boolean {
  if (scope.brandId && !competitor.focusBrandIds.includes(scope.brandId)) return false;
  if (!holdsAnyBrand(scope, competitor.focusBrandIds)) return false;
  if (!scope.businessUnitId) return true;
  return categories.some(
    (c) => c.businessUnitId === scope.businessUnitId && c.brandIds.some((id) => competitor.focusBrandIds.includes(id)),
  );
}

/* ------------------------------------------------------------------ */
/* Sources and freshness                                               */
/* ------------------------------------------------------------------ */

export const SOURCE_CONFIDENCE_LEVELS: readonly SourceConfidence[] = ['High', 'Medium', 'Low'];

export const sourceById = (sources: readonly SourceEntry[], id: string): SourceEntry | undefined =>
  sources.find((s) => s.id === id);

export function ageInDays(date: string, today: string = TODAY): number {
  return Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
}

/** The tile's governed label needs one of three words; the spec's level is kept beside it. */
export function tileConfidence(level: SourceConfidence | ''): ConfidenceLabel | null {
  if (level === 'High') return 'Tested';
  if (level === 'Medium') return 'Modelled';
  return level === 'Low' ? 'Judgement' : null;
}

/** Recording a refresh moves the date on. There is no live pull behind it. */
export function refreshSource(today: string = TODAY): Pick<SourceEntry, 'date'> {
  return { date: today };
}

/* ------------------------------------------------------------------ */
/* FR-3.1.01 PESTEL and SWOT                                           */
/* ------------------------------------------------------------------ */

export const PESTEL_FACTORS = ['Political', 'Economic', 'Social', 'Technological', 'Environmental', 'Legal'] as const;
export const SWOT_QUADRANTS = ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'] as const;

export type PestelFactor = (typeof PESTEL_FACTORS)[number];
export type SwotQuadrant = (typeof SWOT_QUADRANTS)[number];
export type AnalysisFramework = 'PESTEL' | 'SWOT';
export type AnalysisFactor = PestelFactor | SwotQuadrant;

export interface AnalysisEntry {
  id: string;
  /** A target segment id. */
  segmentId: string;
  framework: AnalysisFramework;
  factor: AnalysisFactor;
  text: string;
  sourceId: string;
  /** ISO date of the evidence. */
  date: string;
  confidence: SourceConfidence;
  /** Empty means every region. */
  regionId: string;
  authorStakeholderId: string;
}

/** Used only when an entry's source cannot be found. */
export const DEFAULT_ENTRY_CYCLE_DAYS = 90;

export function entryCycleDays(entry: Pick<AnalysisEntry, 'sourceId'>, sources: readonly SourceEntry[]): number {
  return sourceById(sources, entry.sourceId)?.refreshCycleDays ?? DEFAULT_ENTRY_CYCLE_DAYS;
}

/** An entry runs on its source's cycle, counted from the entry's own date. */
export function isEntryStale(
  entry: Pick<AnalysisEntry, 'sourceId' | 'date'>,
  sources: readonly SourceEntry[],
  today: string = TODAY,
): boolean {
  return isStale({ date: entry.date, refreshCycleDays: entryCycleDays(entry, sources) }, today);
}

export interface FreshnessKpi {
  total: number;
  stale: number;
  fresh: number;
  /** Null when there are no entries to measure. */
  freshPct: number | null;
}

/** FR-3.1.01. The dashboard's freshness KPI: every stale entry counts against it. */
export function analysisFreshness(
  entries: readonly Pick<AnalysisEntry, 'sourceId' | 'date'>[],
  sources: readonly SourceEntry[],
  today: string = TODAY,
): FreshnessKpi {
  const stale = entries.filter((e) => isEntryStale(e, sources, today)).length;
  const total = entries.length;
  return { total, stale, fresh: total - stale, freshPct: total === 0 ? null : round(((total - stale) / total) * 100, 1) };
}

/** Whether an entry belongs to the region the scope switcher has picked. */
export function entryInRegion(entry: Pick<AnalysisEntry, 'regionId'>, regionId?: string): boolean {
  return !regionId || !entry.regionId || entry.regionId === regionId;
}

export interface AnalysisDraft {
  text: string;
  sourceId: string;
  date: string;
  confidence: SourceConfidence | '';
  regionId: string;
}

export function emptyAnalysisDraft(today: string = TODAY): AnalysisDraft {
  return { text: '', sourceId: '', date: today, confidence: '', regionId: '' };
}

export function draftFromEntry(entry: AnalysisEntry): AnalysisDraft {
  const { text, sourceId, date, confidence, regionId } = entry;
  return { text, sourceId, date, confidence, regionId };
}

/** The date, source and confidence every sourced record has to carry. */
function validateEvidence(
  draft: { sourceId: string; date: string; confidence: SourceConfidence | '' },
  today: string,
): MarketErrors {
  const errors: MarketErrors = {};
  if (!draft.sourceId) errors.sourceId = 'Choose a source.';
  if (!isIsoDate(draft.date)) errors.date = 'Enter a date.';
  else if (draft.date > today) errors.date = 'The date cannot be in the future.';
  if (!draft.confidence) errors.confidence = 'Choose a confidence level.';
  return errors;
}

export function validateAnalysisDraft(draft: AnalysisDraft, today: string = TODAY): MarketErrors {
  const errors = validateEvidence(draft, today);
  if (!draft.text.trim()) errors.text = 'Enter the finding.';
  return errors;
}

export function entryFromDraft(
  draft: AnalysisDraft,
  place: Pick<AnalysisEntry, 'segmentId' | 'framework' | 'factor'>,
  authorStakeholderId: string,
): Omit<AnalysisEntry, 'id'> {
  return {
    ...place,
    text: draft.text.trim(),
    sourceId: draft.sourceId,
    date: draft.date,
    confidence: draft.confidence as SourceConfidence,
    regionId: draft.regionId,
    authorStakeholderId,
  };
}

/**
 * MKT-004, XC-B2B. A company that sells through retailers (its config names what Attribution
 * credits) has no industry buyers: a brand the data set marks "mixed" reads as a consumer
 * brand here, as FIN-011 does for budgets.
 */
export const sellsThroughRetail = (pack: DemoPackId = activeDemoPackId()): boolean => !!DEMO_PACKS[pack].attributionWording;
const consumerRead = (model: BusinessModel, pack: DemoPackId): boolean => model === 'B2C' || (model === 'mixed' && sellsThroughRetail(pack));

/** What each factor asks, in the words of the business model. */
export function factorPrompt(factor: AnalysisFactor, model: BusinessModel, pack: DemoPackId = activeDemoPackId()): string {
  const b2c = consumerRead(model, pack);
  const prompts: Record<AnalysisFactor, string> = {
    Political: b2c ? 'Policy that changes what consumers can buy or be told.' : 'Policy and procurement rules that change how the industry buys.',
    Economic: b2c ? 'Household budgets, prices and spending power.' : 'Capital budgets, rates and industry investment cycles.',
    Social: b2c ? 'Shopper habits and household change in the category.' : 'Buying committee expectations and workforce change.',
    Technological: b2c ? 'Products and habits changing the category.' : 'Platforms and standards changing the industry.',
    Environmental: b2c ? 'Sustainability expectations of consumers.' : 'Supplier and reporting requirements on sustainability.',
    Legal: b2c ? 'Advertising and consumer protection rules.' : 'Contract, data and sector regulation.',
    Strengths: 'What the brands in this segment do better than the alternatives.',
    Weaknesses: 'Where they fall short today.',
    Opportunities: b2c ? 'Consumer demand not yet served.' : 'Industry demand analysts expect to open up.',
    Threats: 'What competitors or the market could take away.',
  };
  return prompts[factor];
}

/* ------------------------------------------------------------------ */
/* FR-3.1.02 Sizing model                                              */
/* ------------------------------------------------------------------ */

export type SizingMethod = 'top-down' | 'bottom-up';
export type SizingStatus = 'Draft' | 'In review' | 'Approved';
export type DriverKey =
  | 'totalMarket'
  | 'serviceableShare'
  | 'obtainableShare'
  | 'addressableUnits'
  | 'annualValue'
  | 'reachableShare'
  | 'winRate';

export const SIZING_METHOD_LABEL: Record<SizingMethod, string> = { 'top-down': 'Top-down', 'bottom-up': 'Bottom-up' };

/** An input or an assumption. Either one feeds the outputs. */
export interface SizingDriver {
  key: DriverKey;
  kind: 'Input' | 'Assumption';
  label: string;
  note: string;
  value: number;
  unit: 'currency' | 'percent' | 'count';
  sourceId: string;
  /** ISO date this driver was last looked at. */
  reviewedOn: string;
}

/** A worded assumption from the seed sizing. It does not feed a calculation. */
export interface ContextAssumption {
  id: string;
  text: string;
  sourceId: string;
  reviewedOn: string;
}

export interface SizingOutputs {
  tam: number;
  sam: number;
  som: number;
}

export interface SizingSummary extends SizingOutputs {
  method: SizingMethod;
  approvedByStakeholderId: string;
  approvedOn: string;
}

export interface SizingLogEntry {
  on: string;
  actorStakeholderId: string;
  action: 'Edited' | 'Submitted' | 'Finance reviewed' | 'Approved' | 'Reopened';
  reason: string;
}

/** `id` is the seed sizing's id. */
export interface SizingModel {
  id: string;
  categoryId: string;
  currency: string;
  methodology: string;
  citation: string;
  /** The method the output summary reports. */
  headlineMethod: SizingMethod;
  topDown: SizingDriver[];
  bottomUp: SizingDriver[];
  context: ContextAssumption[];
  status: SizingStatus;
  /** The last approved output. It stays on record after a reopen. */
  summary: SizingSummary | null;
  financeReview: { reviewedByStakeholderId: string; reviewedOn: string } | null;
  log: SizingLogEntry[];
}

export const driversOf = (model: SizingModel, method: SizingMethod): SizingDriver[] =>
  method === 'top-down' ? model.topDown : model.bottomUp;

/** Top-down starts from the total. Bottom-up builds it from units times value. */
export function sizingOutputs(drivers: readonly SizingDriver[], method: SizingMethod): SizingOutputs {
  const value = (key: DriverKey): number => drivers.find((d) => d.key === key)?.value ?? 0;
  const tam = method === 'top-down' ? value('totalMarket') : value('addressableUnits') * value('annualValue');
  const sam = tam * (value(method === 'top-down' ? 'serviceableShare' : 'reachableShare') / 100);
  const som = sam * (value(method === 'top-down' ? 'obtainableShare' : 'winRate') / 100);
  return { tam, sam, som };
}

/** How far the other method's obtainable market sits from the headline, percent. */
export function methodVariancePct(model: SizingModel): number | null {
  const other: SizingMethod = model.headlineMethod === 'top-down' ? 'bottom-up' : 'top-down';
  const headline = sizingOutputs(driversOf(model, model.headlineMethod), model.headlineMethod).som;
  if (headline === 0) return null;
  const compare = sizingOutputs(driversOf(model, other), other).som;
  return round(((compare - headline) / headline) * 100, 1);
}

export const isSizingLocked = (model: Pick<SizingModel, 'status'>): boolean => model.status === 'Approved';

export function parseDriverValue(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export type DriverValues = Partial<Record<DriverKey, string>>;

export function validateDriverValues(drivers: readonly SizingDriver[], values: DriverValues): MarketErrors {
  const errors: MarketErrors = {};
  for (const driver of drivers) {
    const text = values[driver.key];
    if (text === undefined) continue;
    const value = parseDriverValue(text);
    if (value === null || value <= 0) errors[driver.key] = `${driver.label} must be a number above zero.`;
    else if (driver.unit === 'percent' && value > 100) errors[driver.key] = `${driver.label} cannot be above 100%.`;
  }
  return errors;
}

/** The drivers as typed. A value that does not parse keeps the saved one, so outputs stay readable. */
export function applyDriverValues(drivers: readonly SizingDriver[], values: DriverValues): SizingDriver[] {
  return drivers.map((driver) => {
    const text = values[driver.key];
    const value = text === undefined ? null : parseDriverValue(text);
    return value === null || value <= 0 ? driver : { ...driver, value };
  });
}

/** XC-001: a decision carries `event`, naming its routing row. */
export type SizingResult =
  | { ok: true; patch: Partial<SizingModel>; event?: DecisionEvent }
  | { ok: false; errors: MarketErrors };

/** XC-001. Bell items about an approved sizing and a decided figure proposal. */
export const SIZING_NOTICE_PREFIX = 'NTF-MKS-';
export const PROPOSAL_NOTICE_PREFIX = 'NTF-MKP-';

/** Who sent a sizing for approval: the latest "Submitted" line on its log (newest first). */
export const sizingSubmitterOf = (model: Pick<SizingModel, 'log'>): string =>
  model.log.find((entry) => entry.action === 'Submitted')?.actorStakeholderId ?? '';

/**
 * XC-001. "The <category> sizing (MSZ-001) was approved and its summary locked by <name>."
 * To the person who submitted it, never to the approver.
 */
export function sizingApprovedNotice(input: {
  model: Pick<SizingModel, 'id' | 'log'>;
  label: string;
  event: DecisionEvent;
  deciderName: string;
  at?: string;
}): Notification | null {
  const { model, label, event, deciderName } = input;
  const [notice] = notifyEach([sizingSubmitterOf(model)], event.actorId, (to) => `${SIZING_NOTICE_PREFIX}${model.id}-${to}`, {
    subjectEntity: 'MarketSizing',
    subjectId: model.id,
    message: `The ${label} sizing (${model.id}) was approved and its summary locked by ${deciderName}.`,
    at: input.at,
  });
  return notice ?? null;
}

/**
 * XC-001. "PRP-004 on <figure> was approved by <name>: <reason>." or "… was rejected by
 * <name>: <reason>. The live figure is unchanged." To the proposer, never to the reviewer.
 */
export function proposalDecidedNotice(input: {
  proposal: Pick<FigureProposal, 'id' | 'proposedByStakeholderId'>;
  figureName: string;
  event: DecisionEvent;
  deciderName: string;
  reason: string;
  at?: string;
}): Notification | null {
  const { proposal, figureName, event, deciderName } = input;
  const reason = input.reason.trim().replace(/[.!?]$/, '');
  const message = event.outcome === 'Approved'
    ? `${proposal.id} on ${figureName} was approved by ${deciderName}: ${reason}. The live figure now reads your value.`
    : `${proposal.id} on ${figureName} was rejected by ${deciderName}: ${reason}. The live figure is unchanged.`;
  const [notice] = notifyEach([proposal.proposedByStakeholderId], event.actorId, (to) => `${PROPOSAL_NOTICE_PREFIX}${proposal.id}-${to}`, {
    subjectEntity: 'MarketSizing', subjectId: proposal.id, message, at: input.at,
  });
  return notice ?? null;
}

export const LOCKED_MESSAGE = 'This summary is locked. Reopen it and give a reason before editing.';

const logged = (model: SizingModel, entry: SizingLogEntry): SizingLogEntry[] => [entry, ...model.log];

/** Refused while locked, so no path around the reopen exists. */
export function saveDrivers(
  model: SizingModel,
  method: SizingMethod,
  values: DriverValues,
  sourceIds: Partial<Record<DriverKey, string>>,
  actorStakeholderId: string,
  today: string = TODAY,
): SizingResult {
  if (isSizingLocked(model)) return { ok: false, errors: { locked: LOCKED_MESSAGE } };
  const current = driversOf(model, method);
  const errors = validateDriverValues(current, values);
  if (hasErrors(errors)) return { ok: false, errors };
  const next = applyDriverValues(current, values).map((driver) => {
    const sourceId = sourceIds[driver.key] ?? driver.sourceId;
    const before = current.find((d) => d.key === driver.key);
    const changed = before?.value !== driver.value || before?.sourceId !== sourceId;
    return { ...driver, sourceId, reviewedOn: changed ? today : driver.reviewedOn };
  });
  return {
    ok: true,
    patch: {
      [method === 'top-down' ? 'topDown' : 'bottomUp']: next,
      /* Finance reviewed the numbers as they were, so a change needs a fresh review. */
      financeReview: null,
      log: logged(model, { on: today, actorStakeholderId, action: 'Edited', reason: `${SIZING_METHOD_LABEL[method]} drivers saved.` }),
    },
  };
}

export function headlinePatch(model: SizingModel, method: SizingMethod): SizingResult {
  if (isSizingLocked(model)) return { ok: false, errors: { locked: LOCKED_MESSAGE } };
  return { ok: true, patch: { headlineMethod: method } };
}

export function submitSizing(model: SizingModel, actorStakeholderId: string, today: string = TODAY): SizingResult {
  if (model.status !== 'Draft') return { ok: false, errors: { status: 'Only a draft can be submitted.' } };
  return {
    ok: true,
    patch: { status: 'In review', log: logged(model, { on: today, actorStakeholderId, action: 'Submitted', reason: 'Sent for approval.' }) },
  };
}

/** Finance's sign-off is recorded and shown. It does not hold up the approval. */
export function recordFinanceReview(model: SizingModel, actorStakeholderId: string, today: string = TODAY): SizingResult {
  if (isSizingLocked(model)) return { ok: false, errors: { locked: LOCKED_MESSAGE } };
  return {
    ok: true,
    patch: {
      financeReview: { reviewedByStakeholderId: actorStakeholderId, reviewedOn: today },
      log: logged(model, { on: today, actorStakeholderId, action: 'Finance reviewed', reason: 'Sizing checked by finance.' }),
    },
  };
}

/** Approval freezes the headline method's outputs into the summary. */
export function approveSizing(model: SizingModel, actorStakeholderId: string, today: string = TODAY): SizingResult {
  if (model.status !== 'In review') return { ok: false, errors: { status: 'Only a sizing in review can be approved.' } };
  const outputs = sizingOutputs(driversOf(model, model.headlineMethod), model.headlineMethod);
  return {
    ok: true,
    patch: {
      status: 'Approved',
      summary: { ...outputs, method: model.headlineMethod, approvedByStakeholderId: actorStakeholderId, approvedOn: today },
      log: logged(model, { on: today, actorStakeholderId, action: 'Approved', reason: 'Output summary locked.' }),
    },
    /* The submitter hears it (sizingApprovedNotice). */
    event: { notice: SIZING_NOTICE_PREFIX, kind: 'decided', subjectId: model.id, actorId: actorStakeholderId, outcome: 'Approved' },
  };
}

/** FR-3.1.02. The only way back into a locked summary, and it needs a reason. */
export function reopenSizing(
  model: SizingModel,
  reason: string,
  actorStakeholderId: string,
  today: string = TODAY,
): SizingResult {
  if (!isSizingLocked(model)) return { ok: false, errors: { status: 'Only a locked summary can be reopened.' } };
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, errors: { reason: 'Give a reason for reopening.' } };
  return {
    ok: true,
    patch: {
      status: 'Draft',
      financeReview: null,
      log: logged(model, { on: today, actorStakeholderId, action: 'Reopened', reason: trimmed }),
    },
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.1.03 Competitor profile and feed                               */
/* ------------------------------------------------------------------ */

export type FeedProvider = 'Klue' | 'Crayon';
export type FeedField = 'Pricing' | 'Launches' | 'Messaging' | 'Share estimate';

export const FEED_PROVIDERS: readonly FeedProvider[] = ['Klue', 'Crayon'];

/**
 * MKT-004. What the page calls each simulated feed. A company that sells through retailers
 * reads competitor moves and share from retail measurement, not from B2B intelligence tools.
 */
export function feedProviderLabel(provider: FeedProvider, pack: DemoPackId = activeDemoPackId()): string {
  if (!sellsThroughRetail(pack)) return provider;
  return provider === 'Klue' ? 'Retail measurement panel (fictional)' : 'Retail audit panel (fictional)';
}

export interface CompetitorLaunch {
  date: string;
  title: string;
}

/** `id` is the seed competitor's id. One source covers the price and share estimates. */
export interface CompetitorProfile {
  id: string;
  pricing: string;
  /** 100 is the category average. */
  priceIndex: number;
  launches: CompetitorLaunch[];
  messaging: string;
  sharePct: number;
  sourceId: string;
  date: string;
  confidence: SourceConfidence;
}

export interface CompetitorFeedItem {
  id: string;
  competitorId: string;
  provider: FeedProvider;
  date: string;
  field: FeedField;
  title: string;
  note: string;
  reviewed: boolean;
  reviewedByStakeholderId: string;
  reviewedOn: string;
  simulated: true;
}

/** FR-3.1.03. Highlighted until someone ticks it, and again if they untick it. */
export const isFeedItemHighlighted = (item: Pick<CompetitorFeedItem, 'reviewed'>): boolean => !item.reviewed;

export function feedReviewPatch(
  reviewed: boolean,
  actorStakeholderId: string,
  today: string = TODAY,
): Pick<CompetitorFeedItem, 'reviewed' | 'reviewedByStakeholderId' | 'reviewedOn'> {
  return { reviewed, reviewedByStakeholderId: reviewed ? actorStakeholderId : '', reviewedOn: reviewed ? today : '' };
}

export function feedNewestFirst<T extends Pick<CompetitorFeedItem, 'date' | 'id'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const [left, right] = [b.date, a.date];
    return left.localeCompare(right, DEFAULT_LOCALE) || b.id.localeCompare(a.id, DEFAULT_LOCALE);
  });
}

export const feedSourceId = (provider: FeedProvider): string => `SRC-${provider.toUpperCase()}`;

/** A change from the feed, built from the rival's own watch list. Local and labelled simulated. */
export function simulatedFeedItem(
  provider: FeedProvider,
  competitors: readonly Pick<Competitor, 'id' | 'name' | 'alertTriggers'>[],
  feed: readonly unknown[],
  today: string = TODAY,
): Omit<CompetitorFeedItem, 'id'> | null {
  if (competitors.length === 0) return null;
  const turn = feed.length;
  const competitor = competitors[turn % competitors.length];
  const triggers = competitor.alertTriggers ?? [];
  const title = triggers.length > 0 ? triggers[turn % triggers.length] : `${competitor.name} changed its public pricing page`;
  return {
    competitorId: competitor.id,
    provider,
    date: today,
    field: 'Messaging',
    title,
    note: `Watch item picked up by a simulated ${provider} sync.`,
    reviewed: false,
    reviewedByStakeholderId: '',
    reviewedOn: '',
    simulated: true,
  };
}

export interface CompetitorDraft {
  pricing: string;
  priceIndex: string;
  messaging: string;
  sharePct: string;
  sourceId: string;
  date: string;
  confidence: SourceConfidence | '';
  launchTitle: string;
  launchDate: string;
}

export function draftFromProfile(profile: CompetitorProfile): CompetitorDraft {
  const { pricing, messaging, sourceId, date, confidence } = profile;
  return {
    pricing,
    priceIndex: String(profile.priceIndex),
    messaging,
    sharePct: String(profile.sharePct),
    sourceId,
    date,
    confidence,
    launchTitle: '',
    launchDate: '',
  };
}

export function validateCompetitorDraft(draft: CompetitorDraft, today: string = TODAY): MarketErrors {
  const errors = validateEvidence(draft, today);
  if (!draft.pricing.trim()) errors.pricing = 'Describe the pricing.';
  if (!draft.messaging.trim()) errors.messaging = 'Describe the messaging.';
  const index = parseDriverValue(draft.priceIndex);
  if (index === null || index <= 0) errors.priceIndex = 'Enter a price index above zero.';
  const share = parseDriverValue(draft.sharePct);
  if (share === null || share < 0 || share > 100) errors.sharePct = 'Enter a share between 0 and 100.';
  if (draft.launchTitle.trim() && !isIsoDate(draft.launchDate)) errors.launchDate = 'Enter the launch date.';
  if (!draft.launchTitle.trim() && draft.launchDate) errors.launchTitle = 'Name the launch.';
  return errors;
}

export function profilePatch(profile: CompetitorProfile, draft: CompetitorDraft): Partial<CompetitorProfile> {
  const launch = draft.launchTitle.trim();
  return {
    pricing: draft.pricing.trim(),
    priceIndex: Number(draft.priceIndex),
    messaging: draft.messaging.trim(),
    sharePct: Number(draft.sharePct),
    sourceId: draft.sourceId,
    date: draft.date,
    confidence: draft.confidence as SourceConfidence,
    launches: launch ? [...profile.launches, { date: draft.launchDate, title: launch }] : profile.launches,
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.1.06 Figures and the refinement workflow                       */
/* ------------------------------------------------------------------ */

export type FigureKind = 'Market size' | 'Growth' | 'Penetration' | 'Share of voice';
export type FigureUnit = 'currency' | 'percent';

export interface FigureHistoryEntry {
  value: number;
  sourceId: string;
  date: string;
  confidence: SourceConfidence | '';
  replacedOn: string;
  replacedByStakeholderId: string;
  /** What replaced it: a proposal id, or the sizing that was approved. */
  reference: string;
  reason: string;
}

export interface PersonaCut {
  personaId: string;
  sharePct: number;
}

/** A live figure, held for a category. `brandId` is set only on share of voice. */
export interface MarketFigure {
  id: string;
  name: string;
  kind: FigureKind;
  categoryId: string;
  brandId: string;
  value: number;
  unit: FigureUnit;
  currency: string;
  /** Empty means no source, which the log flags. */
  sourceId: string;
  date: string;
  confidence: SourceConfidence | '';
  periodLabel: string;
  /** Set when an approved sizing owns this value. */
  sizingId: string;
  /** Empty where no persona data exists. */
  personaCuts: PersonaCut[];
  history: FigureHistoryEntry[];
}

export function figureInScope(
  figure: Pick<MarketFigure, 'categoryId' | 'brandId'>,
  scope: MarketScope,
  categories: readonly MarketCategory[],
): boolean {
  if (!categoriesInScope(categories, scope).some((c) => c.id === figure.categoryId)) return false;
  if (figure.brandId && !holdsAnyBrand(scope, [figure.brandId])) return false;
  return !scope.brandId || !figure.brandId || figure.brandId === scope.brandId;
}

export function fmtMarketMoney(value: number, currency: string): string {
  return fmtMoneyIn(value, currency, { notation: 'compact', maximumFractionDigits: 1 });
}

export function fmtFigureValue(value: number, figure: Pick<MarketFigure, 'unit' | 'currency'>): string {
  return figure.unit === 'currency' ? fmtMarketMoney(value, figure.currency) : `${value.toFixed(1)}%`;
}

export function fmtDriverValue(driver: Pick<SizingDriver, 'value' | 'unit'>, currency: string): string {
  if (driver.unit === 'currency') return fmtMarketMoney(driver.value, currency);
  if (driver.unit === 'percent') return `${driver.value.toFixed(1)}%`;
  return Math.round(driver.value).toLocaleString(DEFAULT_LOCALE);
}

/** Global convention: the brand's reporting currency on hover. Null when nothing converts. */
export function reportingCurrencyHint(value: number, currency: string, reportingCurrency?: string): string | null {
  if (!reportingCurrency || reportingCurrency === currency || convertsForDisplay()) return null;
  const inUsd = value * usdPerUnit(currency);
  const rate = usdPerUnit(reportingCurrency);
  return `${fmtMarketMoney(inUsd / rate, reportingCurrency)} at an illustrative ${rate} USD per ${reportingCurrency}`;
}

export type ProposalStatus = 'In review' | 'Approved' | 'Rejected';

export interface FigureProposal {
  id: string;
  figureId: string;
  proposedValue: number;
  rationale: string;
  sourceId: string;
  date: string;
  confidence: SourceConfidence;
  proposedByStakeholderId: string;
  proposedOn: string;
  status: ProposalStatus;
  reviewerStakeholderId: string;
  decidedOn: string;
  decisionReason: string;
}

export interface ProposalDraft {
  figureId: string;
  value: string;
  rationale: string;
  sourceId: string;
  date: string;
  confidence: SourceConfidence | '';
}

export function emptyProposalDraft(figureId = '', today: string = TODAY): ProposalDraft {
  return { figureId, value: '', rationale: '', sourceId: '', date: today, confidence: '' };
}

/** Market size belongs to the sizing model, so it changes there and nowhere else. */
export const isRefinable = (figure: Pick<MarketFigure, 'sizingId'>): boolean => !figure.sizingId;

export const openProposalFor = (figureId: string, proposals: readonly FigureProposal[]): FigureProposal | undefined =>
  proposals.find((p) => p.figureId === figureId && p.status === 'In review');

export function validateProposalDraft(
  draft: ProposalDraft,
  figures: readonly MarketFigure[],
  proposals: readonly FigureProposal[],
  today: string = TODAY,
): MarketErrors {
  const errors = validateEvidence(draft, today);
  if (!draft.rationale.trim()) errors.rationale = 'Say why the figure should change.';
  const figure = figures.find((f) => f.id === draft.figureId);
  if (!figure) {
    errors.figureId = 'Choose a figure.';
    return errors;
  }
  if (!isRefinable(figure)) errors.figureId = 'This figure comes from the sizing model. Reopen the sizing to change it.';
  else if (openProposalFor(figure.id, proposals)) errors.figureId = 'This figure already has a proposal in review.';
  const value = parseDriverValue(draft.value);
  if (value === null || value <= 0) errors.value = 'Enter a number above zero.';
  else if (figure.unit === 'percent' && value > 100) errors.value = 'A percentage cannot be above 100.';
  else if (value === figure.value && draft.sourceId === figure.sourceId) errors.value = 'This matches the live figure.';
  return errors;
}

export function proposalFromDraft(
  draft: ProposalDraft,
  proposedByStakeholderId: string,
  today: string = TODAY,
): Omit<FigureProposal, 'id'> {
  return {
    figureId: draft.figureId,
    proposedValue: Number(draft.value),
    rationale: draft.rationale.trim(),
    sourceId: draft.sourceId,
    date: draft.date,
    confidence: draft.confidence as SourceConfidence,
    proposedByStakeholderId,
    proposedOn: today,
    status: 'In review',
    reviewerStakeholderId: '',
    decidedOn: '',
    decisionReason: '',
  };
}

/** A reviewer decides, and never on a proposal they made themselves. */
export function canDecideProposal(
  role: AppRole,
  proposal: Pick<FigureProposal, 'status' | 'proposedByStakeholderId'>,
  actorStakeholderId: string,
): boolean {
  return REVIEWER_ROLES.includes(role) && proposal.status === 'In review' && proposal.proposedByStakeholderId !== actorStakeholderId;
}

export function validateDecision(reason: string): MarketErrors {
  return reason.trim() ? {} : { reason: 'Give a reason for this decision.' };
}

function historyEntry(
  figure: MarketFigure,
  by: string,
  today: string,
  reference: string,
  reason: string,
): FigureHistoryEntry {
  const { value, sourceId, date, confidence } = figure;
  return { value, sourceId, date, confidence, replacedOn: today, replacedByStakeholderId: by, reference, reason };
}

/** FR-3.1.06. The live value is replaced and the one before it goes to history. */
export function approveProposal(
  proposal: FigureProposal,
  figure: MarketFigure,
  reviewerStakeholderId: string,
  reason: string,
  today: string = TODAY,
): { proposal: Partial<FigureProposal>; figure: Partial<MarketFigure>; event: DecisionEvent } {
  const trimmed = reason.trim();
  return {
    /* XC-001: the proposer hears it (proposalDecidedNotice). */
    event: { notice: PROPOSAL_NOTICE_PREFIX, kind: 'decided', subjectId: proposal.id, actorId: reviewerStakeholderId, outcome: 'Approved' },
    proposal: { status: 'Approved', reviewerStakeholderId, decidedOn: today, decisionReason: trimmed },
    figure: {
      value: proposal.proposedValue,
      sourceId: proposal.sourceId,
      date: proposal.date,
      confidence: proposal.confidence,
      history: [historyEntry(figure, reviewerStakeholderId, today, proposal.id, trimmed), ...figure.history],
    },
  };
}

/**
 * FR-3.1.06. Only the proposal changes, so the live figure cannot move. XC-001: the event
 * names the proposal row, and the proposer is told why.
 */
export function rejectProposal(
  proposal: Pick<FigureProposal, 'id'>,
  reviewerStakeholderId: string,
  reason: string,
  today: string = TODAY,
): { proposal: Partial<FigureProposal>; event: DecisionEvent } {
  return {
    proposal: { status: 'Rejected', reviewerStakeholderId, decidedOn: today, decisionReason: reason.trim() },
    event: { notice: PROPOSAL_NOTICE_PREFIX, kind: 'decided', subjectId: proposal.id, actorId: reviewerStakeholderId, outcome: 'Rejected' },
  };
}

/** An approved sizing sets the market size figure. Null when the value already matches. */
export function figurePatchFromSizing(
  figure: MarketFigure,
  summary: SizingSummary,
  model: Pick<SizingModel, 'id'>,
): Partial<MarketFigure> | null {
  if (Math.round(figure.value) === Math.round(summary.tam)) return null;
  return {
    value: summary.tam,
    date: summary.approvedOn,
    history: [
      historyEntry(figure, summary.approvedByStakeholderId, summary.approvedOn, model.id, 'Sizing summary approved.'),
      ...figure.history,
    ],
  };
}

/* ------------------------------------------------------------------ */
/* FR-3.1.04 Source log                                                */
/* ------------------------------------------------------------------ */

/** Listening publishes weekly, so a summary is due again after a week. */
export const LISTENING_SUMMARY_CYCLE_DAYS = 7;

export type FigureArea = 'Live figures' | 'Sizing model' | 'Competitor profiles';

export interface FigureLogRow {
  id: string;
  name: string;
  area: FigureArea;
  valueText: string;
  sourceId: string;
  sourceName: string;
  date: string;
  confidence: SourceConfidence | '';
  /** No source, or one that cannot be found. */
  flagged: boolean;
  stale: boolean;
}

function figureRow(
  base: Pick<FigureLogRow, 'id' | 'name' | 'area' | 'valueText' | 'sourceId' | 'date'> & { confidence?: SourceConfidence | '' },
  sources: readonly SourceEntry[],
  today: string,
): FigureLogRow {
  const source = sourceById(sources, base.sourceId);
  return {
    ...base,
    sourceName: source?.name ?? '',
    confidence: base.confidence ?? source?.confidence ?? '',
    flagged: !source,
    stale: source ? isStale(source, today) : false,
  };
}

/** Every figure on this page, whichever record holds it. Flagged ones come first. */
export function figureLogRows(
  input: {
    figures: readonly MarketFigure[];
    models: readonly SizingModel[];
    profiles: readonly CompetitorProfile[];
    competitors: readonly Pick<Competitor, 'id' | 'name'>[];
    categories: readonly Pick<MarketCategory, 'id' | 'name'>[];
    sources: readonly SourceEntry[];
  },
  today: string = TODAY,
): FigureLogRow[] {
  const { sources } = input;
  const categoryName = (id: string): string => input.categories.find((c) => c.id === id)?.name ?? id;
  const live = input.figures.map((figure) =>
    figureRow(
      {
        id: figure.id,
        name: figure.name,
        area: 'Live figures',
        valueText: fmtFigureValue(figure.value, figure),
        sourceId: figure.sourceId,
        date: figure.date,
        confidence: figure.confidence,
      },
      sources,
      today,
    ),
  );
  const sizing = input.models.flatMap((model) =>
    (['top-down', 'bottom-up'] as const).flatMap((method) =>
      driversOf(model, method).map((driver) =>
        figureRow(
          {
            id: `${model.id}-${driver.key}`,
            name: `${categoryName(model.categoryId)}, ${SIZING_METHOD_LABEL[method].toLowerCase()}: ${driver.label}`,
            area: 'Sizing model',
            valueText: fmtDriverValue(driver, model.currency),
            sourceId: driver.sourceId,
            date: driver.reviewedOn,
          },
          sources,
          today,
        ),
      ),
    ),
  );
  const rivals = input.profiles.flatMap((profile) => {
    const rival = input.competitors.find((c) => c.id === profile.id)?.name ?? profile.id;
    const common = { area: 'Competitor profiles', sourceId: profile.sourceId, date: profile.date, confidence: profile.confidence } as const;
    return [
      figureRow({ ...common, id: `${profile.id}-share`, name: `${rival}: share estimate`, valueText: `${profile.sharePct.toFixed(1)}%` }, sources, today),
      figureRow({ ...common, id: `${profile.id}-price`, name: `${rival}: price index`, valueText: profile.priceIndex.toFixed(1) }, sources, today),
    ];
  });
  const rows = [...live, ...sizing, ...rivals];
  return [...rows.filter((r) => r.flagged), ...rows.filter((r) => !r.flagged)];
}

export type SourceOrigin = 'Source' | 'Competitor feed' | 'Listening summary';

export interface SourceLogRow {
  id: string;
  name: string;
  kind: SourceEntry['kind'];
  origin: SourceOrigin;
  ownerStakeholderId: string;
  date: string;
  confidence: SourceConfidence;
  refreshCycleDays: number;
  ageDays: number;
  stale: boolean;
  refreshDueOn: string;
  figureCount: number;
  simulated: boolean;
}

/** FR-3.1.04, and FR-3.4.04's published summaries with their dates. */
export function sourceLogRows(
  input: {
    sources: readonly SourceEntry[];
    feedSources: readonly SourceEntry[];
    summaries: readonly PublishedSummary[];
    figureRows: readonly Pick<FigureLogRow, 'sourceId'>[];
  },
  today: string = TODAY,
): SourceLogRow[] {
  const row = (source: SourceEntry, origin: SourceOrigin, simulated: boolean): SourceLogRow => ({
    ...source,
    origin,
    ageDays: ageInDays(source.date, today),
    stale: isStale(source, today),
    refreshDueOn: daysBefore(source.date, -source.refreshCycleDays),
    figureCount: input.figureRows.filter((r) => r.sourceId === source.id).length,
    simulated,
  });
  const summaryRows = input.summaries.map((summary) =>
    row(
      {
        id: summary.id,
        name: summary.title,
        kind: 'Listening',
        ownerStakeholderId: summary.publishedByStakeholderId,
        date: summary.publishedDate,
        confidence: 'Medium',
        refreshCycleDays: LISTENING_SUMMARY_CYCLE_DAYS,
      },
      'Listening summary',
      summary.simulated,
    ),
  );
  return [
    ...input.sources.map((s) => row(s, 'Source', false)),
    ...input.feedSources.map((s) => row(s, 'Competitor feed', true)),
    ...summaryRows,
  ];
}

/* ------------------------------------------------------------------ */
/* FR-3.1.05 Executive view                                            */
/* ------------------------------------------------------------------ */

export const PORTFOLIO_GROUP = 'portfolio';
/** How far back the competitor moves tile counts. */
export const MOVES_WINDOW_DAYS = 90;

export const sourceLogPath = (sourceId: string): string => `/market?tab=sources&source=${sourceId}`;
export const figureLogPath = (figureId: string): string => `/market?tab=sources&figure=${figureId}`;

export type TileFreshness = 'Fresh' | 'Stale' | 'No source';

export interface ExecutiveTile {
  id: string;
  /** A category id, or `PORTFOLIO_GROUP`. */
  groupId: string;
  view: GovernedTileView;
  freshness: TileFreshness;
  freshnessNote: string;
  confidence: SourceConfidence | '';
  /** The tile's entry in the source log. */
  link: string;
  linkLabel: string;
  note?: string;
}

interface TileSource {
  freshness: TileFreshness;
  freshnessNote: string;
  stale: boolean;
  staleText?: string;
}

/** FR-3.1.05. A tile is as fresh as its source, using the same rule as the log. */
export function tileFreshness(source: SourceEntry | undefined, today: string = TODAY): TileSource {
  if (!source) return { freshness: 'No source', freshnessNote: 'No source on record.', stale: false };
  const age = ageInDays(source.date, today);
  const note = `${age} days old on a ${source.refreshCycleDays} day cycle`;
  return isStale(source, today)
    ? { freshness: 'Stale', freshnessNote: `Source ${note}.`, stale: true, staleText: `Stale: ${source.name} is ${note}.` }
    : { freshness: 'Fresh', freshnessNote: `Source ${note}.`, stale: false };
}

const withSource = (definition: string, source: SourceEntry | undefined, date: string, confidence: string): string =>
  source ? `${definition} Source: ${source.name}, ${fmtDate(date)}, ${confidence} confidence.` : `${definition} No source on record.`;

function trendOf(figure: MarketFigure): GovernedTileView['trend'] {
  const previous = figure.history[0]?.value;
  if (!previous) return null;
  const deltaPct = round(((figure.value - previous) / previous) * 100, 1);
  if (deltaPct === 0) return { deltaPct, movement: 'flat', improving: null };
  return { deltaPct, movement: deltaPct > 0 ? 'up' : 'down', improving: deltaPct > 0 };
}

function figureTile(
  figure: MarketFigure,
  detail: { name: string; definition: string; unitLabel: string; note?: string; reportingCurrency?: string },
  sources: readonly SourceEntry[],
  today: string,
): ExecutiveTile {
  const source = sourceById(sources, figure.sourceId);
  const { freshness, freshnessNote, stale, staleText } = tileFreshness(source, today);
  return {
    id: `tile-${figure.id}`,
    groupId: figure.categoryId,
    view: {
      name: detail.name,
      definition: withSource(detail.definition, source, figure.date, figure.confidence),
      unitLabel: detail.unitLabel,
      valueText: fmtFigureValue(figure.value, figure),
      valueHint: reportingCurrencyHint(figure.value, figure.currency, detail.reportingCurrency) ?? undefined,
      status: 'No target',
      trend: trendOf(figure),
      confidence: tileConfidence(figure.confidence),
      periodLabel: figure.periodLabel,
      lastRefreshAt: source ? `${source.date}T00:00:00Z` : null,
      sourceLabel: source ? `${source.name} (seeded)` : 'No source',
      stale,
      staleText,
    },
    freshness,
    freshnessNote,
    confidence: figure.confidence,
    link: source ? sourceLogPath(source.id) : figureLogPath(figure.id),
    linkLabel: source ? 'Source log entry' : 'Flagged in the source log',
    note: detail.note,
  };
}

/** The source that worries most: a missing one, then a stale one, then the oldest. */
export function weakestSource(
  sourceIds: readonly string[],
  sources: readonly SourceEntry[],
  today: string = TODAY,
): SourceEntry | undefined {
  const found = sourceIds.map((id) => sourceById(sources, id));
  if (found.some((s) => !s)) return undefined;
  const known = found.filter((s): s is SourceEntry => Boolean(s));
  return known.find((s) => isStale(s, today)) ?? [...known].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
}

export function personaCutText(figure: Pick<MarketFigure, 'personaCuts'>, personas: readonly { id: string; name: string }[]): string {
  return figure.personaCuts
    .map((cut) => `${personas.find((p) => p.id === cut.personaId)?.name ?? cut.personaId} ${cut.sharePct.toFixed(1)}%`)
    .join(', ');
}

function shareOfVoiceTile(
  shares: readonly MarketFigure[],
  sources: readonly SourceEntry[],
  today: string,
): ExecutiveTile {
  const source = weakestSource(shares.map((f) => f.sourceId), sources, today);
  const { freshness, freshnessNote, stale, staleText } = tileFreshness(source, today);
  const total = round(shares.reduce((sum, f) => sum + f.value, 0), 1);
  const lead = shares.find((f) => f.sourceId === source?.id) ?? shares[0];
  return {
    id: 'tile-share-of-voice',
    groupId: PORTFOLIO_GROUP,
    view: {
      name: 'Share of voice',
      definition: withSource(
        'Share of tracked category conversation held by the brands in scope, added together.',
        source,
        lead?.date ?? '',
        lead?.confidence ?? '',
      ),
      unitLabel: 'percent of tracked conversation',
      valueText: shares.length > 0 ? `${total.toFixed(1)}%` : 'No figure',
      status: shares.length > 0 ? 'No target' : 'No data yet',
      trend: null,
      confidence: tileConfidence(lead?.confidence ?? ''),
      periodLabel: lead?.periodLabel ?? 'No period',
      lastRefreshAt: source ? `${source.date}T00:00:00Z` : null,
      sourceLabel: source ? `${source.name} (seeded)` : 'No source',
      stale,
      staleText,
    },
    freshness,
    freshnessNote,
    confidence: lead?.confidence ?? '',
    link: source ? sourceLogPath(source.id) : '/market?tab=sources',
    linkLabel: source ? 'Source log entry' : 'Flagged in the source log',
  };
}

function competitorMovesTile(
  feed: readonly CompetitorFeedItem[],
  sources: readonly SourceEntry[],
  today: string,
): ExecutiveTile {
  const since = daysBefore(today, MOVES_WINDOW_DAYS);
  const moves = feed.filter((item) => item.date >= since);
  const newest = feedNewestFirst(moves)[0];
  const source = newest ? sourceById(sources, feedSourceId(newest.provider)) : undefined;
  const { freshness, freshnessNote, stale, staleText } = tileFreshness(source, today);
  const unreviewed = moves.filter(isFeedItemHighlighted).length;
  return {
    id: 'tile-competitor-moves',
    groupId: PORTFOLIO_GROUP,
    view: {
      name: 'Competitor moves',
      definition: withSource(
        `Pricing, launch and messaging changes picked up in the last ${MOVES_WINDOW_DAYS} days.`,
        source,
        source?.date ?? '',
        source?.confidence ?? '',
      ),
      unitLabel: 'moves by tracked competitors',
      valueText: String(moves.length),
      status: moves.length > 0 ? 'No target' : 'No data yet',
      trend: null,
      confidence: tileConfidence(source?.confidence ?? ''),
      periodLabel: `Last ${MOVES_WINDOW_DAYS} days`,
      lastRefreshAt: source ? `${source.date}T00:00:00Z` : null,
      sourceLabel: source ? source.name : 'No source',
      stale,
      staleText,
    },
    freshness,
    freshnessNote,
    confidence: source?.confidence ?? '',
    link: source ? sourceLogPath(source.id) : '/market?tab=sources',
    linkLabel: source ? 'Source log entry' : 'Flagged in the source log',
    note: `${unreviewed} of ${moves.length} not reviewed yet`,
  };
}

/** FR-3.1.01's KPI: the dashboard tile that counts stale entries. */
export function freshnessTile(entries: readonly AnalysisEntry[], sources: readonly SourceEntry[], today: string = TODAY): ExecutiveTile {
  const kpi = analysisFreshness(entries, sources, today);
  const stale = kpi.stale > 0;
  return {
    id: 'tile-analysis-freshness',
    groupId: PORTFOLIO_GROUP,
    view: {
      name: 'Analysis freshness',
      definition: 'Share of PESTEL and SWOT entries still inside their source refresh cycle. A stale entry counts against it.',
      formula: 'fresh entries / all entries',
      unitLabel: 'percent of entries',
      valueText: kpi.freshPct === null ? 'No entries' : `${kpi.freshPct.toFixed(1)}%`,
      status: kpi.total === 0 ? 'No data yet' : 'No target',
      trend: null,
      confidence: 'Tested',
      periodLabel: `As of ${fmtDate(today)}`,
      lastRefreshAt: `${today}T00:00:00Z`,
      sourceLabel: 'PESTEL and SWOT entries (seeded)',
      stale,
      staleText: stale ? `Stale: ${kpi.stale} of ${kpi.total} entries are past their cycle.` : undefined,
    },
    freshness: stale ? 'Stale' : 'Fresh',
    freshnessNote: `${kpi.stale} stale of ${kpi.total} entries.`,
    confidence: 'High',
    link: '/market?tab=analysis',
    linkLabel: 'Open the entries',
  };
}

/** FR-3.1.05. Read-only: market size and growth per category, then the portfolio tiles. */
export function executiveTiles(
  input: {
    categories: readonly MarketCategory[];
    figures: readonly MarketFigure[];
    sources: readonly SourceEntry[];
    feed: readonly CompetitorFeedItem[];
    entries: readonly AnalysisEntry[];
    personas: readonly { id: string; name: string }[];
    reportingCurrency?: string;
  },
  today: string = TODAY,
): ExecutiveTile[] {
  const { categories, figures, sources, personas, reportingCurrency } = input;
  const byCategory = categories.flatMap((category) => {
    const size = figures.find((f) => f.categoryId === category.id && f.kind === 'Market size');
    const growth = figures.find((f) => f.categoryId === category.id && f.kind === 'Growth');
    const cut = size ? personaCutText(size, personas) : '';
    return [
      size &&
        figureTile(
          size,
          {
            name: 'Market size',
            definition: `Total addressable market for ${category.name}, set by the last approved sizing.`,
            unitLabel: `${size.currency} per year, whole category`,
            note: cut ? `Cut by persona: ${cut}` : undefined,
            reportingCurrency,
          },
          sources,
          today,
        ),
      growth &&
        figureTile(
          growth,
          { name: 'Market growth', definition: `Expected growth in ${category.name} market value.`, unitLabel: 'percent per year' },
          sources,
          today,
        ),
    ].filter((tile): tile is ExecutiveTile => Boolean(tile));
  });
  const shares = figures.filter((f) => f.kind === 'Share of voice');
  return [
    ...byCategory,
    shareOfVoiceTile(shares, sources, today),
    competitorMovesTile(input.feed, sources, today),
    freshnessTile([...input.entries], sources, today),
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

/* The shared seed fixes these ids on every pack; `assertMarketLinks` proves it. */
const SRC = {
  sizing: 'SRC-001',
  forecast: 'SRC-002',
  voice: 'SRC-003',
  panel: 'SRC-004',
  finance: 'SRC-005',
  field: 'SRC-006',
} as const;

const FEED_CYCLE_DAYS = 14;

export interface MarketSeed {
  categories: MarketCategory[];
  analysis: AnalysisEntry[];
  sizingModels: SizingModel[];
  figures: MarketFigure[];
  proposals: FigureProposal[];
  competitors: CompetitorProfile[];
  feed: CompetitorFeedItem[];
  feedSources: SourceEntry[];
}

const idOf = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;

const personIn = (db: SeedDB, role: AppRole): string =>
  db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;

const levelOf = (confidence: number): SourceConfidence =>
  confidence >= 0.7 ? 'High' : confidence >= 0.5 ? 'Medium' : 'Low';

function buildCategories(db: SeedDB, edb: EnterpriseDB, brandUnits: Record<string, string[]>): MarketCategory[] {
  return db.marketSizings.map((sizing) => {
    const direct = db.brands.filter((b) => (brandUnits[b.id] ?? []).includes(sizing.businessUnitId));
    const parents = direct.flatMap((b) => (b.parentBrandId ? [b.parentBrandId] : []));
    const models = new Set(direct.map((b) => businessModelOf(b.id, edb)));
    return {
      id: `CAT-${sizing.businessUnitId}`,
      businessUnitId: sizing.businessUnitId,
      sizingId: sizing.id,
      name: db.businessUnits.find((u) => u.id === sizing.businessUnitId)?.name ?? sizing.businessUnitId,
      directBrandIds: direct.map((b) => b.id),
      brandIds: direct.length > 0 ? [...new Set([...direct.map((b) => b.id), ...parents])] : db.brands.map((b) => b.id),
      model: models.size === 1 ? [...models][0] : 'mixed',
    };
  });
}

function seedSizingDrivers(
  sizing: MarketSizing,
  category: MarketCategory,
  headline: SizingMethod,
): Pick<SizingModel, 'topDown' | 'bottomUp'> {
  const lens = lensOfModel(category.model);
  const reviewed = (key: string): string => daysBefore(TODAY, 5 + Math.round(stableFraction(`${sizing.id}-${key}`) * 50));
  const note = (prefix: string, fallback: string): string =>
    sizing.assumptions.find((a) => a.startsWith(prefix)) ?? fallback;
  const serviceable = round((sizing.sam / sizing.tam) * 100, 2);
  const obtainable = round((sizing.som / sizing.sam) * 100, 2);
  /* The other method is a cross-check, so it lands near the headline but not on it. */
  const drift = 0.9 + stableFraction(`${sizing.id}-drift`) * 0.2;
  const crossCheck = Math.round(sizing.tam * drift);
  const perUnit = stableFraction(`${sizing.id}-value`);
  const annualValue =
    category.model === 'B2B'
      ? 120_000 + Math.round(perUnit * 180) * 1000
      : category.model === 'B2C'
        ? 200 + Math.round(perUnit * 60) * 10
        : 2000 + Math.round(perUnit * 60) * 100;
  const bottomUpTotal = headline === 'bottom-up' ? sizing.tam : crossCheck;
  const samNote = note('SAM', 'The share of the market we can serve today.');
  const somNote = note('SOM', 'The share of the serviceable market we expect to win.');
  return {
    topDown: [
      { key: 'totalMarket', kind: 'Input', label: 'Total market value', note: note('TAM', 'Published total for the category.'), value: headline === 'top-down' ? sizing.tam : crossCheck, unit: 'currency', sourceId: SRC.sizing, reviewedOn: reviewed('total') },
      { key: 'serviceableShare', kind: 'Assumption', label: 'Serviceable share', note: samNote, value: serviceable, unit: 'percent', sourceId: SRC.forecast, reviewedOn: reviewed('serviceable') },
      { key: 'obtainableShare', kind: 'Assumption', label: 'Obtainable share', note: somNote, value: obtainable, unit: 'percent', sourceId: SRC.field, reviewedOn: reviewed('obtainable') },
    ],
    bottomUp: [
      { key: 'addressableUnits', kind: 'Input', label: `Addressable ${lens.unitNoun}`, note: `Count of ${lens.unitNoun} in the category.`, value: Math.round(bottomUpTotal / annualValue), unit: 'count', sourceId: SRC.sizing, reviewedOn: reviewed('units') },
      { key: 'annualValue', kind: 'Input', label: 'Average annual value', note: `Annual revenue per one of the ${lens.unitNoun}.`, value: annualValue, unit: 'currency', sourceId: SRC.finance, reviewedOn: reviewed('value') },
      { key: 'reachableShare', kind: 'Assumption', label: 'Reachable share', note: samNote, value: serviceable, unit: 'percent', sourceId: SRC.forecast, reviewedOn: reviewed('reachable') },
      { key: 'winRate', kind: 'Assumption', label: 'Win rate', note: somNote, value: obtainable, unit: 'percent', sourceId: SRC.field, reviewedOn: reviewed('win') },
    ],
  };
}

function buildSizingModels(db: SeedDB, categories: readonly MarketCategory[]): SizingModel[] {
  const analyst = personIn(db, MARKET_ANALYST_ROLE);
  const lead = personIn(db, STRATEGY_LEAD_ROLE);
  const finance = personIn(db, FINANCE_ROLE);
  return db.marketSizings.map((sizing, index) => {
    const category = categories.find((c) => c.sizingId === sizing.id) as MarketCategory;
    const headlineMethod: SizingMethod = /^bottom-up/i.test(sizing.methodology) ? 'bottom-up' : 'top-down';
    const drivers = seedSizingDrivers(sizing, category, headlineMethod);
    const model: SizingModel = {
      id: sizing.id,
      categoryId: category.id,
      currency: sizing.currency,
      methodology: sizing.methodology,
      citation: sizing.sourceLabel,
      headlineMethod,
      ...drivers,
      context: sizing.assumptions.map((text, n) => ({
        id: `${sizing.id}-C${n + 1}`,
        text,
        sourceId: SRC.sizing,
        reviewedOn: sizing.updatedAt.slice(0, 10),
      })),
      status: 'Draft',
      summary: null,
      financeReview: null,
      log: [{ on: sizing.updatedAt.slice(0, 10), actorStakeholderId: analyst, action: 'Edited', reason: 'Seeded from the market sizing record.' }],
    };
    /* One locked, one waiting on the strategy lead, the rest still draft. */
    if (index === 0) {
      const on = daysBefore(TODAY, 3);
      const reviewed = { ...model, ...(submitted(model, analyst, finance, daysBefore(TODAY, 5))) };
      const approved = approveSizing(reviewed, lead, on);
      return approved.ok ? { ...reviewed, ...approved.patch } : reviewed;
    }
    return index === 1 ? { ...model, ...submitted(model, analyst, finance, daysBefore(TODAY, 2)) } : model;
  });
}

function submitted(model: SizingModel, analyst: string, finance: string, on: string): Partial<SizingModel> {
  const sent = submitSizing(model, analyst, on);
  const after = sent.ok ? { ...model, ...sent.patch } : model;
  const checked = recordFinanceReview(after, finance, on);
  return checked.ok ? { ...after, ...checked.patch } : after;
}

/** The latest observation per brand, reading a quarter as its final month. */
function latestShare(rows: readonly ShareOfVoice[], brandId: string): ShareOfVoice | undefined {
  const key = (period: string): string => {
    const quarter = /^(\d{4})-Q(\d)$/.exec(period);
    return quarter ? `${quarter[1]}-${String(Number(quarter[2]) * 3).padStart(2, '0')}` : period;
  };
  return rows
    .filter((r) => r.brandId === brandId)
    .reduce<ShareOfVoice | undefined>((best, r) => (!best || key(r.period) >= key(best.period) ? r : best), undefined);
}

function buildFigures(
  db: SeedDB,
  categories: readonly MarketCategory[],
  models: readonly SizingModel[],
  sources: readonly SourceEntry[],
): MarketFigure[] {
  const figures: MarketFigure[] = [];
  const add = (figure: Omit<MarketFigure, 'id' | 'brandId' | 'sizingId' | 'personaCuts' | 'history' | 'date' | 'confidence'> & Partial<MarketFigure>): void => {
    const source = sourceById(sources, figure.sourceId);
    figures.push({
      id: idOf('FIG', figures.length + 1),
      brandId: '',
      sizingId: '',
      personaCuts: [],
      history: [],
      date: source?.date ?? '',
      confidence: source?.confidence ?? '',
      ...figure,
    });
  };
  /* A category with consumer reach reads the stale panel, so a tile shows stale on load. */
  const panelCategory = categories.find((c) => c.model !== 'B2B') ?? categories[0];
  categories.forEach((category, index) => {
    const sizing = db.marketSizings.find((s) => s.id === category.sizingId) as MarketSizing;
    const model = models.find((m) => m.id === sizing.id) as SizingModel;
    const { currency } = sizing;
    add({
      name: `${category.name} market size`,
      kind: 'Market size',
      categoryId: category.id,
      /* The model's own output, so re-approving an unchanged sizing moves nothing. */
      value: sizingOutputs(driversOf(model, model.headlineMethod), model.headlineMethod).tam,
      unit: 'currency',
      currency,
      sourceId: SRC.sizing,
      confidence: levelOf(sizing.confidence),
      periodLabel: `FY${TODAY.slice(0, 4)}`,
      sizingId: sizing.id,
      /* Only the first category holds persona data; the rest show none. */
      personaCuts:
        index === 0
          ? db.customerPersonas.slice(0, 2).map((p) => ({ personaId: p.id, sharePct: round(18 + stableFraction(`${category.id}-${p.id}`) * 20, 1) }))
          : [],
    });
    add({
      name: `${category.name} market growth`,
      kind: 'Growth',
      categoryId: category.id,
      value: round(2.5 + stableFraction(`${category.id}-growth`) * 9, 1),
      unit: 'percent',
      currency,
      sourceId: category.id === panelCategory.id ? SRC.panel : SRC.forecast,
      periodLabel: 'Next 12 months',
    });
    add({
      name: `${category.name} penetration estimate`,
      kind: 'Penetration',
      categoryId: category.id,
      value: round(8 + stableFraction(`${category.id}-penetration`) * 30, 1),
      unit: 'percent',
      currency,
      /* FR-3.1.04's flag: the first category's estimate has no source yet. */
      sourceId: index === 0 ? '' : SRC.field,
      periodLabel: 'Latest estimate',
    });
  });
  db.brands.forEach((brand) => {
    const share = latestShare(db.shareOfVoice, brand.id);
    const category = categories.find((c) => c.directBrandIds.includes(brand.id)) ?? categories.find((c) => c.brandIds.includes(brand.id));
    if (!share || !category) return;
    add({
      name: `${brand.name} share of voice`,
      kind: 'Share of voice',
      categoryId: category.id,
      brandId: brand.id,
      value: share.pct,
      unit: 'percent',
      currency: db.marketSizings[0].currency,
      sourceId: SRC.voice,
      periodLabel: share.period,
    });
  });
  return figures;
}

/** One proposal in each state. The approved one really did move its figure. */
function buildProposals(db: SeedDB, figures: MarketFigure[]): FigureProposal[] {
  const analyst = personIn(db, MARKET_ANALYST_ROLE);
  const lead = personIn(db, STRATEGY_LEAD_ROLE);
  const proposals: FigureProposal[] = [];
  const open = figures.find((f) => f.kind === 'Growth' && f.sourceId === SRC.panel);
  if (open) {
    proposals.push({
      id: idOf('PRP', 1),
      figureId: open.id,
      proposedValue: round(open.value + 0.8, 1),
      rationale: 'The latest analyst forecast is more recent than the panel this figure rests on.',
      sourceId: SRC.forecast,
      date: daysBefore(TODAY, 70),
      confidence: 'Medium',
      proposedByStakeholderId: analyst,
      proposedOn: daysBefore(TODAY, 2),
      status: 'In review',
      reviewerStakeholderId: '',
      decidedOn: '',
      decisionReason: '',
    });
  }
  const moved = figures.find((f) => f.kind === 'Penetration' && f.sourceId === SRC.field);
  if (moved) {
    const decidedOn = daysBefore(TODAY, 20);
    const proposal: FigureProposal = {
      id: idOf('PRP', 2),
      figureId: moved.id,
      proposedValue: round(moved.value + 1.5, 1),
      rationale: 'Field teams counted more active customers in the last quarter.',
      sourceId: SRC.field,
      date: moved.date,
      confidence: moved.confidence || 'Low',
      proposedByStakeholderId: analyst,
      proposedOn: daysBefore(TODAY, 23),
      status: 'In review',
      reviewerStakeholderId: '',
      decidedOn: '',
      decisionReason: '',
    };
    const decided = approveProposal(proposal, moved, lead, 'Consistent with the sales pipeline.', decidedOn);
    Object.assign(moved, decided.figure);
    proposals.push({ ...proposal, ...decided.proposal });
  }
  const refused = figures.find((f) => f.kind === 'Share of voice');
  if (refused) {
    proposals.push({
      id: idOf('PRP', 3),
      figureId: refused.id,
      proposedValue: round(refused.value + 2, 1),
      rationale: 'A partner report suggests a higher share this quarter.',
      sourceId: SRC.field,
      date: daysBefore(TODAY, 30),
      confidence: 'Low',
      proposedByStakeholderId: analyst,
      proposedOn: daysBefore(TODAY, 28),
      status: 'Rejected',
      reviewerStakeholderId: lead,
      decidedOn: daysBefore(TODAY, 26),
      decisionReason: 'The tracker does not support it, and the partner report is not independent.',
    });
  }
  return proposals;
}

const FIELD_OF_MOVE: Record<Competitor['moves'][number]['moveType'], FeedField> = {
  pricing: 'Pricing',
  launch: 'Launches',
  campaign: 'Messaging',
  partnership: 'Messaging',
};

function buildFeed(db: SeedDB): CompetitorFeedItem[] {
  const reviewer = personIn(db, PRODUCT_MARKETING_ROLE);
  const moves = db.competitors.flatMap((c) => c.moves.map((move) => ({ competitorId: c.id, move })));
  const oldestFirst = [...moves].sort((a, b) => Date.parse(a.move.date) - Date.parse(b.move.date));
  return oldestFirst.map(({ competitorId, move }, index) => {
    /* Anything from the last month has not been looked at yet. */
    const reviewed = ageInDays(move.date) > 30;
    return {
      id: idOf('CFI', index + 1),
      competitorId,
      provider: FEED_PROVIDERS[index % FEED_PROVIDERS.length],
      date: move.date,
      field: FIELD_OF_MOVE[move.moveType],
      title: move.title,
      note: move.note ?? '',
      reviewed,
      reviewedByStakeholderId: reviewed ? reviewer : '',
      reviewedOn: reviewed ? daysBefore(move.date, -2) : '',
      simulated: true,
    };
  });
}

function buildFeedSources(db: SeedDB, feed: readonly CompetitorFeedItem[], pack: DemoPackId): SourceEntry[] {
  const owner = personIn(db, MARKET_ANALYST_ROLE);
  return FEED_PROVIDERS.map((provider) => {
    const newest = feedNewestFirst(feed.filter((item) => item.provider === provider))[0];
    return {
      id: feedSourceId(provider),
      name: sellsThroughRetail(pack) ? `${feedProviderLabel(provider, pack)}, simulated` : `${provider} competitor feed (simulated)`,
      kind: 'Syndicated',
      ownerStakeholderId: owner,
      date: newest?.date ?? daysBefore(TODAY, FEED_CYCLE_DAYS),
      confidence: 'Medium',
      refreshCycleDays: FEED_CYCLE_DAYS,
    };
  });
}

function buildCompetitors(db: SeedDB, sources: readonly SourceEntry[]): CompetitorProfile[] {
  const source = sourceById(sources, SRC.field);
  return db.competitors.map((competitor) => {
    const latest = (type: string): string | undefined =>
      [...competitor.moves].reverse().find((m) => m.moveType === type)?.title;
    return {
      id: competitor.id,
      pricing: latest('pricing') ?? 'List pricing held. No pricing move on record.',
      priceIndex: round(85 + stableFraction(`${competitor.id}-price`) * 30, 1),
      launches: competitor.moves.filter((m) => m.moveType === 'launch').map(({ date, title }) => ({ date, title })),
      messaging: latest('campaign') ?? competitor.summary,
      sharePct: round(4 + stableFraction(`${competitor.id}-share`) * 12, 1),
      sourceId: SRC.field,
      date: source?.date ?? TODAY,
      confidence: source?.confidence ?? 'Low',
    };
  });
}

interface EntryContext {
  segment: string;
  category: string;
  brand: string;
  region: string;
  trend: string;
  rival: string;
  move: string;
  serviceable: string;
}

/**
 * MKT-004. The rules a consumer category answers to, named per category: a beauty brand
 * reads cosmetics labelling and import rules, a food brand food labelling, a home care brand
 * detergent labelling. A category the words do not place reads consumer product rules.
 */
export function categoryRegulation(category: string): string {
  if (/beauty|personal care|cosmetic|skin|hair/i.test(category)) return 'Cosmetics labelling and import rules';
  if (/food|refreshment|tea|beverage|drink/i.test(category)) return 'Food labelling and health-claim rules';
  if (/home care|household|laundry|dish|clean/i.test(category)) return 'Detergent labelling and chemical safety rules';
  return 'Consumer product labelling rules';
}

function entryText(factor: AnalysisFactor, b2c: boolean, c: EntryContext, consumer = false): string {
  const text: Record<AnalysisFactor, string> = {
    Political: consumer
      ? `${categoryRegulation(c.category)} in ${c.region} shape what ${c.category} brands can promise ${c.segment}.`
      : b2c
      ? `Consumer policy in ${c.region} shapes what ${c.category} brands can promise ${c.segment}.`
      : `Procurement and trade policy in ${c.region} shapes how ${c.segment} buy in ${c.category}.`,
    Economic: b2c
      ? `Household budgets set the pace of spend among ${c.segment}.`
      : `Capital budgets set the pace of spend among ${c.segment}.`,
    Social: b2c
      ? `Attitudes among ${c.segment} are moving, going by the last consumer panel wave.`
      : `Buying committees in ${c.segment} expect peer proof before they shortlist.`,
    Technological: c.trend,
    Environmental: b2c
      ? `Sustainability claims need proof before they reach ${c.segment}.`
      : `Sustainability criteria now appear in supplier scoring for ${c.segment}.`,
    Legal: b2c
      ? `Advertising and consumer rules differ by market, so claims to ${c.segment} need local review.`
      : `Contract and data rules differ by market, so claims to ${c.segment} need local review.`,
    Strengths: `${c.brand} already reaches ${c.segment} with an established presence in ${c.category}.`,
    Weaknesses: b2c
      ? `Repeat behaviour among ${c.segment} is not yet measured per household.`
      : `Coverage of ${c.segment} depends on a small number of account teams.`,
    Opportunities: `The serviceable ${c.category} market stands at ${c.serviceable}, and ${c.segment} are the nearest part of it.`,
    Threats: `${c.rival}: ${c.move}.`,
  };
  return text[factor];
}

function buildAnalysis(
  db: SeedDB,
  segments: readonly TargetSegment[],
  categories: readonly MarketCategory[],
  sources: readonly SourceEntry[],
  /** MKT-004: a company selling through retailers writes every entry in consumer terms. */
  consumer = false,
): AnalysisEntry[] {
  const author = personIn(db, MARKET_ANALYST_ROLE);
  const sourceOf: Record<AnalysisFactor, string> = {
    Political: SRC.forecast,
    Economic: SRC.forecast,
    Social: SRC.voice,
    Technological: SRC.sizing,
    Environmental: SRC.sizing,
    Legal: SRC.field,
    Strengths: SRC.voice,
    Weaknesses: SRC.field,
    Opportunities: SRC.sizing,
    Threats: SRC.field,
  };
  const entries: AnalysisEntry[] = [];
  segments.forEach((segment, index) => {
    const category = categoryOfSegment(segment, categories) as MarketCategory;
    const sizing = db.marketSizings.find((s) => s.id === category.sizingId) as MarketSizing;
    const trend = db.marketTrends.find((t) => t.businessUnitId === category.businessUnitId) ?? db.marketTrends[0];
    const rival = db.competitors.find((c) => c.focusBrandIds.some((id) => category.brandIds.includes(id))) ?? db.competitors[0];
    const move = rival.moves[rival.moves.length - 1];
    const brandId = segment.brandIds[0] ?? category.directBrandIds[0];
    const region = db.regions[index % db.regions.length];
    const context: EntryContext = {
      segment: segment.name,
      category: category.name,
      brand: db.brands.find((b) => b.id === brandId)?.name ?? db.org.name,
      region: region.name,
      trend: `${trend.label}: ${trend.insight}`,
      rival: rival.name,
      move: move?.title ?? rival.summary,
      serviceable: fmtMarketMoney(sizing.sam, sizing.currency),
    };
    const b2c = consumer || segment.applies === 'B2C' || (segment.applies === 'both' && category.model === 'B2C');
    const add = (framework: AnalysisFramework, factor: AnalysisFactor): void => {
      /* Every other segment's social read rests on the old panel, so it is past its cycle. */
      const onPanel = factor === 'Social' && index % 2 === 0;
      const source = sourceById(sources, onPanel ? SRC.panel : sourceOf[factor]);
      entries.push({
        id: idOf('ANL', entries.length + 1),
        segmentId: segment.id,
        framework,
        factor,
        text: entryText(factor, b2c, context, consumer),
        sourceId: source?.id ?? '',
        date: source?.date ?? TODAY,
        confidence: source?.confidence ?? 'Low',
        regionId: factor === 'Political' ? region.id : '',
        authorStakeholderId: author,
      });
    };
    PESTEL_FACTORS.forEach((factor) => add('PESTEL', factor));
    SWOT_QUADRANTS.forEach((factor) => add('SWOT', factor));
  });
  return entries;
}

const cache = new Map<DemoPackId, MarketSeed>();

export function getMarketSeed(pack: DemoPackId = activeDemoPackId()): MarketSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const shared = getBrandMarketSeed(pack);
  const categories = buildCategories(db, edb, getListeningSeed(pack).brandUnits);
  const sizingModels = buildSizingModels(db, categories);
  const figures = buildFigures(db, categories, sizingModels, shared.sources);
  const proposals = buildProposals(db, figures);
  const feed = buildFeed(db);
  const built: MarketSeed = {
    categories,
    analysis: buildAnalysis(db, shared.targetSegments, categories, shared.sources, sellsThroughRetail(pack)),
    sizingModels,
    figures,
    proposals,
    competitors: buildCompetitors(db, shared.sources),
    feed,
    feedSources: buildFeedSources(db, feed, pack),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module. Empty means healthy. The one unsourced figure is deliberate. */
export function assertMarketLinks(seed: MarketSeed, db: SeedDB, sources: readonly SourceEntry[]): string[] {
  const problems: string[] = [];
  const known = (id: string): boolean => sources.some((s) => s.id === id);
  const categoryIds = new Set(seed.categories.map((c) => c.id));
  for (const category of seed.categories) {
    if (!db.businessUnits.some((u) => u.id === category.businessUnitId)) problems.push(`${category.id} -> unit`);
    for (const id of category.brandIds) if (!db.brands.some((b) => b.id === id)) problems.push(`${category.id} -> brand`);
  }
  for (const entry of seed.analysis) if (!known(entry.sourceId)) problems.push(`${entry.id} -> source`);
  for (const model of seed.sizingModels) {
    if (!categoryIds.has(model.categoryId)) problems.push(`${model.id} -> category`);
    for (const driver of [...model.topDown, ...model.bottomUp]) {
      if (!known(driver.sourceId)) problems.push(`${model.id} ${driver.key} -> source`);
    }
  }
  for (const figure of seed.figures) {
    if (!categoryIds.has(figure.categoryId)) problems.push(`${figure.id} -> category`);
    if (figure.sourceId && !known(figure.sourceId)) problems.push(`${figure.id} -> source`);
  }
  for (const proposal of seed.proposals) {
    if (!seed.figures.some((f) => f.id === proposal.figureId)) problems.push(`${proposal.id} -> figure`);
    if (!known(proposal.sourceId)) problems.push(`${proposal.id} -> source`);
  }
  for (const profile of seed.competitors) {
    if (!db.competitors.some((c) => c.id === profile.id)) problems.push(`${profile.id} -> competitor`);
    if (!known(profile.sourceId)) problems.push(`${profile.id} -> source`);
  }
  for (const item of seed.feed) if (!db.competitors.some((c) => c.id === item.competitorId)) problems.push(`${item.id} -> competitor`);
  return problems;
}
