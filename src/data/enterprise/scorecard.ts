/**
 * M8.3 Performance Scorecard: the governed KPI dictionary, leaf facts, the cell
 * arithmetic, tiles and their publish gate, brand comparison and the refresh
 * log, plus the confidence labels of FR-8.1.06.
 *
 * Nothing on the scorecard is stored as a total. A leaf fact is one brand,
 * channel, stage, KPI and period (and, where it has one, campaign and region).
 * A cell is `aggregateFacts` over `leavesForCell`, and the drill-down calls the
 * same two functions, so the two can never disagree (FR-8.3.03).
 *
 * Periods are rolling 13-week windows ending on the demo's today, so every
 * window is the same length: additive KPIs compare fairly and the latest window
 * is still the one a missed refresh leaves out of date.
 *
 * Seeded states, so each acceptance check shows on first load:
 *   one brand has no target on brand consideration        (neutral cell)
 *   the last brand's engaged reach is one version behind  (SC-13 flag)
 *   the weekly CRM refresh due on Aug 10 was missed       (stale tiles)
 *   one manual figure on the first brand's pipeline       (Judgement label)
 *   draft tiles with no dictionary KPI, no unit, no label (blocked publish)
 */

import { AGENCY_MASKED_FIELD, MASKED_FIELD } from '@/lib/restricted';
import { usdPerUnit } from '@/lib/money';
import { HELD_CURRENCY, convertsForDisplay, fmtMoneyIn } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import { daysAfter, demoAt, demoDate, demoQuarterStart, demoWeek, demoYearDate } from '@/lib/demoClock';
import type { AppRole, Notification, SeedDB, Stakeholder } from '@/data/types';
import { agencyScopeForRole, isAgencyRestricted } from '@/lib/agencyScope';
import { canSeeBudgetLine } from '@/lib/budgetAccess';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { canSeeNav } from '@/lib/rbac';
import {
  businessModelOf,
  channelsForBrand,
  getEnterpriseDB,
  kpiUnitLabel,
  kpisForBrand,
} from './index';
import { confidenceFor, getLoopSeed, type ConfidenceLabel, type LoopTest } from './loop';
import { stableFraction } from './strategy';
import { scopeLabelOf } from './scopeLabel';
import { OWN_DECISION_REFUSAL, isOwnDecision, verdictNoteProblem, type ReviewVerdict } from './orgApproval';
import type {
  BusinessModel,
  EnterpriseDB,
  KpiDefinition,
  KpiFormat,
  KpiRefresh,
  MeasureUnit,
  ModelApplicability,
} from './types';

/* ------------------------------------------------------------------ */
/* Constants and role mapping                                          */
/* ------------------------------------------------------------------ */

export const SCORECARD_COLLECTIONS = {
  dictionary: 'scorecard.dictionary',
  tiles: 'scorecard.tiles',
  refreshLog: 'scorecard.refreshLog',
  judgements: 'scorecard.judgements',
} as const;

/** The analytics director approves definitions. No such role exists, so the CMO holds it. */
export const ANALYTICS_DIRECTOR_ROLES: readonly AppRole[] = ['CMO'];
/**
 * The data engineer maintains pipelines. The platform admin is the nearest role, and a
 * pipeline retry is platform configuration, so it keeps this and nothing else here (XC-020).
 */
export const DATA_ENGINEER_ROLES: readonly AppRole[] = ['Platform Admin'];
/** Who may draft and publish tiles and enter a judgement figure. SCORE-008, XC-020: not the Platform Admin. */
export const TILE_AUTHOR_ROLES: readonly AppRole[] = ['CMO', 'Campaign Manager', 'Brand Manager'];
/** CMO and executives see the enterprise view. Everyone else sees their assigned brands. */
export const ENTERPRISE_VIEW_ROLES: readonly AppRole[] = ['CMO', 'Executive', 'Platform Admin'];

export const canEditDictionary = (role: AppRole): boolean => ANALYTICS_DIRECTOR_ROLES.includes(role);
export const canRetryRefresh = (role: AppRole): boolean => DATA_ENGINEER_ROLES.includes(role);
export const canAuthorTiles = (role: AppRole): boolean => TILE_AUTHOR_ROLES.includes(role);
/** SCORE-003: the one budget rule (`canSeeBudgetLine`); an agency sees neither budget nor results. */
export const canSeeBudget = (role: AppRole): boolean => canSeeBudgetLine(role);

/** Below 100 percent of target and at or above this share reads At risk. */
export const AT_RISK_ATTAINMENT = 0.9;

/** Facts are held in USD (XC-006: one rate, in src/lib/money.ts). A figure stated in it reads in the reporting currency. */
export const ENTERPRISE_CURRENCY = HELD_CURRENCY;

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 91;
const CADENCE_DAYS: Record<KpiRefresh, number> = { daily: 1, weekly: 7, quarterly: 92 };
/** A run can land a day late before the feed counts as overdue with no log entry. */
const GRACE_DAYS = 1;

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type FunnelStage = 'awareness' | 'consideration' | 'conversion' | 'retention';
export type ScorecardDimension = 'stage' | 'channel' | 'brand';
export type CellStatus = 'On track' | 'At risk' | 'Off track' | 'No target' | 'No data yet';
export type CellState = 'value' | 'not-applicable' | 'not-measured' | 'no-data';

export const FUNNEL_STAGES: readonly { id: FunnelStage; label: string }[] = [
  { id: 'awareness', label: 'Awareness' },
  { id: 'consideration', label: 'Consideration' },
  { id: 'conversion', label: 'Conversion' },
  { id: 'retention', label: 'Retention' },
];

export const DIMENSIONS: readonly { id: ScorecardDimension; label: string }[] = [
  { id: 'stage', label: 'Stages' },
  { id: 'channel', label: 'Channels' },
  { id: 'brand', label: 'Brands' },
];

export interface ScorecardPeriod {
  id: string;
  /** ISO dates */
  start: string;
  end: string;
  label: string;
}

const addDays = (iso: string, days: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Newest first. */
export const SCORECARD_PERIODS: readonly ScorecardPeriod[] = [0, 1, 2, 3].map((index) => {
  const end = addDays(TODAY, -WINDOW_DAYS * index);
  const start = addDays(end, 1 - WINDOW_DAYS);
  return { id: `R13-${end}`, start, end, label: `${fmtDate(start)} to ${fmtDate(end)}` };
});
export const CURRENT_PERIOD_ID = SCORECARD_PERIODS[0].id;

export function previousPeriodId(periodId: string): string | null {
  const index = SCORECARD_PERIODS.findIndex((p) => p.id === periodId);
  return index >= 0 && index + 1 < SCORECARD_PERIODS.length ? SCORECARD_PERIODS[index + 1].id : null;
}

/** FR-8.3.01. One row per version, so an edit keeps what came before. */
export interface GovernedKpi extends KpiDefinition {
  /** Row id: the KPI id plus its version. */
  id: string;
  /** Stable across versions. */
  kpiId: string;
  ownerStakeholderId: string;
  /** Report R40: a new KPI is a draft until the Chief Executive approves it; only Current reaches a tile. */
  status: KpiStatus;
  /** ISO date */
  effectiveFrom: string;
  changeNote: string;
  changedBy: string;
  /** Report R40. Who added or submitted it (a person's id), so they never approve it themselves. */
  createdByStakeholderId?: string;
  submittedByStakeholderId?: string;
  /** Report R40, R39. The approver's decision and reason, on a send-back or a rejection. */
  decidedByStakeholderId?: string;
  decisionNote?: string;
}

export type KpiStatus = 'Draft' | 'Awaiting approval' | 'Current' | 'Superseded';

/** Report R40. Who approves a new KPI into the dictionary. */
export const KPI_APPROVER_ROLE: AppRole = 'Executive';

export interface ScorecardFact {
  id: string;
  kpiId: string;
  /** The dictionary version this figure was computed under (SC-13). */
  kpiVersion: number;
  brandId: string;
  businessUnitId: string;
  regionId: string;
  channelId: string;
  stage: FunnelStage;
  periodId: string;
  /** Empty for always-on activity no campaign owns. */
  campaignId?: string;
  productId?: string;
  personaId?: string;
  /** The value of an additive KPI, or the numerator of a rate. */
  numerator: number;
  /** Null for additive KPIs. */
  denominator: number | null;
  /** Target in the numerator's terms, so a roll-up sums it. Null means no target. */
  targetNumerator: number | null;
  origin: 'system' | 'judgement';
}

/** FR-8.1.06. A manual figure is a leaf too, so it adds up and drills down like any other. */
export interface JudgementFigure extends ScorecardFact {
  origin: 'judgement';
  rationale: string;
  enteredBy: string;
  /** ISO date */
  enteredOn: string;
}

export interface RefreshFeed {
  id: string;
  source: string;
  cadence: KpiRefresh;
  kind: 'Operational' | 'Pipeline' | 'Finance' | 'Brand health';
}

export interface RefreshRun {
  id: string;
  feedId: string;
  source: string;
  cadence: KpiRefresh;
  /** ISO timestamps */
  scheduledFor: string;
  ranAt: string | null;
  status: 'Succeeded' | 'Missed';
  recordsLoaded: number;
  note: string;
}

/** SCORE-008: a tile whose figure is a judgement waits on the CMO before it reaches the board. */
export type TileStatus = 'Draft' | 'Awaiting approval' | 'Published';

/** A dashboard tile. Publishing is an action with a check, not a field (SC-07). */
export interface ScorecardTile {
  id: string;
  title: string;
  /** Meant to be a dictionary KPI id; the publish check refuses one that is not. */
  kpiId: string;
  /** Shown when the id is not in the dictionary. */
  kpiName?: string;
  /** Empty for an enterprise tile. */
  brandId?: string;
  /** Empty means no unit label, which blocks publishing. */
  unit: MeasureUnit | '';
  figureKind: 'computed' | 'manual';
  manualValue: number | null;
  manualLabel: ConfidenceLabel | null;
  manualRationale: string;
  status: TileStatus;
  publishedAt?: string;
  publishedBy?: string;
  publishedLabel?: ConfidenceLabel;
  publishedKpiVersion?: number;
  /** SCORE-008: who asked to publish a judgement tile, and when. */
  requestedBy?: string;
  requestedById?: string;
  requestedAt?: string;
  /** SCORE-008: the CMO who approved it. */
  approvedBy?: string;
  /** SCORE-008: the CMO's reason when a request was declined; the tile is a draft again. */
  declinedNote?: string;
}

export interface ScorecardSeed {
  dictionary: GovernedKpi[];
  facts: ScorecardFact[];
  judgements: JudgementFigure[];
  tiles: ScorecardTile[];
  refreshLog: RefreshRun[];
}

export interface ScorecardScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** M8.3 scenario coverage: scorecards per product, and KPIs cut by persona. */
export interface ScorecardFilters {
  productId?: string;
  personaId?: string;
}

/* ------------------------------------------------------------------ */
/* How each KPI adds up                                                */
/* ------------------------------------------------------------------ */

export interface KpiMeasure {
  /** `sum` adds its leaves. `ratio` is sum of numerators over sum of denominators. */
  kind: 'sum' | 'ratio';
  scale: 1 | 100;
  /** Stages the KPI is measured at. Any other stage shows not measured. */
  stages: FunnelStage[];
  numeratorLabel: string;
  denominatorLabel: string | null;
  /** Seed only: the typical denominator on one leaf. */
  baseVolume: number;
}

const KPI_MEASURES: Record<string, KpiMeasure> = {
  'KPD-001': { kind: 'sum', scale: 1, stages: ['consideration', 'conversion'], numeratorLabel: 'Pipeline value', denominatorLabel: null, baseVolume: 0 },
  'KPD-002': { kind: 'ratio', scale: 1, stages: ['conversion', 'retention'], numeratorLabel: 'Won value', denominatorLabel: 'Won deals', baseVolume: 12 },
  'KPD-003': { kind: 'ratio', scale: 100, stages: ['conversion', 'retention'], numeratorLabel: 'Won deals', denominatorLabel: 'Closed deals', baseVolume: 40 },
  'KPD-004': { kind: 'ratio', scale: 1, stages: ['consideration', 'conversion'], numeratorLabel: 'Total days to close', denominatorLabel: 'Closed deals', baseVolume: 30 },
  'KPD-005': { kind: 'ratio', scale: 100, stages: ['consideration', 'conversion'], numeratorLabel: 'First purchases', denominatorLabel: 'Reached individuals', baseVolume: 18_000 },
  'KPD-006': { kind: 'ratio', scale: 100, stages: ['conversion', 'retention'], numeratorLabel: 'Repeat buyers', denominatorLabel: 'Buyers', baseVolume: 2_400 },
  'KPD-007': { kind: 'ratio', scale: 100, stages: ['retention'], numeratorLabel: 'Cancellations', denominatorLabel: 'Opening subscribers', baseVolume: 9_000 },
  'KPD-008': { kind: 'ratio', scale: 1, stages: ['conversion', 'retention'], numeratorLabel: 'Order value', denominatorLabel: 'Orders', baseVolume: 3_000 },
  'KPD-009': { kind: 'ratio', scale: 100, stages: ['awareness', 'consideration'], numeratorLabel: 'Top-two-box answers', denominatorLabel: 'Respondents', baseVolume: 150 },
  'KPD-010': { kind: 'sum', scale: 1, stages: ['awareness', 'consideration', 'retention'], numeratorLabel: 'Engaged customers', denominatorLabel: null, baseVolume: 0 },
  /* STRAT-005: the CPG P&L ratios (src/data/enterprise/catalogues.ts, CPG_KPI_DEFINITIONS). */
  'KPD-011': { kind: 'ratio', scale: 100, stages: ['conversion'], numeratorLabel: 'Gross profit', denominatorLabel: 'Net sales', baseVolume: 50_000 },
  'KPD-012': { kind: 'ratio', scale: 100, stages: ['conversion'], numeratorLabel: 'Trade spend', denominatorLabel: 'Gross sales', baseVolume: 50_000 },
  /* SCORE-001 and STRAT-004: net sales, value share and the brand health index. */
  'KPD-013': { kind: 'sum', scale: 1, stages: ['conversion'], numeratorLabel: 'Net sales', denominatorLabel: null, baseVolume: 0 },
  'KPD-014': { kind: 'ratio', scale: 100, stages: ['conversion'], numeratorLabel: 'Brand sales value', denominatorLabel: 'Category sales value', baseVolume: 50_000 },
  'KPD-015': { kind: 'ratio', scale: 1, stages: ['awareness', 'consideration'], numeratorLabel: 'Index points', denominatorLabel: 'Respondents', baseVolume: 150 },
};

const DEFAULT_MEASURE: KpiMeasure = {
  kind: 'sum',
  scale: 1,
  stages: FUNNEL_STAGES.map((s) => s.id),
  numeratorLabel: 'Value',
  denominatorLabel: null,
  baseVolume: 0,
};

export const measureOf = (kpiId: string): KpiMeasure => KPI_MEASURES[kpiId] ?? DEFAULT_MEASURE;

export interface Aggregate {
  value: number | null;
  numerator: number;
  denominator: number | null;
  leafCount: number;
}

const total = (values: number[]): number => values.reduce((a, b) => a + b, 0);
const unique = <T>(values: T[]): T[] => [...new Set(values)];

/**
 * The one roll-up. A cell and its drill-down both call this, so a rate is
 * always the ratio of the sums and never a mean of leaf rates.
 */
export function aggregateFacts(
  measure: Pick<KpiMeasure, 'kind' | 'scale'>,
  leaves: readonly Pick<ScorecardFact, 'numerator' | 'denominator'>[],
): Aggregate {
  const numerator = total(leaves.map((l) => l.numerator));
  if (measure.kind === 'sum') {
    return { value: leaves.length > 0 ? numerator : null, numerator, denominator: null, leafCount: leaves.length };
  }
  const denominator = total(leaves.map((l) => l.denominator ?? 0));
  return {
    value: denominator > 0 ? (numerator / denominator) * measure.scale : null,
    numerator,
    denominator,
    leafCount: leaves.length,
  };
}

/**
 * Judgement leaves carry no target of their own. A target only exists when every
 * measured leaf has one: part of a target is not a target for the whole cell.
 */
export function targetFor(
  measure: Pick<KpiMeasure, 'kind' | 'scale'>,
  leaves: readonly Pick<ScorecardFact, 'denominator' | 'targetNumerator' | 'origin'>[],
): number | null {
  const measured = leaves.filter((l) => l.origin === 'system');
  if (measured.length === 0 || measured.some((l) => l.targetNumerator === null)) return null;
  const sum = total(measured.map((l) => l.targetNumerator ?? 0));
  if (measure.kind === 'sum') return sum;
  const denominator = total(measured.map((l) => l.denominator ?? 0));
  return denominator > 0 ? (sum / denominator) * measure.scale : null;
}

/** FR-8.3.02. No target is neutral, never green. */
export function statusFor(
  kpi: Pick<KpiDefinition, 'direction'>,
  value: number | null,
  target: number | null,
): CellStatus {
  if (value === null) return 'No data yet';
  if (target === null || target <= 0) return 'No target';
  const attainment = kpi.direction === 'up' ? value / target : value > 0 ? target / value : Number.POSITIVE_INFINITY;
  if (attainment >= 1) return 'On track';
  return attainment >= AT_RISK_ATTAINMENT ? 'At risk' : 'Off track';
}

export interface CellTrend {
  deltaPct: number;
  movement: 'up' | 'down' | 'flat';
  /** Null when flat. */
  improving: boolean | null;
  /** SCORE-006: a change stated in the measure's own points ("-0.3 pts vs Q2 2026"), shown in place of the percent. */
  text?: string;
}

export function trendFor(
  kpi: Pick<KpiDefinition, 'direction'>,
  current: number | null,
  previous: number | null,
): CellTrend | null {
  if (current === null || previous === null || previous === 0) return null;
  const deltaPct = ((current - previous) / previous) * 100;
  if (Math.abs(deltaPct) < 0.05) return { deltaPct: 0, movement: 'flat', improving: null };
  const movement = deltaPct > 0 ? 'up' : 'down';
  return { deltaPct, movement, improving: (movement === 'up') === (kpi.direction === 'up') };
}

/* ------------------------------------------------------------------ */
/* Dictionary                                                          */
/* ------------------------------------------------------------------ */

export const currentKpis = (rows: readonly GovernedKpi[]): GovernedKpi[] => rows.filter((r) => r.status === 'Current');

export const currentKpi = (rows: readonly GovernedKpi[], kpiId: string): GovernedKpi | undefined =>
  rows.find((r) => r.kpiId === kpiId && r.status === 'Current');

/** Newest first. */
export const versionsOf = (rows: readonly GovernedKpi[], kpiId: string): GovernedKpi[] =>
  rows.filter((r) => r.kpiId === kpiId).sort((a, b) => b.version - a.version);

const appliesToModel = (applies: ModelApplicability, model: BusinessModel): boolean =>
  applies === 'both' || model === 'mixed' || applies === model;

/** The dictionary keeps a definition per model, so a brand scope hides the other model's. */
export function dictionaryInScope(
  rows: readonly GovernedKpi[],
  brandId: string | undefined,
  edb: EnterpriseDB,
): GovernedKpi[] {
  if (!brandId) return [...rows];
  const model = businessModelOf(brandId, edb);
  /* SCORE-007: a KPI held to some brands is not offered for the others. */
  return rows.filter((r) => appliesToModel(r.applies, model) && (!r.brandIds?.length || r.brandIds.includes(brandId)));
}

export interface KpiDraft {
  name: string;
  definition: string;
  formula: string;
  ownerStakeholderId: string;
  source: string;
  changeNote: string;
  applies: ModelApplicability;
  units: MeasureUnit[];
  format: KpiFormat;
  direction: 'up' | 'down';
}

export type KpiDraftErrors = Partial<Record<keyof KpiDraft | 'form', string>>;

export const kpiDraftFrom = (row: GovernedKpi): KpiDraft => ({
  name: row.name,
  definition: row.definition,
  formula: row.formula,
  ownerStakeholderId: row.ownerStakeholderId,
  source: row.source,
  changeNote: '',
  applies: row.applies,
  units: row.units,
  format: row.format,
  direction: row.direction,
});

export const emptyKpiDraft = (): KpiDraft => ({
  name: '',
  definition: '',
  formula: '',
  ownerStakeholderId: '',
  source: '',
  changeNote: '',
  applies: 'both',
  units: [],
  format: 'count',
  direction: 'up',
});

export function validateKpiDraft(
  draft: KpiDraft,
  rows: readonly GovernedKpi[],
  editing?: GovernedKpi,
): KpiDraftErrors {
  const errors: KpiDraftErrors = {};
  const name = draft.name.trim();
  if (!name) errors.name = 'Name the KPI.';
  if (!draft.definition.trim()) errors.definition = 'Say what the KPI measures.';
  if (!draft.formula.trim()) errors.formula = 'Give the formula.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  if (!draft.source) errors.source = 'Choose the source feed, which sets the refresh schedule.';
  if (draft.units.length === 0) errors.units = 'Choose at least one unit (SC-07).';
  if ([...currentKpis(rows), ...pendingKpis(rows)].some((r) => r.kpiId !== editing?.kpiId && r.name.toLowerCase() === name.toLowerCase())) {
    errors.name = 'A KPI with this name is already in the dictionary.';
  }
  if (editing) {
    if (!draft.changeNote.trim()) errors.changeNote = 'Say why the definition changed.';
    const unchanged =
      name === editing.name &&
      draft.definition.trim() === editing.definition &&
      draft.formula.trim() === editing.formula &&
      draft.ownerStakeholderId === editing.ownerStakeholderId &&
      draft.source === editing.source;
    if (unchanged) errors.form = 'Nothing has changed, so there is no new version to save.';
  }
  return errors;
}

function kpiFields(draft: KpiDraft, rows: readonly GovernedKpi[], db: SeedDB) {
  const owner = db.stakeholders.find((s) => s.id === draft.ownerStakeholderId);
  return {
    name: draft.name.trim(),
    definition: draft.definition.trim(),
    formula: draft.formula.trim(),
    ownerStakeholderId: draft.ownerStakeholderId,
    ownerRole: owner?.role ?? '',
    source: draft.source,
    refresh: refreshFeeds(rows).find((f) => f.source === draft.source)?.cadence ?? 'weekly',
  };
}

/** FR-8.3.01. An edit adds a version and supersedes the old row; it never overwrites it. */
export function reviseKpi(
  current: GovernedKpi,
  draft: KpiDraft,
  rows: readonly GovernedKpi[],
  db: SeedDB,
  actor: string,
  on: string = TODAY,
): { next: GovernedKpi; supersede: Pick<GovernedKpi, 'status'> } {
  const version = Math.max(...versionsOf(rows, current.kpiId).map((r) => r.version)) + 1;
  return {
    next: {
      ...current,
      ...kpiFields(draft, rows, db),
      id: `${current.kpiId}@v${version}`,
      version,
      status: 'Current',
      effectiveFrom: on,
      changeNote: draft.changeNote.trim(),
      changedBy: actor,
    },
    supersede: { status: 'Superseded' },
  };
}

export function createKpi(
  draft: KpiDraft,
  rows: readonly GovernedKpi[],
  db: SeedDB,
  actor: string,
  on: string = TODAY,
  actorId?: string,
): GovernedKpi {
  const numbers = rows.map((r) => Number(r.kpiId.replace('KPD-', ''))).filter(Number.isFinite);
  const kpiId = `KPD-${String(Math.max(0, ...numbers) + 1).padStart(3, '0')}`;
  return {
    ...kpiFields(draft, rows, db),
    id: `${kpiId}@v1`,
    kpiId,
    version: 1,
    applies: draft.applies,
    units: draft.units,
    format: draft.format,
    direction: draft.direction,
    sampleTarget: 0,
    /* Report R40: added as a draft; it is Current only once the Chief Executive approves it. */
    status: 'Draft',
    effectiveFrom: on,
    changeNote: draft.changeNote.trim() || 'Added to the dictionary.',
    changedBy: actor,
    ...(actorId ? { createdByStakeholderId: actorId } : {}),
  };
}

/** Report R40. Drafts and KPIs waiting on approval: listed in the dictionary, offered to no tile. */
export const pendingKpis = (rows: readonly GovernedKpi[]): GovernedKpi[] =>
  rows.filter((r) => r.status === 'Draft' || r.status === 'Awaiting approval');

export type KpiDecision = { ok: true; patch: Partial<GovernedKpi> } | { ok: false; error: string };

/** Report R40. The person who added a draft KPI sends it for approval. */
export function submitKpi(row: Pick<GovernedKpi, 'status' | 'createdByStakeholderId'>, actorId: string): KpiDecision {
  if (row.status !== 'Draft') return { ok: false, error: 'Only a draft KPI can be submitted.' };
  return { ok: true, patch: { status: 'Awaiting approval', submittedByStakeholderId: actorId, decisionNote: undefined } };
}

/** Report R40. Why this person cannot decide this KPI, or null: the Chief Executive, never its author. */
export function kpiApprovalBlock(
  row: Pick<GovernedKpi, 'status' | 'createdByStakeholderId' | 'submittedByStakeholderId'>,
  actor: { id: string; role: AppRole },
): string | null {
  if (row.status !== 'Awaiting approval') return 'This KPI is not waiting on approval.';
  if (isOwnDecision(actor.id, row.createdByStakeholderId, row.submittedByStakeholderId)) return OWN_DECISION_REFUSAL;
  return actor.role === KPI_APPROVER_ROLE ? null : 'The Chief Executive approves a new KPI.';
}

/** Report R40, R39. Approve (it becomes Current), send back (a draft again) or reject (retired), with a reason for the last two. */
export function decideKpi(
  row: Pick<GovernedKpi, 'status' | 'createdByStakeholderId' | 'submittedByStakeholderId'>,
  verdict: ReviewVerdict,
  actor: { id: string; role: AppRole },
  note: string,
  on: string = TODAY,
): KpiDecision {
  const blocked = kpiApprovalBlock(row, actor);
  if (blocked) return { ok: false, error: blocked };
  const problem = verdictNoteProblem(verdict, note);
  if (problem) return { ok: false, error: problem };
  const decided = { decidedByStakeholderId: actor.id, ...(note.trim() ? { decisionNote: note.trim() } : {}) };
  if (verdict === 'Approved') return { ok: true, patch: { status: 'Current', effectiveFrom: on, ...decided } };
  return { ok: true, patch: { status: verdict === 'Rejected' ? 'Superseded' : 'Draft', ...decided } };
}

/* ------------------------------------------------------------------ */
/* Refresh                                                             */
/* ------------------------------------------------------------------ */

const FEED_KIND: Record<KpiRefresh, RefreshFeed['kind']> = {
  daily: 'Operational',
  weekly: 'Pipeline',
  quarterly: 'Brand health',
};

const feedIdOf = (source: string): string => source.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');

/** FR-8.3.05. Feeds come from the dictionary: daily, weekly and quarterly by KPI class. */
export function refreshFeeds(rows: readonly GovernedKpi[]): RefreshFeed[] {
  const bySource = new Map<string, KpiRefresh>();
  for (const row of currentKpis(rows)) if (!bySource.has(row.source)) bySource.set(row.source, row.refresh);
  return [...bySource.entries()].map(([source, cadence]) => ({
    id: feedIdOf(source),
    source,
    cadence,
    /* SCORE-001: Meridian's weekly feed is its P&L, not a sales pipeline. */
    kind: /^Finance\b/.test(source) ? 'Finance' : FEED_KIND[cadence],
  }));
}

export interface RefreshState {
  lastRefreshAt: string | null;
  nextDueAt: string | null;
  stale: boolean;
  /** The scheduled run that did not happen, when there is one. */
  missedRun?: RefreshRun;
}

/**
 * A feed is stale when a scheduled run was missed and nothing has succeeded
 * since, or when its last success is older than its cadence allows, which still
 * catches a run that was never logged at all.
 */
export function refreshStateFor(
  kpi: Pick<KpiDefinition, 'source' | 'refresh'>,
  log: readonly RefreshRun[],
  nowMs: number = DEMO_NOW_MS,
): RefreshState {
  const runs = log.filter((r) => r.source === kpi.source);
  const successes = runs
    .filter((r) => r.status === 'Succeeded' && r.ranAt)
    .sort((a, b) => Date.parse(b.ranAt ?? '') - Date.parse(a.ranAt ?? ''));
  const lastRefreshAt = successes[0]?.ranAt ?? null;
  const lastMs = lastRefreshAt ? Date.parse(lastRefreshAt) : null;
  const missedRun = runs
    .filter((r) => r.status === 'Missed' && (lastMs === null || Date.parse(r.scheduledFor) > lastMs))
    .sort((a, b) => Date.parse(b.scheduledFor) - Date.parse(a.scheduledFor))[0];
  const cadenceMs = CADENCE_DAYS[kpi.refresh] * DAY_MS;
  const overdue = lastMs !== null && nowMs - lastMs > cadenceMs + GRACE_DAYS * DAY_MS;
  return {
    lastRefreshAt,
    nextDueAt: lastMs === null ? null : new Date(lastMs + cadenceMs).toISOString(),
    stale: Boolean(missedRun) || overdue,
    missedRun,
  };
}

/** FR-8.3.05. The time shown on the page. */
export function lastRefreshOverall(log: readonly RefreshRun[]): string | null {
  const times = log.filter((r) => r.status === 'Succeeded' && r.ranAt).map((r) => r.ranAt ?? '');
  return times.length > 0 ? times.reduce((a, b) => (Date.parse(a) > Date.parse(b) ? a : b)) : null;
}

export interface StaleFeed {
  feed: RefreshFeed;
  state: RefreshState;
  kpis: GovernedKpi[];
}

/** The feeds behind these KPIs that are out of date. */
export function staleFeedsFor(
  kpis: readonly GovernedKpi[],
  rows: readonly GovernedKpi[],
  log: readonly RefreshRun[],
  nowMs: number = DEMO_NOW_MS,
): StaleFeed[] {
  return refreshFeeds(rows).flatMap((feed) => {
    const affected = kpis.filter((k) => k.source === feed.source);
    const state = refreshStateFor({ source: feed.source, refresh: feed.cadence }, log, nowMs);
    return affected.length > 0 && state.stale ? [{ feed, state, kpis: affected }] : [];
  });
}

/** No connector exists, so a retry writes a local run and says so. */
export function retryRun(feed: RefreshFeed, actor: string, at: string = DEMO_NOW_ISO): Omit<RefreshRun, 'id'> {
  return {
    feedId: feed.id,
    source: feed.source,
    cadence: feed.cadence,
    scheduledFor: at,
    ranAt: at,
    status: 'Succeeded',
    recordsLoaded: 0,
    note: `Manual retry by ${actor} (simulated, no connector was called).`,
  };
}

/* ------------------------------------------------------------------ */
/* Role views and scope                                                */
/* ------------------------------------------------------------------ */

export interface ScorecardAccess {
  kind: 'enterprise' | 'brands' | 'agency';
  /** Null means every brand. */
  brandIds: ReadonlySet<string> | null;
  /** Null means not limited by campaign. */
  campaignIds: ReadonlySet<string> | null;
  label: string;
}

/** FR-8.3.04. Fails closed: a role with no seeded person sees nothing. */
export function scorecardAccess(role: AppRole, db: SeedDB): ScorecardAccess {
  if (isAgencyRestricted(role)) {
    const agency = agencyScopeForRole(db, role);
    return {
      kind: 'agency',
      brandIds: null,
      campaignIds: agency?.campaignIds ?? new Set<string>(),
      label: `${agency?.agencyName ?? 'Agency'}: assigned campaigns only`,
    };
  }
  if (ENTERPRISE_VIEW_ROLES.includes(role)) {
    return { kind: 'enterprise', brandIds: null, campaignIds: null, label: 'Enterprise view' };
  }
  const brandIds = new Set(db.stakeholders.find((s) => s.role === role)?.brandIds ?? []);
  const names = db.brands.filter((b) => brandIds.has(b.id)).map((b) => b.name);
  return {
    kind: 'brands',
    brandIds,
    campaignIds: null,
    label: names.length > 0 ? `Assigned brands: ${names.join(', ')}` : 'No brands assigned',
  };
}

export function factInAccess(fact: Pick<ScorecardFact, 'brandId' | 'campaignId'>, access: ScorecardAccess): boolean {
  if (access.campaignIds) return fact.campaignId !== undefined && access.campaignIds.has(fact.campaignId);
  return access.brandIds ? access.brandIds.has(fact.brandId) : true;
}

export function factsInView(
  facts: readonly ScorecardFact[],
  access: ScorecardAccess,
  scope: ScorecardScope,
  filters: ScorecardFilters = {},
): ScorecardFact[] {
  return facts.filter(
    (f) =>
      factInAccess(f, access) &&
      (!scope.brandId || f.brandId === scope.brandId) &&
      (!scope.businessUnitId || f.businessUnitId === scope.businessUnitId) &&
      (!scope.regionId || f.regionId === scope.regionId) &&
      (!filters.productId || f.productId === filters.productId) &&
      (!filters.personaId || f.personaId === filters.personaId),
  );
}

/** XC-003: the shared scope line. */
export function scorecardScopeLabel(scope: ScorecardScope, db: SeedDB): string {
  return scopeLabelOf(scope, db);
}

/* ------------------------------------------------------------------ */
/* Cells                                                               */
/* ------------------------------------------------------------------ */

/** What the arithmetic reads: everything here is already cut to the viewer's scope. */
export interface ScorecardContext {
  facts: readonly ScorecardFact[];
  dictionary: readonly GovernedKpi[];
  tests: readonly LoopTest[];
  refreshLog: readonly RefreshRun[];
  edb: EnterpriseDB;
  access: ScorecardAccess;
}

export interface CellRef {
  kpiId: string;
  /** `all` is the whole of the viewer's scope, for an enterprise tile. */
  dimension: ScorecardDimension | 'all';
  rowKey: string;
  periodId: string;
}

export interface ScorecardCell {
  ref: CellRef;
  state: CellState;
  value: number | null;
  target: number | null;
  status: CellStatus;
  trend: CellTrend | null;
  confidence: ConfidenceLabel | null;
  /** KPI versions behind the figure. More than one is flagged (SC-13). */
  versions: number[];
  leafCount: number;
  brandIds: string[];
  stale: boolean;
  /** The reporting currency for a one-brand cell, else the enterprise's. */
  currency: string;
}

/** SC-10, read through `kpisForBrand` so a mis-tagged leaf can never reach a cell. */
export function brandsUsingKpi(kpiId: string, edb: EnterpriseDB): Set<string> {
  return new Set(
    edb.brandProfiles
      .map((b) => b.brandId)
      .filter((brandId) => kpisForBrand(brandId, edb).some((k) => k.id === kpiId)),
  );
}

function rowKeyOf(fact: ScorecardFact, dimension: CellRef['dimension']): string {
  if (dimension === 'stage') return fact.stage;
  if (dimension === 'channel') return fact.channelId;
  return dimension === 'brand' ? fact.brandId : 'all';
}

/** The leaves behind one cell. The cell and the drill-down both start here. */
export function leavesForCell(ctx: ScorecardContext, ref: CellRef): ScorecardFact[] {
  const allowed = brandsUsingKpi(ref.kpiId, ctx.edb);
  return ctx.facts.filter(
    (f) =>
      f.kpiId === ref.kpiId &&
      f.periodId === ref.periodId &&
      allowed.has(f.brandId) &&
      rowKeyOf(f, ref.dimension) === ref.rowKey,
  );
}

/**
 * FR-8.1.06. A roll-up is only as strong as its weakest part: any manual leaf
 * makes it Judgement, and it is Tested only when a test stands behind every
 * brand in it. Null when there is no number to label.
 */
export function cellConfidence(
  kpiId: string,
  leaves: readonly Pick<ScorecardFact, 'brandId' | 'origin'>[],
  tests: readonly LoopTest[],
): ConfidenceLabel | null {
  if (leaves.length === 0) return null;
  if (leaves.some((l) => l.origin === 'judgement')) return 'Judgement';
  const labels = unique(leaves.map((l) => l.brandId)).map((b) => confidenceFor(kpiId, b, [...tests]));
  return labels.every((label) => label === 'Tested') ? 'Tested' : 'Modelled';
}

export function currencyOf(brandIds: readonly string[], edb: EnterpriseDB): string {
  if (brandIds.length !== 1) return ENTERPRISE_CURRENCY;
  return edb.brandProfiles.find((b) => b.brandId === brandIds[0])?.reportingCurrency ?? ENTERPRISE_CURRENCY;
}

export function cellFor(ctx: ScorecardContext, ref: CellRef): ScorecardCell {
  const kpi = currentKpi(ctx.dictionary, ref.kpiId);
  const measure = measureOf(ref.kpiId);
  const empty: ScorecardCell = {
    ref,
    state: 'no-data',
    value: null,
    target: null,
    status: 'No data yet',
    trend: null,
    confidence: null,
    versions: [],
    leafCount: 0,
    brandIds: [],
    stale: false,
    currency: ENTERPRISE_CURRENCY,
  };
  if (!kpi || (ref.dimension === 'brand' && !brandsUsingKpi(ref.kpiId, ctx.edb).has(ref.rowKey))) {
    return { ...empty, state: 'not-applicable' };
  }
  if (ref.dimension === 'stage' && !measure.stages.includes(ref.rowKey as FunnelStage)) {
    return { ...empty, state: 'not-measured' };
  }
  const leaves = leavesForCell(ctx, ref);
  if (leaves.length === 0) return empty;
  const { value } = aggregateFacts(measure, leaves);
  const target = targetFor(measure, leaves);
  const previousId = previousPeriodId(ref.periodId);
  const previous = previousId
    ? aggregateFacts(measure, leavesForCell(ctx, { ...ref, periodId: previousId })).value
    : null;
  const brandIds = unique(leaves.map((l) => l.brandId));
  return {
    ...empty,
    state: 'value',
    value,
    target,
    status: statusFor(kpi, value, target),
    trend: trendFor(kpi, value, previous),
    confidence: cellConfidence(ref.kpiId, leaves, ctx.tests),
    versions: unique(leaves.map((l) => l.kpiVersion)).sort((a, b) => a - b),
    leafCount: leaves.length,
    brandIds,
    stale: refreshStateFor(kpi, ctx.refreshLog).stale,
    currency: currencyOf(brandIds, ctx.edb),
  };
}

export interface DrillDown {
  leaves: ScorecardFact[];
  total: Aggregate;
  tests: LoopTest[];
  /** What produced the figure, for a cell with no test behind it. */
  basis: string;
}

const BASIS: Record<ConfidenceLabel, string> = {
  Tested: 'A completed, significant test stands behind every brand in this figure.',
  Modelled: 'Modelled from the leaf records below. The attribution model is simulated in this demo.',
  Judgement: 'Includes a manual figure, shown below with its rationale.',
};

/** FR-8.3.03. Same leaves, same roll-up as the cell, plus any test on this KPI and brand. */
export function drillDownFor(ctx: ScorecardContext, ref: CellRef): DrillDown {
  const leaves = leavesForCell(ctx, ref);
  const brandIds = new Set(leaves.map((l) => l.brandId));
  const campaignIds = ctx.access.campaignIds;
  const label = cellConfidence(ref.kpiId, leaves, ctx.tests);
  return {
    leaves,
    total: aggregateFacts(measureOf(ref.kpiId), leaves),
    tests: ctx.tests.filter(
      (t) =>
        t.primaryKpiId === ref.kpiId &&
        brandIds.has(t.brandId) &&
        (!campaignIds || (t.campaignId !== undefined && campaignIds.has(t.campaignId))),
    ),
    basis: label ? BASIS[label] : '',
  };
}

/* ------------------------------------------------------------------ */
/* Scorecard layout                                                    */
/* ------------------------------------------------------------------ */

export interface ScorecardRow {
  key: string;
  label: string;
  cells: Record<string, ScorecardCell>;
}

export interface ScorecardMatrix {
  columns: GovernedKpi[];
  rows: ScorecardRow[];
}

/**
 * SCORE-004. Brand comparison sets two or more brands side by side, so it is offered only
 * when the view holds at least two brands; an agency never compares brands.
 */
export function canCompareBrands(ctx: Pick<ScorecardContext, 'facts' | 'access'>): boolean {
  return ctx.access.kind !== 'agency' && new Set(ctx.facts.map((f) => f.brandId)).size >= 2;
}

/** SC-10. Columns are the KPIs of the brands in view, so a B2C-only view has no win rate. */
export function columnsFor(ctx: ScorecardContext): GovernedKpi[] {
  const brandIds = unique(ctx.facts.map((f) => f.brandId));
  const ids = new Set(brandIds.flatMap((b) => kpisForBrand(b, ctx.edb).map((k) => k.id)));
  const measured = new Set(ctx.facts.map((f) => f.kpiId));
  return currentKpis(ctx.dictionary).filter((k) => ids.has(k.kpiId) && measured.has(k.kpiId));
}

export function rowsFor(
  dimension: ScorecardDimension,
  facts: readonly ScorecardFact[],
  db: SeedDB,
): { key: string; label: string }[] {
  if (dimension === 'stage') {
    const stages = new Set(facts.map((f) => f.stage));
    return FUNNEL_STAGES.filter((s) => stages.has(s.id)).map((s) => ({ key: s.id, label: s.label }));
  }
  if (dimension === 'channel') {
    const ids = new Set(facts.map((f) => f.channelId));
    return db.channels.filter((c) => ids.has(c.id)).map((c) => ({ key: c.id, label: c.name }));
  }
  const ids = new Set(facts.map((f) => f.brandId));
  return db.brands.filter((b) => ids.has(b.id)).map((b) => ({ key: b.id, label: b.name }));
}

export function buildMatrix(
  ctx: ScorecardContext,
  db: SeedDB,
  dimension: ScorecardDimension,
  periodId: string,
): ScorecardMatrix {
  const columns = columnsFor(ctx);
  const rows = rowsFor(dimension, ctx.facts, db).map(({ key, label }) => ({
    key,
    label,
    cells: Object.fromEntries(
      columns.map((k) => [k.kpiId, cellFor(ctx, { kpiId: k.kpiId, dimension, rowKey: key, periodId })]),
    ),
  }));
  return { columns, rows };
}

/** With no KPI chosen rows keep their natural order. No figure sorts last either way. */
export function sortMatrixRows(rows: readonly ScorecardRow[], kpiId: string | null, direction: 'asc' | 'desc'): ScorecardRow[] {
  if (!kpiId) return [...rows];
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [left, right] = [a.cells[kpiId]?.value ?? null, b.cells[kpiId]?.value ?? null];
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return sign * (left - right);
  });
}

/** SC-13. The versions a KPI column adds up. More than one is a flag on the column. */
export function columnVersions(matrix: ScorecardMatrix, kpiId: string): number[] {
  return unique(matrix.rows.flatMap((r) => r.cells[kpiId]?.versions ?? [])).sort((a, b) => a - b);
}

/**
 * Activity spend behind a row, from the same scope as the cells. Stages carry no budget.
 * SCORE-002: the Scorecard shows it for channel rows only, as "Activity spend"; a brand row
 * reads committed and allocated money from the budget book (src/data/enterprise/budgetBook.ts).
 */
export function budgetForRow(
  db: SeedDB,
  dimension: ScorecardDimension,
  rowKey: string,
  access: ScorecardAccess,
  scope: ScorecardScope,
): number | null {
  if (dimension === 'stage') return null;
  const campaigns = new Map(db.campaigns.map((c) => [c.id, c]));
  return total(
    db.campaignActivities
      .filter((activity) => {
        const campaign = campaigns.get(activity.campaignId);
        if (!campaign) return false;
        const visible = factInAccess({ brandId: campaign.brandId, campaignId: campaign.id }, access);
        const inScope =
          (!scope.brandId || campaign.brandId === scope.brandId) &&
          (!scope.businessUnitId || campaign.businessUnitId === scope.businessUnitId) &&
          (!scope.regionId || campaign.regionIds.includes(scope.regionId));
        const inRow = dimension === 'brand' ? campaign.brandId === rowKey : activity.channelId === rowKey;
        return visible && inScope && inRow;
      })
      .map((activity) => activity.spendAllocated),
  );
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

function fmtMoney(amount: number, currency: string): string {
  return fmtMoneyIn(amount, currency, { maximumFractionDigits: Math.abs(amount) < 1000 ? 2 : 0 });
}

const inCurrency = (usd: number, currency: string): number => usd / usdPerUnit(currency);

/** One formatter for cell, drill-down and tile, so equal numbers read equal. */
export function fmtKpiValue(
  kpi: Pick<KpiDefinition, 'format'>,
  value: number | null,
  currency: string = ENTERPRISE_CURRENCY,
): string {
  if (value === null) return 'No data';
  if (kpi.format === 'currency') return fmtMoney(inCurrency(value, currency), currency);
  if (kpi.format === 'percent') return `${value.toFixed(1)}%`;
  if (kpi.format === 'days') return `${value.toFixed(1)} days`;
  if (kpi.format === 'index') return value.toFixed(1);
  return Math.round(value).toLocaleString(DEFAULT_LOCALE);
}

/** A leaf's numerator: money where the KPI is money, otherwise a plain count. */
export function fmtLeafNumerator(kpi: Pick<KpiDefinition, 'format'>, numerator: number, currency: string): string {
  return kpi.format === 'currency'
    ? fmtKpiValue(kpi, numerator, currency)
    : Math.round(numerator).toLocaleString(DEFAULT_LOCALE);
}

/** Global convention: the converted value on hover. Null when nothing was converted. */
export function convertedHint(
  kpi: Pick<KpiDefinition, 'format'>,
  value: number | null,
  currency: string,
): string | null {
  if (kpi.format !== 'currency' || value === null || currency === ENTERPRISE_CURRENCY || convertsForDisplay()) return null;
  return `${fmtMoney(value, ENTERPRISE_CURRENCY)} at an illustrative ${usdPerUnit(currency)} ${ENTERPRISE_CURRENCY} per ${currency}`;
}

export function fmtTrend(trend: CellTrend): string {
  if (trend.text) return trend.text;
  return `${trend.deltaPct > 0 ? '+' : ''}${trend.deltaPct.toFixed(1)}%`;
}

export const CELL_STATE_TEXT: Record<Exclude<CellState, 'value'>, string> = {
  'not-applicable': 'Not applicable',
  'not-measured': 'Not measured here',
  'no-data': 'No data yet',
};

/* ------------------------------------------------------------------ */
/* SC-13 brand comparison                                              */
/* ------------------------------------------------------------------ */

export interface ComparisonExclusion {
  brandId: string;
  versions: number[];
}

export interface BrandComparison {
  kpiId: string;
  /** Every brand shown is on this version. Null when nothing can be compared. */
  version: number | null;
  /** Every version found, so a mix is visible even once it is excluded. */
  versionsFound: number[];
  mixed: boolean;
  shown: ScorecardCell[];
  excluded: ComparisonExclusion[];
}

/** KPIs at least two brands in view report, so a comparison means something. */
export function comparableKpis(ctx: ScorecardContext, periodId: string): GovernedKpi[] {
  return columnsFor(ctx).filter((k) => {
    const allowed = brandsUsingKpi(k.kpiId, ctx.edb);
    const brands = ctx.facts.filter((f) => f.kpiId === k.kpiId && f.periodId === periodId && allowed.has(f.brandId));
    return unique(brands.map((f) => f.brandId)).length >= 2;
  });
}

/**
 * SC-13. A comparison runs on one pinned version. A brand with any figure on
 * another version is left out and named, rather than shown beside brands it
 * cannot be compared with. With no pin, the version most brands hold is used.
 */
export function brandComparison(
  ctx: ScorecardContext,
  kpiId: string,
  periodId: string,
  brandIds: readonly string[],
  pinnedVersion?: number,
): BrandComparison {
  const byBrand = brandIds
    .map((brandId) => {
      const ref: CellRef = { kpiId, dimension: 'brand', rowKey: brandId, periodId };
      const versions = unique(leavesForCell(ctx, ref).map((l) => l.kpiVersion)).sort((a, b) => a - b);
      return { brandId, ref, versions };
    })
    .filter((entry) => entry.versions.length > 0);
  const versionsFound = unique(byBrand.flatMap((b) => b.versions)).sort((a, b) => a - b);
  const held = (version: number): number =>
    byBrand.filter((b) => b.versions.length === 1 && b.versions[0] === version).length;
  const fallback = [...versionsFound].sort((a, b) => held(b) - held(a) || b - a)[0] ?? null;
  const version = pinnedVersion !== undefined && versionsFound.includes(pinnedVersion) ? pinnedVersion : fallback;
  const onVersion = (entry: { versions: number[] }): boolean =>
    entry.versions.length === 1 && entry.versions[0] === version;
  return {
    kpiId,
    version,
    versionsFound,
    mixed: versionsFound.length > 1,
    shown: byBrand.filter(onVersion).map((entry) => cellFor(ctx, entry.ref)),
    excluded: byBrand
      .filter((entry) => !onVersion(entry))
      .map(({ brandId, versions }) => ({ brandId, versions })),
  };
}

/** The acceptance check, as a function a test and the page can both read. */
export const usesOneVersion = (comparison: Pick<BrandComparison, 'shown'>): boolean =>
  unique(comparison.shown.flatMap((cell) => cell.versions)).length <= 1;

/* ------------------------------------------------------------------ */
/* Tiles and the publish gate                                          */
/* ------------------------------------------------------------------ */

export function tileRef(tile: Pick<ScorecardTile, 'kpiId' | 'brandId'>, periodId: string = CURRENT_PERIOD_ID): CellRef {
  return tile.brandId
    ? { kpiId: tile.kpiId, dimension: 'brand', rowKey: tile.brandId, periodId }
    : { kpiId: tile.kpiId, dimension: 'all', rowKey: 'all', periodId };
}

/** FR-8.1.06. A computed figure takes its label from the cell; a manual one has to state it. */
export function tileConfidence(tile: ScorecardTile, ctx: ScorecardContext): ConfidenceLabel | null {
  return tile.figureKind === 'manual' ? tile.manualLabel : cellFor(ctx, tileRef(tile)).confidence;
}

export function tileFigure(tile: ScorecardTile, ctx: ScorecardContext): number | null {
  return tile.figureKind === 'manual' ? tile.manualValue : cellFor(ctx, tileRef(tile)).value;
}

export interface PublishBlocker {
  field: 'title' | 'kpiId' | 'unit' | 'figure' | 'confidence' | 'manualRationale';
  message: string;
}

/** FR-8.3.01, SC-07, SC-10 and FR-8.1.06 in one check. Empty means it may publish. */
export function tilePublishBlockers(tile: ScorecardTile, ctx: ScorecardContext): PublishBlocker[] {
  const blockers: PublishBlocker[] = [];
  const kpi = currentKpi(ctx.dictionary, tile.kpiId);
  if (!tile.title.trim()) blockers.push({ field: 'title', message: 'Give the tile a title.' });
  if (!kpi) {
    blockers.push({
      field: 'kpiId',
      message: `${tile.kpiName ?? tile.kpiId} is not in the KPI dictionary, so this tile cannot be published.`,
    });
  } else if (tile.brandId && !appliesToModel(kpi.applies, businessModelOf(tile.brandId, ctx.edb))) {
    blockers.push({ field: 'kpiId', message: `${kpi.name} does not apply to this brand's business model.` });
  }
  if (!tile.unit) {
    blockers.push({ field: 'unit', message: 'This tile has no unit label, so it cannot be published.' });
  } else if (kpi && !kpi.units.includes(tile.unit)) {
    blockers.push({ field: 'unit', message: `${kpi.name} is counted ${kpiUnitLabel(kpi)}, not per ${tile.unit}.` });
  }
  if (tileFigure(tile, ctx) === null) {
    blockers.push({ field: 'figure', message: 'There is no figure to publish in this scope.' });
  }
  const label = tileConfidence(tile, ctx);
  if (tile.figureKind === 'manual') {
    if (!label) blockers.push({ field: 'confidence', message: 'This number has no confidence label, so it cannot be published.' });
    else if (label !== 'Judgement') blockers.push({ field: 'confidence', message: 'A manual figure can only carry the Judgement label.' });
    if (!tile.manualRationale.trim()) blockers.push({ field: 'manualRationale', message: 'Say what the judgement rests on.' });
  } else if (!label && tileFigure(tile, ctx) !== null) {
    blockers.push({ field: 'confidence', message: 'This number has no confidence label, so it cannot be published.' });
  }
  return blockers;
}

export type PublishResult =
  | { ok: true; patch: Partial<ScorecardTile> }
  | { ok: false; blockers: PublishBlocker[] };

export function publishTile(
  tile: ScorecardTile,
  ctx: ScorecardContext,
  actor: string,
  at: string = DEMO_NOW_ISO,
): PublishResult {
  const blockers = tilePublishBlockers(tile, ctx);
  if (blockers.length > 0) return { ok: false, blockers };
  return {
    ok: true,
    patch: {
      status: 'Published',
      publishedAt: at,
      publishedBy: actor,
      publishedLabel: tileConfidence(tile, ctx) ?? undefined,
      publishedKpiVersion: currentKpi(ctx.dictionary, tile.kpiId)?.version,
    },
  };
}

/* ------------------------------------------------------------------ */
/* SCORE-008: a judgement figure reaches the board only through the CMO */
/* ------------------------------------------------------------------ */

/** Who approves a tile resting on a manual (Judgement) figure. */
export const TILE_APPROVER_ROLE: AppRole = 'CMO';
/** Told when a computed tile is published, beside the CMO. */
export const TILE_ANALYST_ROLE = 'Performance Marketing Analyst';
/** Bell items about tiles open the Tiles tab (NotificationPopover). */
export const TILE_NOTICE_PREFIX = 'NTF-SCT-';

export interface TileActor {
  id: string;
  name: string;
  role: AppRole;
}

type TileRecipient = Pick<Stakeholder, 'id' | 'role' | 'brandIds'>;

/** The holder of a role on the tile's brand, the one holding fewest brands first. */
function tileHolder(people: readonly TileRecipient[], role: string, brandId?: string): TileRecipient | undefined {
  const holders = people.filter((p) => p.role === role && (!brandId || p.brandIds.includes(brandId)));
  return holders.reduce<TileRecipient | undefined>((best, p) => (!best || p.brandIds.length < best.brandIds.length ? p : best), undefined);
}

function tileNotice(id: string, recipientId: string, tileId: string, message: string, at: string): Notification {
  return {
    id, recipientStakeholderId: recipientId, notifKind: 'approval-due', subjectEntity: 'KPI', subjectId: tileId,
    message, read: false, at, createdAt: at, updatedAt: at,
  };
}

/** A notice id no stored notice uses, so a second request after a decline is told again. */
function freshTileNoticeId(base: string, existing: ReadonlySet<string>): string {
  let id = base;
  for (let n = 2; existing.has(id); n++) id = `${base}-${n}`;
  return id;
}

export type TilePublishOutcome =
  | { ok: false; blockers: PublishBlocker[] }
  | { ok: true; pending: boolean; patch: Partial<ScorecardTile>; notices: Notification[]; toast: string };

/**
 * SCORE-008. "Publish" from the Tiles tab. A tile whose figure is a judgement goes to the
 * CMO ("Awaiting CMO approval") and the CMO is asked; the CMO's own judgement tile
 * publishes, since the CMO is the approver. A computed tile publishes once the checks pass
 * and the CMO and the Performance Marketing Analyst are told.
 */
export function requestTilePublish(
  tile: ScorecardTile,
  ctx: ScorecardContext,
  actor: TileActor,
  people: readonly TileRecipient[],
  existingIds: ReadonlySet<string> = new Set(),
  at: string = DEMO_NOW_ISO,
): TilePublishOutcome {
  const result = publishTile(tile, ctx, actor.name, at);
  if (result.ok === false) return result;
  const cmo = tileHolder(people, TILE_APPROVER_ROLE, tile.brandId);
  const used = new Set(existingIds);
  const make = (base: string, recipientId: string, message: string): Notification => {
    const id = freshTileNoticeId(base, used);
    used.add(id);
    return tileNotice(id, recipientId, tile.id, message, at);
  };

  if (tile.figureKind === 'manual' && actor.role !== TILE_APPROVER_ROLE) {
    const kpi = currentKpi(ctx.dictionary, tile.kpiId);
    const currency = tile.brandId ? currencyOf([tile.brandId], ctx.edb) : ENTERPRISE_CURRENCY;
    const value = kpi ? fmtKpiValue(kpi, tile.manualValue, currency) : String(tile.manualValue);
    const message = `${actor.name} asks to publish the tile '${tile.title}' with a Judgement figure (${value}): ${tile.manualRationale}`;
    return {
      ok: true,
      pending: true,
      patch: { status: 'Awaiting approval', requestedBy: actor.name, requestedById: actor.id, requestedAt: at, declinedNote: undefined },
      notices: cmo && cmo.id !== actor.id ? [make(`${TILE_NOTICE_PREFIX}ASK-${tile.id}-${cmo.id}`, cmo.id, message.endsWith('.') ? message : `${message}.`)] : [],
      toast: `${tile.title} is awaiting CMO approval`,
    };
  }

  const message = `${actor.name} published the tile '${tile.title}' on ${fmtDate(at)}.`;
  const recipients = [cmo, tileHolder(people, TILE_ANALYST_ROLE, tile.brandId)]
    .filter((p): p is TileRecipient => Boolean(p) && p?.id !== actor.id);
  return {
    ok: true,
    pending: false,
    patch: result.patch,
    notices: [...new Map(recipients.map((p) => [p.id, p])).values()].map((p) => make(`${TILE_NOTICE_PREFIX}PUB-${tile.id}-${p.id}`, p.id, message)),
    toast: `${tile.title} published`,
  };
}

export type TileDecisionOutcome =
  | { ok: false; error: string }
  | { ok: true; patch: Partial<ScorecardTile>; notices: Notification[]; toast: string };

/** SCORE-008. The CMO approves (the tile goes to the board) or declines with a reason (a draft again). */
export function decideTilePublish(
  tile: ScorecardTile,
  decision: 'approve' | 'decline',
  ctx: ScorecardContext,
  actor: TileActor,
  note: string,
  existingIds: ReadonlySet<string> = new Set(),
  at: string = DEMO_NOW_ISO,
): TileDecisionOutcome {
  if (tile.status !== 'Awaiting approval') return { ok: false, error: `${tile.title} is not waiting on a decision.` };
  if (actor.role !== TILE_APPROVER_ROLE) return { ok: false, error: 'Only the CMO decides a tile with a Judgement figure.' };
  if (actor.id === tile.requestedById) return { ok: false, error: 'You asked for this, so another approver decides it.' };
  const requesterId = tile.requestedById;
  const notice = (kind: string, message: string): Notification[] =>
    requesterId ? [tileNotice(freshTileNoticeId(`${TILE_NOTICE_PREFIX}${kind}-${tile.id}-${requesterId}`, existingIds), requesterId, tile.id, message, at)] : [];
  if (decision === 'decline') {
    const reason = note.trim();
    if (!reason) return { ok: false, error: 'Give the reason for declining.' };
    return {
      ok: true,
      patch: { status: 'Draft', declinedNote: reason },
      notices: notice('DEC', `${actor.name} declined to publish the tile '${tile.title}' on ${fmtDate(at)}: ${reason}`),
      toast: `${tile.title} declined`,
    };
  }
  const result = publishTile(tile, ctx, tile.requestedBy ?? actor.name, at);
  if (result.ok === false) return { ok: false, error: result.blockers[0].message };
  return {
    ok: true,
    patch: { ...result.patch, approvedBy: actor.name },
    notices: notice('APR', `${actor.name} approved the tile '${tile.title}' on ${fmtDate(at)}; it is published for the board.`),
    toast: `${tile.title} approved and published`,
  };
}

/** FR-8.3.04. An agency sees computed brand tiles on its own slice, nothing wider. */
export function tileVisible(
  tile: Pick<ScorecardTile, 'brandId' | 'figureKind'>,
  access: ScorecardAccess,
  scope: ScorecardScope,
  facts: readonly Pick<ScorecardFact, 'brandId'>[],
): boolean {
  if (scope.brandId && tile.brandId !== scope.brandId) return false;
  const narrowed = Boolean(scope.businessUnitId || scope.regionId);
  if (narrowed && tile.brandId && !facts.some((f) => f.brandId === tile.brandId)) return false;
  if (access.kind === 'enterprise') return true;
  if (!tile.brandId) return false;
  if (access.kind === 'brands') return access.brandIds?.has(tile.brandId) ?? false;
  return tile.figureKind === 'computed' && facts.some((f) => f.brandId === tile.brandId);
}

export interface TileDraft {
  title: string;
  kpiId: string;
  brandId: string;
  unit: MeasureUnit | '';
  figureKind: 'computed' | 'manual';
  manualValue: string;
  manualLabel: ConfidenceLabel | '';
  manualRationale: string;
}

export const emptyTileDraft = (brandId?: string): TileDraft => ({
  title: '',
  kpiId: '',
  brandId: brandId ?? '',
  unit: '',
  figureKind: 'computed',
  manualValue: '',
  manualLabel: '',
  manualRationale: '',
});

export const tileDraftFrom = (tile: ScorecardTile): TileDraft => ({
  title: tile.title,
  kpiId: tile.kpiId,
  brandId: tile.brandId ?? '',
  unit: tile.unit,
  figureKind: tile.figureKind,
  manualValue: tile.manualValue === null ? '' : String(tile.manualValue),
  manualLabel: tile.manualLabel ?? '',
  manualRationale: tile.manualRationale,
});

/** Saving a draft needs a title and a sound number; the rest is the publish check's job. */
export function validateTileDraft(draft: TileDraft): Partial<Record<keyof TileDraft, string>> {
  const errors: Partial<Record<keyof TileDraft, string>> = {};
  if (!draft.title.trim()) errors.title = 'Give the tile a title.';
  if (!draft.kpiId) errors.kpiId = 'Choose a KPI from the dictionary.';
  if (draft.figureKind === 'manual' && draft.manualValue.trim() && !Number.isFinite(Number(draft.manualValue))) {
    errors.manualValue = 'Enter a number.';
  }
  return errors;
}

export function tileFieldsFromDraft(
  draft: TileDraft,
): Omit<ScorecardTile, 'id' | 'status' | 'kpiName' | 'publishedAt' | 'publishedBy' | 'publishedLabel' | 'publishedKpiVersion'> {
  const manual = draft.figureKind === 'manual';
  return {
    title: draft.title.trim(),
    kpiId: draft.kpiId,
    brandId: draft.brandId || undefined,
    unit: draft.unit,
    figureKind: draft.figureKind,
    manualValue: manual && draft.manualValue.trim() ? Number(draft.manualValue) : null,
    manualLabel: manual && draft.manualLabel ? draft.manualLabel : null,
    manualRationale: manual ? draft.manualRationale.trim() : '',
  };
}

/** What `GovernedKpiTile` draws. Later modules can build one of these for any KPI. */
export interface GovernedTileView {
  name: string;
  definition: string;
  formula?: string;
  version?: number;
  unitLabel: string;
  valueText: string;
  /** The converted value, for hover. Never set on a masked tile. */
  valueHint?: string;
  targetText?: string;
  /** FIN-014: says what the target is, e.g. "of €3,550,887 allocated to brands", in place of "target …". */
  targetLabel?: string;
  status: CellStatus;
  /** PZN-002. A tile with no target and no judgement leaves out its status pill. */
  hideStatus?: boolean;
  trend: CellTrend | null;
  /** The change in the figure's own unit, beside the trend: "−2.9 pts vs Q2 2026" (GRD-012). */
  trendNote?: string;
  /** Which part of the data the figure covers, when that differs by viewer (GRD-012). */
  scopeNote?: string;
  confidence: ConfidenceLabel | null;
  periodLabel: string;
  lastRefreshAt: string | null;
  sourceLabel: string;
  stale: boolean;
  staleText?: string;
  masked?: boolean;
  /** What a masked figure reads as; `MASKED_FIELD` when not set. */
  maskedText?: string;
}

/**
 * SCORE-003. A tile as an agency reads it: the KPI's name, definition, period and source
 * stay, and no figure does. Nothing masked is left in the view to leak by hover or copy.
 */
export function agencyTileView(view: GovernedTileView): GovernedTileView {
  return {
    ...view,
    valueText: AGENCY_MASKED_TEXT,
    valueHint: undefined,
    targetText: undefined,
    trend: null,
    trendNote: undefined,
    scopeNote: undefined,
    masked: true,
    maskedText: AGENCY_MASKED_TEXT,
  };
}

export function governedTileView(
  tile: ScorecardTile,
  ctx: ScorecardContext,
  periodId: string = CURRENT_PERIOD_ID,
): GovernedTileView {
  const kpi = currentKpi(ctx.dictionary, tile.kpiId);
  const period = SCORECARD_PERIODS.find((p) => p.id === periodId) ?? SCORECARD_PERIODS[0];
  if (!kpi) {
    return {
      name: tile.kpiName ?? tile.kpiId,
      definition: 'Not in the KPI dictionary.',
      unitLabel: tile.unit ? `per ${tile.unit}` : '',
      valueText: 'No figure',
      status: 'No data yet',
      trend: null,
      confidence: null,
      periodLabel: period.label,
      lastRefreshAt: null,
      sourceLabel: 'No governed source',
      stale: false,
    };
  }
  const cell = cellFor(ctx, tileRef(tile, periodId));
  const manual = tile.figureKind === 'manual';
  const value = manual ? tile.manualValue : cell.value;
  const currency = tile.brandId ? currencyOf([tile.brandId], ctx.edb) : ENTERPRISE_CURRENCY;
  const refresh = refreshStateFor(kpi, ctx.refreshLog);
  const missed = refresh.missedRun ? fmtDate(refresh.missedRun.scheduledFor) : null;
  return {
    name: kpi.name,
    definition: kpi.definition,
    formula: kpi.formula,
    version: kpi.version,
    unitLabel: tile.unit ? `per ${tile.unit}` : '',
    valueText: fmtKpiValue(kpi, value, currency),
    valueHint: convertedHint(kpi, value, currency) ?? undefined,
    targetText: cell.target === null ? undefined : fmtKpiValue(kpi, cell.target, currency),
    status: statusFor(kpi, value, cell.target),
    trend: manual ? null : cell.trend,
    confidence: tileConfidence(tile, ctx),
    periodLabel: period.label,
    /* A manual figure never refreshes, so it dates from when it was published. */
    lastRefreshAt: manual ? (tile.publishedAt ?? null) : refresh.lastRefreshAt,
    sourceLabel: manual ? 'Manual entry' : kpi.source,
    stale: !manual && refresh.stale,
    staleText: missed ? `Stale: the refresh due ${missed} was missed.` : 'Stale: this feed is past its refresh schedule.',
  };
}

/* ------------------------------------------------------------------ */
/* FR-8.1.06 manual judgement figures                                  */
/* ------------------------------------------------------------------ */

export interface JudgementDraft {
  brandId: string;
  channelId: string;
  stage: string;
  figure: string;
  base: string;
  rationale: string;
}

export type JudgementErrors = Partial<Record<keyof JudgementDraft, string>>;

export function validateJudgementDraft(draft: JudgementDraft, kpiId: string, edb: EnterpriseDB): JudgementErrors {
  const errors: JudgementErrors = {};
  const measure = measureOf(kpiId);
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  else if (!brandsUsingKpi(kpiId, edb).has(draft.brandId)) errors.brandId = 'This KPI does not apply to that brand.';
  if (!draft.channelId) errors.channelId = 'Choose a channel.';
  if (!measure.stages.includes(draft.stage as FunnelStage)) errors.stage = 'Choose a stage this KPI is measured at.';
  const figure = Number(draft.figure);
  if (!draft.figure.trim() || !Number.isFinite(figure) || figure < 0) errors.figure = 'Enter a figure of zero or more.';
  if (measure.kind === 'ratio') {
    const base = Number(draft.base);
    if (!draft.base.trim() || !Number.isFinite(base) || base <= 0) errors.base = 'Enter a base above zero, so the rate can be weighted.';
  }
  if (!draft.rationale.trim()) errors.rationale = 'Say what the judgement rests on.';
  return errors;
}

/** For a rate, `figure` is the rate itself and `base` its denominator. */
export function judgementFromDraft(
  draft: JudgementDraft,
  kpi: Pick<GovernedKpi, 'kpiId' | 'version'>,
  periodId: string,
  db: SeedDB,
  actor: string,
  on: string = TODAY,
): Omit<JudgementFigure, 'id'> {
  const measure = measureOf(kpi.kpiId);
  const home = brandHome(db, draft.brandId);
  const figure = Number(draft.figure);
  const base = Number(draft.base);
  return {
    kpiId: kpi.kpiId,
    kpiVersion: kpi.version,
    brandId: draft.brandId,
    businessUnitId: home.businessUnitId,
    regionId: home.regionIds[0],
    channelId: draft.channelId,
    stage: draft.stage as FunnelStage,
    periodId,
    numerator: measure.kind === 'ratio' ? (figure / measure.scale) * base : figure,
    denominator: measure.kind === 'ratio' ? base : null,
    targetNumerator: null,
    origin: 'judgement',
    rationale: draft.rationale.trim(),
    enteredBy: actor,
    enteredOn: on,
  };
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/** XC-019: the one word for a masked field. */
export const MASKED_TEXT = MASKED_FIELD;
/** SCORE-003: what an agency reads in place of the client's budget and KPI results. */
export const AGENCY_MASKED_TEXT = AGENCY_MASKED_FIELD;

/** Export follows the screen: the active scope, and the mask on budget. */
export function matrixCsvRows(
  matrix: Pick<ScorecardMatrix, 'columns' | 'rows'>,
  dimension: ScorecardDimension,
  /** SCORE-002: the money columns as the grid shows them, heading to text ("Committed (€)"). */
  money?: (rowKey: string) => Record<string, string> | null,
  /** SCORE-003: set for an agency, whose export carries no KPI result. */
  resultsMask?: string,
): Record<string, string>[] {
  const heading = DIMENSIONS.find((d) => d.id === dimension)?.label ?? 'Row';
  return matrix.rows.map((row) => {
    const out: Record<string, string> = { [heading]: row.label, ...(money?.(row.key) ?? {}) };
    for (const kpi of matrix.columns) {
      const cell = row.cells[kpi.kpiId];
      if (!cell) continue;
      if (resultsMask) {
        out[`${kpi.name} value`] = resultsMask;
        continue;
      }
      out[`${kpi.name} value`] = cell.state === 'value' ? fmtKpiValue(kpi, cell.value, cell.currency) : CELL_STATE_TEXT[cell.state];
      out[`${kpi.name} target`] = cell.target === null ? '' : fmtKpiValue(kpi, cell.target, cell.currency);
      out[`${kpi.name} status`] = cell.state === 'value' ? cell.status : '';
      out[`${kpi.name} confidence`] = cell.confidence ?? '';
    }
    return out;
  });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

interface PriorVersion {
  version: number;
  definition: string;
  formula: string;
  effectiveFrom: string;
  note: string;
}

/** KPI versions change at the annual plan, early in January: two years back, last year, and this year. */
const FIRST_GOVERNED = demoYearDate(1, 8, -2);

const PRIOR_VERSIONS: Record<string, PriorVersion[]> = {
  'KPD-001': [
    { version: 1, definition: 'Value of new opportunities in the period.', formula: 'SUM(opportunity value)', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' },
    { version: 2, definition: 'Value of new opportunities with a marketing touch in the period.', formula: 'SUM(opportunity value) where marketing touch = true', effectiveFrom: demoYearDate(1, 13, -1), note: 'Limited to opportunities marketing touched.' },
  ],
  'KPD-002': [{ version: 1, definition: 'Mean value of all closed opportunities in the period.', formula: 'SUM(closed value) / COUNT(closed deals)', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' }],
  'KPD-003': [{ version: 1, definition: 'Share of all opportunities that were won.', formula: 'COUNT(won) / COUNT(opportunities)', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' }],
  'KPD-005': [{ version: 1, definition: 'Share of known customers who tried the product for the first time.', formula: 'COUNT(first purchases) / COUNT(known customers)', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' }],
  'KPD-006': [{ version: 1, definition: 'Share of buyers who bought again within 180 days.', formula: 'COUNT(repeat buyers, 180 days) / COUNT(buyers)', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' }],
  'KPD-009': [{ version: 1, definition: 'Share of the general population who would consider the brand.', formula: 'Tracker: top-box consideration', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' }],
  'KPD-010': [{ version: 1, definition: 'Customers reached by a communication in the period.', formula: 'COUNT(customers with a delivery event)', effectiveFrom: FIRST_GOVERNED, note: 'First governed definition.' }],
};

const CURRENT_VERSION_DATE = demoYearDate(1, 5);

function buildDictionary(db: SeedDB, edb: EnterpriseDB): GovernedKpi[] {
  return edb.kpiDefinitions.flatMap((kpi) => {
    const owner = db.stakeholders.find((s) => s.role === kpi.ownerRole) ?? db.stakeholders[0];
    const base = { ...kpi, kpiId: kpi.id, ownerStakeholderId: owner.id, changedBy: owner.name };
    const prior: GovernedKpi[] = Array.from({ length: kpi.version - 1 }, (_, index) => {
      const version = index + 1;
      const old = PRIOR_VERSIONS[kpi.id]?.find((p) => p.version === version);
      return {
        ...base,
        id: `${kpi.id}@v${version}`,
        version,
        definition: old?.definition ?? kpi.definition,
        formula: old?.formula ?? kpi.formula,
        status: 'Superseded',
        effectiveFrom: old?.effectiveFrom ?? FIRST_GOVERNED,
        changeNote: old?.note ?? 'Earlier version.',
      };
    });
    return [
      ...prior,
      {
        ...base,
        id: `${kpi.id}@v${kpi.version}`,
        status: 'Current',
        effectiveFrom: CURRENT_VERSION_DATE,
        changeNote: kpi.version > 1 ? 'Current governed definition.' : 'First governed definition.',
      },
    ];
  });
}

function brandHome(db: SeedDB, brandId: string): { businessUnitId: string; regionIds: string[] } {
  const campaigns = db.campaigns.filter((c) => c.brandId === brandId);
  const regionIds = unique(campaigns.flatMap((c) => c.regionIds));
  return {
    businessUnitId: campaigns[0]?.businessUnitId ?? db.businessUnits[0].id,
    regionIds: regionIds.length > 0 ? regionIds : [db.regions[0].id],
  };
}

/** Only work that actually ran has results. */
const REPORTING_STATUSES = ['Live', 'Paused', 'Completed', 'Archived'];
/** The intranet reaches staff, so it carries no customer KPI. */
const NON_CUSTOMER_KINDS = ['intranet'];

/** SC-07 and the seeded gaps, picked by position so they land on every pack. */
export const NO_TARGET_KPI_ID = 'KPD-009';
export const LAGGING_KPI_ID = 'KPD-010';
export const noTargetBrandId = (db: SeedDB): string => db.brands[1].id;
export const laggingBrandId = (db: SeedDB): string => db.brands[db.brands.length - 1].id;

interface Slot {
  stage: FunnelStage;
  channelId: string;
  regionId: string;
  businessUnitId: string;
  campaignId?: string;
}

function buildFacts(db: SeedDB, edb: EnterpriseDB): ScorecardFact[] {
  const facts: ScorecardFact[] = [];
  const productOf = new Map(edb.campaignProducts.map((l) => [l.id, l.productId]));
  const personas = db.customerPersonas;
  const noTargetBrand = noTargetBrandId(db);
  const laggingBrand = laggingBrandId(db);

  for (const brand of db.brands) {
    const home = brandHome(db, brand.id);
    const channelIds = channelsForBrand(brand.id, edb)
      .filter((c) => c.channelId && !NON_CUSTOMER_KINDS.includes(c.kind))
      .map((c) => c.channelId as string);
    const campaigns = db.campaigns.filter((c) => c.brandId === brand.id && REPORTING_STATUSES.includes(c.status));
    const channelsOf = new Map(
      campaigns.map((c) => [c.id, new Set(db.campaignActivities.filter((a) => a.campaignId === c.id).map((a) => a.channelId))]),
    );

    for (const kpi of kpisForBrand(brand.id, edb)) {
      const measure = measureOf(kpi.id);
      const key = `${brand.id}|${kpi.id}`;
      const attainmentBase = 0.82 + 0.34 * stableFraction(`${key}|base`);
      const drift = -0.04 + 0.1 * stableFraction(`${key}|drift`);
      const brandSize = 0.7 + 0.6 * stableFraction(`${brand.id}|size`);
      const rawTarget = kpi.sampleTarget * (0.92 + 0.16 * stableFraction(`${key}|target`));
      const rateTarget = kpi.format === 'percent' || kpi.format === 'index' ? Math.round(rawTarget * 10) / 10 : Math.round(rawTarget);
      const version = kpi.id === LAGGING_KPI_ID && brand.id === laggingBrand ? kpi.version - 1 : kpi.version;
      const hasTarget = !(kpi.id === NO_TARGET_KPI_ID && brand.id === noTargetBrand);

      SCORECARD_PERIODS.forEach((period, age) => {
        const slots: Slot[] = [];
        for (const stage of measure.stages) {
          for (const channelId of channelIds) {
            for (const regionId of home.regionIds) {
              slots.push({ stage, channelId, regionId, businessUnitId: home.businessUnitId });
            }
            for (const campaign of campaigns) {
              const ran = campaign.startDate <= period.end && campaign.endDate >= period.start;
              if (!ran || !channelsOf.get(campaign.id)?.has(channelId)) continue;
              for (const regionId of campaign.regionIds) {
                slots.push({ stage, channelId, regionId, businessUnitId: campaign.businessUnitId, campaignId: campaign.id });
              }
            }
          }
        }
        const slotKey = (slot: Slot): string =>
          `${key}|${period.id}|${slot.stage}|${slot.channelId}|${slot.regionId}|${slot.campaignId ?? 'always-on'}`;
        const weights = slots.map((slot) => 0.5 + stableFraction(`${slotKey(slot)}|weight`));
        const weightSum = total(weights);

        slots.forEach((slot, index) => {
          const leafKey = slotKey(slot);
          const attainment =
            attainmentBase *
            (1 - drift * age) *
            (0.88 + 0.24 * stableFraction(`${key}|${slot.channelId}`)) *
            (0.92 + 0.16 * stableFraction(`${key}|${slot.stage}`)) *
            (0.94 + 0.12 * stableFraction(`${leafKey}|noise`));
          let numerator: number;
          let denominator: number | null = null;
          let targetNumerator: number;
          if (measure.kind === 'sum') {
            targetNumerator = Math.round((kpi.sampleTarget * brandSize * weights[index]) / weightSum);
            numerator = Math.round(targetNumerator * attainment);
          } else {
            denominator = Math.max(1, Math.round(measure.baseVolume * (0.5 + stableFraction(`${leafKey}|volume`))));
            const rate = kpi.direction === 'up' ? rateTarget * attainment : rateTarget / attainment;
            numerator = Math.round((Math.min(rate, measure.scale === 100 ? 99 : rate) / measure.scale) * denominator);
            targetNumerator = Math.round((rateTarget / measure.scale) * denominator * 100) / 100;
          }
          const persona = personas[Math.floor(stableFraction(`${leafKey}|persona`) * personas.length)];
          facts.push({
            id: `SCF-${String(facts.length + 1).padStart(5, '0')}`,
            kpiId: kpi.id,
            kpiVersion: version,
            brandId: brand.id,
            businessUnitId: slot.businessUnitId,
            regionId: slot.regionId,
            channelId: slot.channelId,
            stage: slot.stage,
            periodId: period.id,
            campaignId: slot.campaignId,
            productId: slot.campaignId ? productOf.get(slot.campaignId) : undefined,
            personaId: persona?.id,
            numerator,
            denominator,
            targetNumerator: hasTarget ? targetNumerator : null,
            origin: 'system',
          });
        });
      });
    }
  }
  return facts;
}

/** The first brand's pipeline, or trial rate if it has none, always on one channel. */
function buildJudgements(db: SeedDB, edb: EnterpriseDB, dictionary: GovernedKpi[]): JudgementFigure[] {
  const brand = db.brands[0];
  const usable = kpisForBrand(brand.id, edb).map((k) => k.id);
  const kpiId = usable.includes('KPD-001') ? 'KPD-001' : 'KPD-005';
  const kpi = currentKpi(dictionary, kpiId);
  const channel = channelsForBrand(brand.id, edb).find((c) => c.kind === 'event') ?? channelsForBrand(brand.id, edb)[0];
  const measure = measureOf(kpiId);
  if (!kpi || !channel?.channelId) return [];
  const owner = db.stakeholders.find((s) => s.role === 'CMO') ?? db.stakeholders[0];
  const draft: JudgementDraft = {
    brandId: brand.id,
    channelId: channel.channelId,
    stage: measure.stages[0],
    figure: measure.kind === 'sum' ? '185000' : '6',
    base: measure.kind === 'sum' ? '' : '1500',
    rationale: `Badge scans from the latest ${channel.name.toLowerCase()} were not loaded, so the field lead estimated this from sales follow-up.`,
  };
  return [
    {
      id: 'SCJ-001',
      ...judgementFromDraft(draft, kpi, CURRENT_PERIOD_ID, db, owner.name, demoDate(-7)),
    },
  ];
}

const DAILY_RUNS = 14;
/** The last six Mondays, this week's included. */
const WEEKLY_RUN_DATES = [-5, -4, -3, -2, -1, 0].map((weeks) => demoWeek(weeks));
/** The first day of each of the last four quarters, this one included. The January run waits out New Year's Day. */
const QUARTERLY_RUN_DATES = [-3, -2, -1, 0].map((quarters) => {
  const start = demoQuarterStart(quarters);
  return start.endsWith('-01-01') ? daysAfter(start, 1) : start;
});
/** FR-8.3.05. The one run that did not happen: this week's. */
export const MISSED_RUN_DATE = WEEKLY_RUN_DATES[WEEKLY_RUN_DATES.length - 1];

function buildRefreshLog(dictionary: GovernedKpi[]): RefreshRun[] {
  const runs: Omit<RefreshRun, 'id'>[] = [];
  for (const feed of refreshFeeds(dictionary)) {
    const dates =
      feed.cadence === 'daily'
        ? Array.from({ length: DAILY_RUNS }, (_, i) => addDays(TODAY, i - DAILY_RUNS + 1))
        : feed.cadence === 'weekly'
          ? WEEKLY_RUN_DATES
          : QUARTERLY_RUN_DATES;
    for (const date of dates) {
      const scheduledFor = `${date}T02:00:00Z`;
      const missed = feed.cadence === 'weekly' && date === MISSED_RUN_DATE;
      const minutes = 4 + Math.floor(stableFraction(`${feed.id}|${date}|run`) * 20);
      runs.push({
        feedId: feed.id,
        source: feed.source,
        cadence: feed.cadence,
        scheduledFor,
        ranAt: missed ? null : `${date}T02:${String(minutes).padStart(2, '0')}:00Z`,
        status: missed ? 'Missed' : 'Succeeded',
        recordsLoaded: missed ? 0 : 1200 + Math.floor(stableFraction(`${feed.id}|${date}|rows`) * 8000),
        note: missed ? 'The extract did not arrive before the load window closed.' : 'Loaded on schedule (simulated).',
      });
    }
  }
  return runs
    .sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor) || a.source.localeCompare(b.source, DEFAULT_LOCALE))
    .map((run, index) => ({ ...run, id: `RFR-${String(index + 1).padStart(4, '0')}` }));
}

const PUBLISHED_ON = demoAt(-10, '09:00');

function buildTiles(db: SeedDB, edb: EnterpriseDB, ctx: ScorecardContext, publisher: string): ScorecardTile[] {
  const brandWith = (kpiId: string): { id: string; name: string } | undefined =>
    db.brands.find((b) => kpisForBrand(b.id, edb).some((k) => k.id === kpiId));
  const pipeline = brandWith('KPD-001');
  const repeat = brandWith('KPD-006');
  const lead = db.brands[0];
  const leadKpi = kpisForBrand(lead.id, edb)[0];
  const blank = {
    figureKind: 'computed' as const,
    manualValue: null,
    manualLabel: null,
    manualRationale: '',
    status: 'Draft' as const,
  };
  const published: Omit<ScorecardTile, 'id'>[] = [
    { ...blank, title: 'Enterprise engaged reach', kpiId: 'KPD-010', unit: 'individual' },
    ...(pipeline ? [{ ...blank, title: `${pipeline.name} pipeline created`, kpiId: 'KPD-001', brandId: pipeline.id, unit: 'account' as const }] : []),
    ...(pipeline ? [{ ...blank, title: `${pipeline.name} win rate`, kpiId: 'KPD-003', brandId: pipeline.id, unit: 'account' as const }] : []),
    ...(repeat ? [{ ...blank, title: `${repeat.name} repeat purchase`, kpiId: 'KPD-006', brandId: repeat.id, unit: 'household' as const }] : []),
    {
      ...blank,
      title: `${lead.name} consideration estimate`,
      kpiId: 'KPD-009',
      brandId: lead.id,
      unit: 'individual',
      figureKind: 'manual',
      manualValue: 41,
      manualLabel: 'Judgement',
      manualRationale: 'Analyst estimate while the next tracker wave is in the field.',
    },
  ];
  const stamped = published.map((tile, index): ScorecardTile => {
    const record: ScorecardTile = { ...tile, id: `SCT-${String(index + 1).padStart(3, '0')}` };
    return {
      ...record,
      status: 'Published',
      publishedAt: PUBLISHED_ON,
      publishedBy: publisher,
      publishedLabel: tileConfidence(record, ctx) ?? undefined,
      publishedKpiVersion: currentKpi(ctx.dictionary, record.kpiId)?.version,
    };
  });
  const drafts: Omit<ScorecardTile, 'id'>[] = [
    { ...blank, title: `${lead.name} ${leadKpi.name.toLowerCase()} for the board`, kpiId: leadKpi.id, brandId: lead.id, unit: leadKpi.units[0] },
    { ...blank, title: `${lead.name} share of voice`, kpiId: 'KPD-099', kpiName: 'Share of voice', brandId: lead.id, unit: 'individual' },
    { ...blank, title: `${lead.name} engaged reach, unit missing`, kpiId: 'KPD-010', brandId: lead.id, unit: '' },
    {
      ...blank,
      title: `${lead.name} consideration, typed in`,
      kpiId: 'KPD-009',
      brandId: lead.id,
      unit: 'individual',
      figureKind: 'manual',
      manualValue: 38,
      manualRationale: 'Copied from a slide with no source.',
    },
  ];
  return [
    ...stamped,
    ...drafts.map((tile, index) => ({ ...tile, id: `SCT-${String(stamped.length + index + 1).padStart(3, '0')}` })),
  ];
}

const cache = new Map<DemoPackId, ScorecardSeed>();

export function getScorecardSeed(pack: DemoPackId = activeDemoPackId()): ScorecardSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const dictionary = buildDictionary(db, edb);
  const facts = buildFacts(db, edb);
  const judgements = buildJudgements(db, edb, dictionary);
  const refreshLog = buildRefreshLog(dictionary);
  const ctx: ScorecardContext = {
    facts: [...facts, ...judgements],
    dictionary,
    tests: getLoopSeed(pack).tests,
    refreshLog,
    edb,
    access: { kind: 'enterprise', brandIds: null, campaignIds: null, label: 'Enterprise view' },
  };
  const publisher = db.stakeholders.find((s) => s.role === 'CMO')?.name ?? db.stakeholders[0].name;
  const built: ScorecardSeed = {
    dictionary,
    facts,
    judgements,
    tiles: buildTiles(db, edb, ctx, publisher),
    refreshLog,
  };
  cache.set(pack, built);
  return built;
}
