/**
 * FR-4.2.04 and FR-4.2.05: the brand health tracker and index.
 *
 * No research provider is connected. Results come from a deterministic series
 * keyed on the study, so a new study has simulated figures straight away and
 * every screen labels them. The confidence interval is the survey margin of error
 * at 95 percent, from the study's sample size.
 *
 * Seeded states: every measure has a wave outside its interval and waves inside
 * it, and the log holds one earlier weight change.
 */

import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import type { SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { getBrandMarketSeed, isStale, type BrandMarketSeed } from './brandMarket';
import { ENTERPRISE_OWNER_ROLE, HEALTH_RESEARCHER_ROLE } from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import type { DraftErrors } from './programs';
import { statusFor, trendFor, type CellTrend, type GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { EnterpriseDB } from './types';

export const BRAND_MEASURES = ['awareness', 'consideration', 'preference'] as const;
export type BrandMeasure = (typeof BRAND_MEASURES)[number];

export const MEASURE_LABEL: Record<BrandMeasure, string> = {
  awareness: 'Awareness',
  consideration: 'Consideration',
  preference: 'Preference',
};

export const STUDY_CADENCES = ['Monthly', 'Quarterly', 'Half-yearly'] as const;
export type StudyCadence = (typeof STUDY_CADENCES)[number];

export interface BrandStudy {
  id: string;
  name: string;
  brandId: string;
  /** Region id. */
  marketId: string;
  measures: BrandMeasure[];
  targetSegmentId: string;
  cadence: StudyCadence;
  provider: string;
  sampleSize: number;
  ownerStakeholderId: string;
}

export interface TrendPoint {
  period: string;
  /** ISO date the period closed. */
  date: string;
  value: number;
  /** Half-width of the interval, in percentage points. */
  ci: number;
  lower: number;
  upper: number;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

const CADENCE_MONTHS: Record<StudyCadence, number> = { Monthly: 1, Quarterly: 3, 'Half-yearly': 6 };
/** Every cadence covers the same span, so the index does not change make-up over time. */
const HISTORY_MONTHS = 24;
const MEASURE_BASE: Record<BrandMeasure, number> = { awareness: 56, consideration: 36, preference: 22 };

/** Month number (year * 12 + month) that closed the last finished period. */
function lastClosedMonth(today: string, months: number): number {
  const [year, month] = today.split('-').map(Number);
  const closed = year * 12 + month - 2;
  return closed - ((closed + 1) % months);
}

const monthEnd = (monthNumber: number): string =>
  new Date(Date.UTC(Math.floor(monthNumber / 12), (monthNumber % 12) + 1, 0)).toISOString().slice(0, 10);

function periodLabel(monthNumber: number, months: number): string {
  const year = Math.floor(monthNumber / 12);
  const month = monthNumber % 12;
  if (months === 6) return `H${month < 6 ? 1 : 2} ${year}`;
  if (months === 3) return `Q${Math.floor(month / 3) + 1} ${year}`;
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString(DEFAULT_LOCALE, { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** 95 percent margin of error for a percentage from a simple random sample. */
export function marginOfError(percent: number, sampleSize: number): number {
  const share = percent / 100;
  return round1(1.96 * Math.sqrt((share * (1 - share)) / sampleSize) * 100);
}

/** One measure's waves, oldest first. Sampling noise stays inside the interval; one step leaves it. */
export function studySeries(
  study: Pick<BrandStudy, 'id' | 'cadence' | 'sampleSize'>,
  measure: BrandMeasure,
  today: string = TODAY,
): TrendPoint[] {
  const months = CADENCE_MONTHS[study.cadence];
  const count = HISTORY_MONTHS / months;
  const key = `${study.id}-${measure}`;
  const last = lastClosedMonth(today, months);
  const base = MEASURE_BASE[measure] + stableFraction(`${key}-base`) * 14;
  const margin = marginOfError(base, study.sampleSize);
  const stepAt = 2 + Math.floor(stableFraction(`${key}-at`) * (count - 3));
  const step = (stableFraction(`${key}-sign`) < 0.7 ? 1 : -1) * margin * (2 + stableFraction(`${key}-size`) * 0.6);
  return Array.from({ length: count }, (_, wave) => {
    const noise = (stableFraction(`${key}-${wave}`) - 0.5) * margin * 0.8;
    const value = round1(Math.min(99, Math.max(1, base + noise + (wave >= stepAt ? step : 0))));
    const ci = marginOfError(value, study.sampleSize);
    const closed = last - (count - 1 - wave) * months;
    return {
      period: periodLabel(closed, months),
      date: monthEnd(closed),
      value,
      ci,
      lower: round1(value - ci),
      upper: round1(value + ci),
    };
  });
}

export interface TrendChange {
  period: string;
  value: number;
  delta: number;
  note: string;
}

/**
 * FR-4.2.04. A change exists only when the new value falls outside the previous
 * wave's interval. Inside it, the movement is noise and is not reported at all.
 */
export function trendChange(
  previous: TrendPoint | undefined,
  current: TrendPoint,
): TrendChange | null {
  if (!previous || (current.value >= previous.lower && current.value <= previous.upper)) return null;
  const delta = round1(current.value - previous.value);
  const shown = `${delta > 0 ? '+' : ''}${delta.toFixed(1)} pts`;
  return {
    period: current.period,
    value: current.value,
    delta,
    note: `${shown} against ${previous.period}, outside the ±${previous.ci.toFixed(1)} pt interval.`,
  };
}

export function trendChanges(points: readonly TrendPoint[]): TrendChange[] {
  return points.flatMap((point, index) => trendChange(points[index - 1], point) ?? []);
}

export interface StudyDraft {
  name: string;
  brandId: string;
  marketId: string;
  measures: BrandMeasure[];
  targetSegmentId: string;
  cadence: StudyCadence;
  provider: string;
  sampleSize: string;
}

export function emptyStudyDraft(brandId: string, marketId: string): StudyDraft {
  return { name: '', brandId, marketId, measures: [...BRAND_MEASURES], targetSegmentId: '', cadence: 'Quarterly', provider: '', sampleSize: '1000' };
}

export function draftFromStudy(study: BrandStudy): StudyDraft {
  const { name, brandId, marketId, measures, targetSegmentId, cadence, provider, sampleSize } = study;
  return { name, brandId, marketId, measures, targetSegmentId, cadence, provider, sampleSize: String(sampleSize) };
}

export function validateStudyDraft(draft: StudyDraft): DraftErrors {
  const errors: DraftErrors = {};
  const sample = Number(draft.sampleSize);
  if (!draft.name.trim()) errors.name = 'Name the study.';
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.marketId) errors.marketId = 'Choose a market.';
  if (draft.measures.length === 0) errors.measures = 'Choose at least one measure.';
  if (!draft.targetSegmentId) errors.targetSegmentId = 'Choose a target segment.';
  if (!draft.provider.trim()) errors.provider = 'Enter the research provider.';
  if (!Number.isInteger(sample) || sample < 100) errors.sampleSize = 'Enter a whole sample size of at least 100.';
  return errors;
}

export function studyFromDraft(draft: StudyDraft, ownerStakeholderId: string): Omit<BrandStudy, 'id'> {
  return {
    ...draft,
    name: draft.name.trim(),
    provider: draft.provider.trim(),
    measures: BRAND_MEASURES.filter((m) => draft.measures.includes(m)),
    sampleSize: Number(draft.sampleSize),
    ownerStakeholderId,
  };
}

/* ------------------------------------------------------------------ */
/* FR-4.2.05 Brand health index                                        */
/* ------------------------------------------------------------------ */

export type WeightSet = Record<BrandMeasure, number>;

export interface IndexWeights extends WeightSet {
  id: string;
}

export const WEIGHTS_ID = 'BHI-WEIGHTS';

export interface WeightChange {
  id: string;
  before: WeightSet;
  after: WeightSet;
  reason: string;
  changedOn: string;
  changedByStakeholderId: string;
  indexBefore: number | null;
  indexAfter: number | null;
  periodsRecalculated: number;
}

const INDEX_QUARTERS = HISTORY_MONTHS / 3;

const latestBy = (points: readonly TrendPoint[], date: string): TrendPoint | undefined =>
  [...points].reverse().find((p) => p.date <= date);

/**
 * The whole history under one set of weights. Each quarter takes every study's
 * latest wave, averages each measure across studies, then weights the measures.
 * A measure no study runs drops out and the rest are re-based.
 */
export function indexHistory(
  studies: readonly BrandStudy[],
  weights: WeightSet,
  today: string = TODAY,
): TrendPoint[] {
  const last = lastClosedMonth(today, 3);
  const series = studies.flatMap((study) =>
    study.measures.map((measure) => ({ measure, points: studySeries(study, measure, today) })),
  );
  return Array.from({ length: INDEX_QUARTERS }, (_, quarter) => {
    const closed = last - (INDEX_QUARTERS - 1 - quarter) * 3;
    const date = monthEnd(closed);
    const parts = BRAND_MEASURES.flatMap((measure) => {
      const waves = series
        .filter((s) => s.measure === measure)
        .flatMap((s) => latestBy(s.points, date) ?? []);
      if (waves.length === 0 || weights[measure] === 0) return [];
      const value = waves.reduce((sum, w) => sum + w.value, 0) / waves.length;
      const ci = Math.sqrt(waves.reduce((sum, w) => sum + w.ci ** 2, 0)) / waves.length;
      return [{ weight: weights[measure], value, ci }];
    });
    const total = parts.reduce((sum, p) => sum + p.weight, 0);
    if (total === 0) return null;
    const value = round1(parts.reduce((sum, p) => sum + p.weight * p.value, 0) / total);
    const ci = round1(Math.sqrt(parts.reduce((sum, p) => sum + (p.weight * p.ci) ** 2, 0)) / total);
    return { period: periodLabel(closed, 3), date, value, ci, lower: round1(value - ci), upper: round1(value + ci) };
  }).filter((point): point is TrendPoint => point !== null);
}

export type WeightDraft = Record<BrandMeasure, string> & { reason: string };

export const weightTotal = (draft: Record<BrandMeasure, string>): number =>
  BRAND_MEASURES.reduce((sum, m) => sum + Number(draft[m]), 0);

export const weightDraftOf = (weights: WeightSet): WeightDraft => ({
  awareness: String(weights.awareness),
  consideration: String(weights.consideration),
  preference: String(weights.preference),
  reason: '',
});

export function validateWeightDraft(draft: WeightDraft, current: WeightSet): DraftErrors {
  const errors: DraftErrors = {};
  for (const measure of BRAND_MEASURES) {
    const value = Number(draft[measure]);
    if (draft[measure].trim() === '' || !Number.isInteger(value) || value < 0 || value > 100) {
      errors[measure] = `Enter a whole percentage from 0 to 100 for ${MEASURE_LABEL[measure].toLowerCase()}.`;
    }
  }
  if (!BRAND_MEASURES.some((m) => errors[m]) && weightTotal(draft) !== 100) {
    errors.total = `The weights must add up to 100. They add up to ${weightTotal(draft)}.`;
  }
  if (BRAND_MEASURES.every((m) => Number(draft[m]) === current[m])) errors.total = 'Change at least one weight.';
  if (!draft.reason.trim()) errors.reason = 'Say why the weights are changing.';
  return errors;
}

export const weightsOf = (weights: WeightSet): WeightSet => ({
  awareness: weights.awareness,
  consideration: weights.consideration,
  preference: weights.preference,
});

/** FR-4.2.05. The log entry for a change: the new weights re-run the whole history. */
export function weightChangeFor(
  before: WeightSet,
  after: WeightSet,
  ctx: { studies: readonly BrandStudy[]; reason: string; actorId: string; changedOn: string; today?: string },
): Omit<WeightChange, 'id'> {
  const previous = indexHistory(ctx.studies, before, ctx.today);
  const next = indexHistory(ctx.studies, after, ctx.today);
  return {
    before: weightsOf(before),
    after: weightsOf(after),
    reason: ctx.reason.trim(),
    changedOn: ctx.changedOn,
    changedByStakeholderId: ctx.actorId,
    indexBefore: previous.at(-1)?.value ?? null,
    indexAfter: next.at(-1)?.value ?? null,
    periodsRecalculated: next.length,
  };
}

export const weightSummary = (w: WeightSet): string =>
  BRAND_MEASURES.map((m) => `${MEASURE_LABEL[m]} ${w[m].toFixed(1)}%`).join(', ');

const QUARTERLY_REFRESH_DAYS = 92;

/** SCORE-006. The metric key of a company's brand health KPI row, whose target the tile reads. */
export const BRAND_HEALTH_METRIC = 'brand_health_index';

/**
 * SCORE-006. The change against the quarter before, in index points ("−0.3 pts vs Q2 2026").
 * FR-4.2.05 still holds: a change inside the previous quarter's interval is not a movement,
 * so it reads flat and says so; outside it the arrow shows the direction.
 */
export function quarterTrend(previous: TrendPoint | undefined, latest: TrendPoint): CellTrend | null {
  if (!previous) return null;
  const delta = round1(latest.value - previous.value);
  const shown = `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta).toFixed(1)} pts vs ${previous.period}`;
  if (!trendChange(previous, latest)) {
    return { deltaPct: 0, movement: 'flat', improving: null, text: `${shown}, within the ±${previous.ci.toFixed(1)} pt interval` };
  }
  const trend = trendFor({ direction: 'up' }, latest.value, previous.value);
  return trend ? { ...trend, text: shown } : null;
}


/**
 * GRD-012. Which brands the figure covers. A viewer holding only some brands reads them
 * by name and the all-brands figure beside them, so two leaders never compare different
 * numbers believing they are the same.
 */
export function brandHealthScopeNote(
  shownBrandNames: readonly string[],
  allBrandCount: number,
  allBrandsValue: number | null,
): string {
  if (shownBrandNames.length >= allBrandCount) return 'All brands';
  const all = allBrandsValue === null ? 'no figure' : allBrandsValue.toFixed(1);
  return `Your brands: ${[...shownBrandNames].sort((a, b) => a.localeCompare(b, DEFAULT_LOCALE)).join(', ')} (all brands: ${all})`;
}

/**
 * The tile on the scorecard and the executive dashboard. The trend compares the last
 * two quarters. The results stop at the demo clock, so a later `today` reads as a
 * missed refresh.
 */
export function brandHealthTileView(
  studies: readonly BrandStudy[],
  weights: WeightSet,
  today: string = TODAY,
  /** SCORE-006: the index target the company's KPI row sets, when it sets one; GRD-012: the brands the figure covers. */
  options: { target?: number | null; scopeNote?: string } = {},
): GovernedTileView {
  const history = indexHistory(studies, weights);
  const latest = history.at(-1);
  const previous = history.at(-2);
  const target = options.target ?? null;
  return {
    name: 'Brand health index',
    definition: 'One index combining awareness, consideration and preference, with weights set by the CMO. The trend compares the last two quarters; a change inside the confidence interval may be noise.',
    formula: weightSummary(weights),
    unitLabel: 'Index points, per individual surveyed',
    valueText: latest ? latest.value.toFixed(1) : 'No figure',
    valueHint: latest ? `±${latest.ci.toFixed(1)} points at 95 percent confidence` : undefined,
    targetText: target === null ? undefined : target.toFixed(1),
    status: latest ? statusFor({ direction: 'up' }, latest.value, target) : 'No data yet',
    trend: latest ? quarterTrend(previous, latest) : null,
    scopeNote: options.scopeNote,
    confidence: 'Modelled',
    periodLabel: latest?.period ?? 'No period',
    lastRefreshAt: latest ? `${latest.date}T00:00:00Z` : null,
    sourceLabel: 'Simulated tracker series',
    stale: latest ? isStale({ date: latest.date, refreshCycleDays: QUARTERLY_REFRESH_DAYS }, today) : false,
    staleText: 'The quarterly brand health refresh was missed.',
  };
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface BrandHealthSeed {
  studies: BrandStudy[];
  weights: IndexWeights[];
  weightChanges: WeightChange[];
}

const SEED_WEIGHTS: WeightSet = { awareness: 30, consideration: 30, preference: 40 };
const EARLIER_WEIGHTS: WeightSet = { awareness: 40, consideration: 30, preference: 30 };
/* GRD-013: no provider shares a name with another demo company. */
const PROVIDERS = ['Brightline Consumer Panels', 'Northgate Research'];

/** GRD-013. Meridian's trackers run where its brand goals are set. */
const CPG_STUDY_MARKETS: Readonly<Record<string, string>> = {
  'BRD-001': 'REG-GB',
  'BRD-002': 'REG-IN',
  'BRD-004': 'REG-GB',
};
const SAMPLE_SIZES = [1200, 900, 1000, 800];
const CADENCES: StudyCadence[] = ['Quarterly', 'Monthly', 'Quarterly', 'Half-yearly'];

function buildStudies(db: SeedDB, edb: EnterpriseDB, market: BrandMarketSeed, pack: DemoPackId): BrandStudy[] {
  const owner = db.stakeholders.find((s) => s.role === HEALTH_RESEARCHER_ROLE) ?? db.stakeholders[0];
  const segmentFor = (brandId: string): string =>
    (market.targetSegments.find((s) => s.brandIds.includes(brandId)) ?? market.targetSegments.find((s) => s.brandIds.length === 0) ?? market.targetSegments[0]).id;
  const audience = { B2B: 'Decision-maker', B2C: 'Consumer', mixed: 'Reputation' };
  const studies = db.brands.map((brand, index): BrandStudy => ({
    id: `BHS-${String(index + 1).padStart(3, '0')}`,
    name: `${brand.name} ${audience[businessModelOf(brand.id, edb)].toLowerCase()} tracker`,
    brandId: brand.id,
    marketId: (pack === 'cpg' ? CPG_STUDY_MARKETS[brand.id] : undefined) ?? db.regions[index % db.regions.length].id,
    measures: [...BRAND_MEASURES],
    targetSegmentId: segmentFor(brand.id),
    cadence: CADENCES[index % CADENCES.length],
    provider: PROVIDERS[index % PROVIDERS.length],
    sampleSize: SAMPLE_SIZES[index % SAMPLE_SIZES.length],
    ownerStakeholderId: owner.id,
  }));
  return studies;
}

const cache = new Map<DemoPackId, BrandHealthSeed>();

export function getBrandHealthSeed(pack: DemoPackId = activeDemoPackId()): BrandHealthSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const studies = buildStudies(db, getEnterpriseDB(pack), getBrandMarketSeed(pack), pack);
  const cmo = db.stakeholders.find((s) => s.role === ENTERPRISE_OWNER_ROLE) ?? db.stakeholders[0];
  const built: BrandHealthSeed = {
    studies,
    weights: [{ id: WEIGHTS_ID, ...SEED_WEIGHTS }],
    weightChanges: [{
      id: 'WCH-001',
      ...weightChangeFor(EARLIER_WEIGHTS, SEED_WEIGHTS, {
        studies,
        reason: 'Preference now leads the brand plan.',
        actorId: cmo.id,
        changedOn: `${demoDate(-85)}T09:00:00Z`,
        today: demoDate(-85),
      }),
    }],
  };
  cache.set(pack, built);
  return built;
}
