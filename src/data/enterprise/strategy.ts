/**
 * M1.1 Strategy and Goal Cascade — seed builders and the pure rules behind the
 * page. Everything is derived from the active pack's own strategies, budgets,
 * campaigns and activities, so the cascade reads in that pack's language and
 * reconciles with the numbers already on screen elsewhere.
 *
 * Determinism: `stableFraction` hashes record ids, so the same pack always
 * produces the same figures. There is no randomness and no clock here.
 */

import type { AppRole, Idea, SeedDB, Stakeholder } from '@/data/types';
import { DEMO_TODAY, daysAfter, demoMonthDay, demoQuarterStart, demoYearDate } from '@/lib/demoClock';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { KPI_DEFINITIONS } from './catalogues';
import {
  TARGET_METRICS,
  type BusinessModel,
  type CascadeNode,
  type FinanceTarget,
  type FocusArea,
  type Goal,
  type IntakeRequest,
  type KpiDefinition,
  type TargetMetric,
} from './types';

/** M1.1: the CMO sets goals. XC-020: the Platform Admin reads them. */
const GOAL_EDIT_ROLES: readonly AppRole[] = ['CMO'];
const GOAL_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'strategy', 'A');

export const canEditGoals = (role: AppRole): boolean => GOAL_EDIT_ROLES.includes(role);
export const canApproveGoals = (role: AppRole): boolean => GOAL_APPROVER_ROLES.includes(role);

/** Marketing spend as a share of revenue, used to size the company target. */
export const MARKETING_SHARE_OF_REVENUE = 0.08;

/** FR-1.1.04. */
export const MAX_FOCUS_AREAS = 6;

/** FR-1.1.02 default, adjustable by the CMO. */
export const DEFAULT_GAP_THRESHOLD_PCT = 5;

/** A stable value in [0, 1) for a key. */
export function stableFraction(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  /* FNV alone barely moves the high bits when keys differ only at the end, as
     'INS-001' and 'INS-002' do, so seeded figures came out flat. A finalising
     mix spreads the last characters across the whole value. */
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 0x100000000;
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/**
 * Split `total` across `weights` so the parts add up to it exactly, using the
 * largest-remainder method. SC-11 requires a roll-up to equal the sum of its
 * children, and independent rounding of each share cannot guarantee that.
 */
export function splitExact(total: number, weights: number[], unit = 1000): number[] {
  if (weights.length === 0) return [];
  const weightSum = sum(weights);
  const safe = weightSum > 0 ? weights : weights.map(() => 1);
  const safeSum = weightSum > 0 ? weightSum : weights.length;
  const units = Math.floor(total / unit);
  const exact = safe.map((w) => (units * w) / safeSum);
  const shares = exact.map(Math.floor);
  const order = exact
    .map((value, index) => ({ index, remainder: value - shares[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  let left = units - sum(shares);
  for (const { index } of order) {
    if (left <= 0) break;
    shares[index] += 1;
    left -= 1;
  }
  const parts = shares.map((s) => s * unit);
  parts[order[0].index] += total - units * unit;
  return parts;
}

function pickStakeholder(
  db: SeedDB,
  roles: string[],
  businessUnitId?: string,
): Stakeholder {
  for (const role of roles) {
    const inUnit = db.stakeholders.find(
      (s) => s.role === role && (!businessUnitId || s.businessUnitId === businessUnitId),
    );
    if (inUnit) return inUnit;
  }
  for (const role of roles) {
    const anyone = db.stakeholders.find((s) => s.role === role);
    if (anyone) return anyone;
  }
  return db.stakeholders[0];
}

export function buildFocusAreas(db: SeedDB): FocusArea[] {
  return db.strategies.slice(0, MAX_FOCUS_AREAS).map((strategy, index) => ({
    id: `FOC-${String(index + 1).padStart(3, '0')}`,
    name: strategy.title.replace(/^FY\d+\s+/, ''),
    description: strategy.objectives[0] ?? strategy.title,
    strategyId: strategy.id,
    ...(strategy.planBrandId ? { planBrandId: strategy.planBrandId } : {}),
    ...(strategy.planRegionId ? { planRegionId: strategy.planRegionId } : {}),
  }));
}

export function buildCascade(db: SeedDB): CascadeNode[] {
  const budgetByUnit = new Map<string, number>();
  for (const budget of db.budgets) {
    budgetByUnit.set(
      budget.businessUnitId,
      (budgetByUnit.get(budget.businessUnitId) ?? 0) + budget.amountPlanned,
    );
  }
  const planned = sum([...budgetByUnit.values()]);
  const companyTarget =
    Math.round(planned / MARKETING_SHARE_OF_REVENUE / 100_000) * 100_000;

  const root: CascadeNode = {
    id: 'CAS-ROOT',
    parentId: null,
    level: 'company',
    label: db.org.name,
    target: companyTarget,
    committed: 0,
    ownerStakeholderId: pickStakeholder(db, ['CMO']).id,
  };
  const nodes: CascadeNode[] = [root];

  const unitTargets = splitExact(
    companyTarget,
    db.businessUnits.map((unit) => budgetByUnit.get(unit.id) ?? 0),
  );

  db.businessUnits.forEach((unit, unitIndex) => {
    const unitId = `CAS-${unit.id}`;
    nodes.push({
      id: unitId,
      parentId: root.id,
      level: 'business-unit',
      label: unit.name,
      refId: unit.id,
      target: unitTargets[unitIndex],
      committed: 0,
      ownerStakeholderId: pickStakeholder(db, ['Executive', 'CMO'], unit.id).id,
    });

    const unitCampaigns = db.campaigns.filter((c) => c.businessUnitId === unit.id);
    const brandWeights = new Map<string, number>();
    for (const campaign of unitCampaigns) {
      brandWeights.set(
        campaign.brandId,
        (brandWeights.get(campaign.brandId) ?? 0) + Math.max(campaign.budgetAllocation, 1),
      );
    }
    if (brandWeights.size === 0) brandWeights.set(db.brands[0].id, 1);
    const brandIds = [...brandWeights.keys()].sort();
    const brandTargets = splitExact(
      unitTargets[unitIndex],
      brandIds.map((id) => brandWeights.get(id) ?? 0),
    );

    brandIds.forEach((brandId, brandIndex) => {
      const brand = db.brands.find((b) => b.id === brandId);
      const brandNodeId = `${unitId}-${brandId}`;
      nodes.push({
        id: brandNodeId,
        parentId: unitId,
        level: 'brand',
        label: brand?.name ?? brandId,
        refId: brandId,
        target: brandTargets[brandIndex],
        committed: 0,
        ownerStakeholderId: pickStakeholder(db, ['Brand Manager', 'CMO'], unit.id).id,
      });

      const brandCampaigns = unitCampaigns.filter((c) => c.brandId === brandId);
      const regionWeights = new Map<string, number>();
      for (const campaign of brandCampaigns) {
        const share = Math.max(campaign.budgetAllocation, 1) / Math.max(campaign.regionIds.length, 1);
        for (const regionId of campaign.regionIds) {
          regionWeights.set(regionId, (regionWeights.get(regionId) ?? 0) + share);
        }
      }
      if (regionWeights.size === 0) regionWeights.set(db.regions[0].id, 1);
      const regionIds = [...regionWeights.keys()].sort();
      const regionTargets = splitExact(
        brandTargets[brandIndex],
        regionIds.map((id) => regionWeights.get(id) ?? 0),
      );

      regionIds.forEach((regionId, regionIndex) => {
        const region = db.regions.find((r) => r.id === regionId);
        const regionNodeId = `${brandNodeId}-${regionId}`;
        nodes.push({
          id: regionNodeId,
          parentId: brandNodeId,
          level: 'region',
          label: region?.name ?? regionId,
          refId: regionId,
          target: regionTargets[regionIndex],
          committed: 0,
          ownerStakeholderId: pickStakeholder(db, ['Campaign Manager', 'CMO'], unit.id).id,
        });

        const channelWeights = new Map<string, number>();
        const inRegion = brandCampaigns.filter((c) => c.regionIds.includes(regionId));
        for (const activity of db.campaignActivities) {
          if (!inRegion.some((c) => c.id === activity.campaignId)) continue;
          channelWeights.set(
            activity.channelId,
            (channelWeights.get(activity.channelId) ?? 0) + Math.max(activity.spendAllocated, 1),
          );
        }
        if (channelWeights.size === 0) {
          channelWeights.set(db.channels[0].id, 1);
          channelWeights.set(db.channels[1].id, 1);
        }
        const channelIds = [...channelWeights.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], DEFAULT_LOCALE))
          .slice(0, 3)
          .map(([id]) => id)
          .sort();
        const channelTargets = splitExact(
          regionTargets[regionIndex],
          channelIds.map((id) => channelWeights.get(id) ?? 0),
        );

        channelIds.forEach((channelId, channelIndex) => {
          const channel = db.channels.find((c) => c.id === channelId);
          const leafId = `${regionNodeId}-${channelId}`;
          const target = channelTargets[channelIndex];
          nodes.push({
            id: leafId,
            parentId: regionNodeId,
            level: 'channel',
            label: channel?.name ?? channelId,
            refId: channelId,
            target,
            committed: Math.round((target * (0.86 + 0.2 * stableFraction(leafId))) / 1000) * 1000,
            ownerStakeholderId: pickStakeholder(db, ['Campaign Manager', 'CMO'], unit.id).id,
          });
        });
      });
    });
  });

  return nodes;
}

/** The node set with targets, owners and committed values rolled up. */
export function resolveCascade(
  nodes: CascadeNode[],
  overrides: ReadonlyMap<string, number> = new Map(),
  owners: ReadonlyMap<string, string> = new Map(),
): CascadeNode[] {
  const children = new Map<string, CascadeNode[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }

  const effective = (node: CascadeNode): number => {
    const override = overrides.get(node.id);
    if (override !== undefined) return override;
    const kids = children.get(node.id);
    return kids ? sum(kids.map(effective)) : node.target;
  };

  const targets = new Map<string, number>();
  const assign = (node: CascadeNode, target: number): void => {
    targets.set(node.id, target);
    const kids = children.get(node.id);
    if (!kids) return;
    const weights = kids.map(effective);
    const shares = sum(weights) === target ? weights : splitExact(target, weights);
    kids.forEach((kid, index) => assign(kid, shares[index]));
  };

  const committedOf = (node: CascadeNode): number => {
    const kids = children.get(node.id);
    return kids ? sum(kids.map(committedOf)) : node.committed;
  };

  const root = nodes.find((n) => n.parentId === null);
  if (root) assign(root, effective(root));

  return nodes.map((node) => ({
    ...node,
    target: targets.get(node.id) ?? node.target,
    committed: committedOf(node),
    ownerStakeholderId: owners.get(node.id) ?? node.ownerStakeholderId,
  }));
}

/** Percent the committed value sits below target; negative when above it. */
export function gapPct(target: number, committed: number): number {
  return target > 0 ? ((target - committed) / target) * 100 : 0;
}

/** FR-1.1.02: red when committed is more than the threshold below target. */
export function isGapBreached(
  target: number,
  committed: number,
  thresholdPct: number,
): boolean {
  return gapPct(target, committed) > thresholdPct;
}

/** X8 hook for FR-1.1.06: what a target implies for the marketing budget. */
export function budgetNeed(target: number): number {
  return Math.round(target * MARKETING_SHARE_OF_REVENUE);
}

/** The measures of a dictionary (the pack's, or the shared one) that apply to a business model. */
export function kpisApplicableTo(
  model: BusinessModel,
  dictionary: readonly KpiDefinition[] = KPI_DEFINITIONS,
): KpiDefinition[] {
  return dictionary.filter(
    (k) => model === 'mixed' || k.applies === 'both' || k.applies === model,
  );
}

const QUARTER_ORDINALS = ['first', 'second', 'third', 'fourth'] as const;

/** "second" for any date from April to June. */
const quarterOrdinal = (iso: string): string => QUARTER_ORDINALS[Math.floor((Number(iso.slice(5, 7)) - 1) / 3)];

/** How many points a goal's trend line carries. */
const TREND_POINTS = 6;

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** A strategy's measure as its goals read it. */
export interface StrategyMeasure {
  kpi: KpiDefinition;
  /** The seed KPI's own target. */
  target: number;
  /** Oldest first, period to date; the last point is the current value. */
  trend: number[];
}

/**
 * STRAT-005. The dictionary measure a strategy is set on: the first of its seed
 * KPIs that the pack maps to one (`seedMeasures`) and that has results, or null.
 * The value is the period to date, the mean of the weekly results for a
 * percentage and their sum otherwise, so a strategy KPI measured monthly reads
 * the same Aug-Oct figure its objective states.
 */
export function strategyMeasure(
  db: SeedDB,
  strategyId: string,
  dictionary: readonly KpiDefinition[],
  seedMeasures: Readonly<Record<string, string>>,
): StrategyMeasure | null {
  const strategy = db.strategies.find((s) => s.id === strategyId);
  for (const seedKpiId of strategy?.kpiIds ?? []) {
    const kpi = dictionary.find((k) => k.id === seedMeasures[seedKpiId]);
    const seedKpi = db.kpis.find((k) => k.id === seedKpiId);
    if (!kpi || !seedKpi) continue;
    const values = db.metricResults
      .filter((m) => m.kpiId === seedKpiId)
      .sort((a, b) => a.period.localeCompare(b.period, DEFAULT_LOCALE))
      .map((m) => m.value);
    if (values.length === 0) continue;
    let sum = 0;
    const toDate = values.map((value, index) => {
      sum += value;
      return kpi.format === 'percent' ? sum / (index + 1) : sum;
    });
    return { kpi, target: seedKpi.target, trend: toDate.slice(-TREND_POINTS).map(round2) };
  }
  return null;
}

export function buildGoals(
  db: SeedDB,
  focusAreas: FocusArea[],
  modelOfBrand: (brandId: string) => BusinessModel,
  dictionary: readonly KpiDefinition[] = KPI_DEFINITIONS,
  seedMeasures: Readonly<Record<string, string>> = {},
): Goal[] {
  const goals: Goal[] = [];
  for (const focus of focusAreas) {
    const strategy = db.strategies.find((s) => s.id === focus.strategyId);
    if (!strategy) continue;
    const unitCampaign = db.campaigns.find((c) => c.businessUnitId === strategy.businessUnitId);
    const model = unitCampaign ? modelOfBrand(unitCampaign.brandId) : 'mixed';
    const metrics = kpisApplicableTo(model, dictionary);
    /* STRAT-005: a strategy with a measured seed KPI sets its goals on that measure. */
    const measured = strategyMeasure(db, strategy.id, dictionary, seedMeasures);
    strategy.objectives.slice(0, 2).forEach((objective, index) => {
      const id = `GOL-${String(goals.length + 1).padStart(3, '0')}`;
      let kpi: KpiDefinition;
      let target: number;
      let trend: number[];
      let onCourse: boolean;
      if (measured) {
        ({ kpi, target, trend } = measured);
        const current = trend[trend.length - 1];
        onCourse = kpi.direction === 'up' ? current >= target : current <= target;
      } else {
        kpi = metrics[(goals.length + index) % metrics.length];
        target = kpi.sampleTarget;
        const attainment = 0.62 + 0.44 * stableFraction(id);
        const current =
          kpi.direction === 'up'
            ? kpi.sampleTarget * attainment
            : kpi.sampleTarget * (2 - attainment);
        trend = [0.55, 0.66, 0.76, 0.84, 0.93, 1].map((step) => round2(current * step));
        onCourse = attainment >= 0.9;
      }
      goals.push({
        id,
        title: objective,
        ownerStakeholderId: pickStakeholder(
          db,
          ['Campaign Manager', 'Brand Manager', 'CMO'],
          strategy.businessUnitId,
        ).id,
        kpiId: kpi.id,
        targetValue: target,
        currentValue: trend[trend.length - 1],
        /* Goals run for the fiscal year, which is the calendar year. */
        startDate: demoYearDate(1, 1),
        endDate: demoYearDate(12, 31),
        focusAreaId: focus.id,
        status: 'Active',
        commentary: onCourse
          ? 'On course for the full-year target.'
          : 'Behind plan at the half; recovery depends on second-half activity.',
        trend,
        history: [
          { at: demoYearDate(1, 5), decision: 'Created', note: 'Set in the annual plan.', actor: 'CMO' },
        ],
      });
    });
  }
  const last = goals[goals.length - 1];
  if (last) {
    last.status = 'Retired';
    last.history = [
      ...last.history,
      {
        /* The review of the quarter just closed, on the second day of this one. */
        at: daysAfter(demoQuarterStart(0), 1),
        decision: 'Retire',
        note: `Superseded at the ${quarterOrdinal(demoQuarterStart(-1))}-quarter review.`,
        actor: 'CMO',
      },
    ];
  }
  return goals;
}

const OUTPUT_TYPES: Record<BusinessModel, string[]> = {
  B2B: ['ABM programme', 'Event', 'Sales enablement'],
  B2C: ['Promotion', 'Retail activation', 'Loyalty offer'],
  mixed: ['Campaign', 'Content series', 'Event'],
};

const CHANNEL_KINDS = ['email', 'social', 'web', 'event'];
const STATUS_ROTATION: IntakeRequest['status'][] = ['Submitted', 'Approved', 'Draft', 'Submitted'];

/** A register reference such as CL-2026-013, RD-2026-001 or SI-2026-002. */
const REFERENCE = /\b[A-Z]{2}-\d{4}-\d{3}\b/g;

/**
 * PLAN-003. The goal a seeded request is linked to: one of its own brand's goals, in its own
 * market where the brand has one there, preferring a goal that cites the same register
 * reference as the idea. A pack whose strategies name no brand keeps the rotation.
 */
export function goalForIdea(
  idea: Pick<Idea, 'brandId' | 'regionId' | 'title' | 'description'>,
  active: readonly Goal[],
  focusAreas: readonly FocusArea[],
  index: number,
): Goal {
  const focusOf = (goal: Goal) => focusAreas.find((f) => f.id === goal.focusAreaId);
  const ofBrand = active.filter((g) => focusOf(g)?.planBrandId === idea.brandId);
  if (ofBrand.length === 0) return active[index % active.length];
  const inMarket = ofBrand.filter((g) => focusOf(g)?.planRegionId === idea.regionId);
  const pool = inMarket.length > 0 ? inMarket : ofBrand;
  const cited = new Set(`${idea.title} ${idea.description}`.match(REFERENCE) ?? []);
  /* STRAT-006: a goal's register reference may sit in its source rather than its title. */
  const refsOf = (g: Goal) => `${g.title} ${g.source ?? ''}`.match(REFERENCE) ?? [];
  return pool.find((g) => refsOf(g).some((ref) => cited.has(ref))) ?? pool[index % pool.length];
}

export function buildIntakeRequests(
  db: SeedDB,
  goals: Goal[],
  modelOfBrand: (brandId: string) => BusinessModel,
  focusAreas: readonly FocusArea[] = [],
): IntakeRequest[] {
  const active = goals.filter((g) => g.status === 'Active');
  return db.ideas.slice(0, 10).map((idea, index) => {
    const id = `REQ-${String(index + 1).padStart(3, '0')}`;
    const goal = goalForIdea(idea, active, focusAreas, index);
    const model = modelOfBrand(idea.brandId);
    const score = (criterion: string): number =>
      3 + Math.floor(stableFraction(`${id}-${criterion}`) * 7);
    return {
      id,
      name: idea.title,
      ideaId: idea.id,
      goalId: goal.id,
      focusAreaId: goal.focusAreaId,
      outputType: OUTPUT_TYPES[model][index % OUTPUT_TYPES[model].length],
      requestedBudget: 20_000 + Math.round(stableFraction(`${id}-budget`) * 16) * 10_000,
      ownerStakeholderId: pickStakeholder(
        db,
        ['Campaign Manager', 'Content Manager', 'CMO'],
        idea.businessUnitId,
      ).id,
      /* The 15th of one of the next four months. */
      requiredBy: demoMonthDay(1 + (index % 4), 15),
      brandId: idea.brandId,
      status: STATUS_ROTATION[index % STATUS_ROTATION.length],
      scores: {
        goalFit: score('goalFit'),
        reach: score('reach'),
        cost: score('cost'),
        risk: score('risk'),
        dependency: score('dependency'),
      },
      attachments: [],
      channelKind: CHANNEL_KINDS[index % CHANNEL_KINDS.length],
      locked: false,
    };
  });
}

/* ------------------------------------------------------------------ */
/* FR-1.1.01 target import                                             */
/* ------------------------------------------------------------------ */

export const TARGET_CSV_COLUMNS = ['brand_code', 'metric', 'period', 'target'] as const;

export interface TargetImportRow {
  /** 1-based, counting the header as row 1, so it matches a spreadsheet. */
  row: number;
  values: Record<(typeof TARGET_CSV_COLUMNS)[number], string>;
  error?: string;
}

export interface TargetImportResult {
  /** Set when the file as a whole cannot be read. */
  fileError?: string;
  rows: TargetImportRow[];
}

/**
 * The live plan year as a period label, "FY2026". Goals and the cascade run on the
 * fiscal year, which is the calendar year of the demo clock.
 */
export function livePlanYear(today: string = DEMO_TODAY): string {
  return `FY${today.slice(0, 4)}`;
}

/**
 * Reads a target file into rows, each either ready or carrying the reason it is not
 * imported. Revenue rows overwrite the live cascade, so a row for any period other than
 * the live plan year is refused rather than stored for later.
 */
export function parseTargetCsv(
  text: string,
  validBrandCodes: string[],
  planYear: string = livePlanYear(),
): TargetImportResult {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return { fileError: 'The file is empty.', rows: [] };

  const header = lines[0].split(',').map((cell) => cell.trim().toLowerCase());
  const missing = TARGET_CSV_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    return { fileError: `Missing column: ${missing.join(', ')}.`, rows: [] };
  }

  const rows = lines.slice(1).map((line, index): TargetImportRow => {
    const cells = line.split(',').map((cell) => cell.trim());
    const read = (column: (typeof TARGET_CSV_COLUMNS)[number]): string =>
      cells[header.indexOf(column)] ?? '';
    const values = {
      brand_code: read('brand_code'),
      metric: read('metric').toLowerCase(),
      period: read('period').toUpperCase(),
      target: read('target'),
    };
    const row = index + 2;
    if (!validBrandCodes.includes(values.brand_code)) {
      return {
        row,
        values,
        error: `Row ${row}: unknown brand code "${values.brand_code}". Valid codes: ${validBrandCodes.join(', ')}.`,
      };
    }
    if (!TARGET_METRICS.includes(values.metric as TargetMetric)) {
      return {
        row,
        values,
        error: `Row ${row}: unknown metric "${values.metric}". Valid metrics: ${TARGET_METRICS.join(', ')}.`,
      };
    }
    if (!values.period) return { row, values, error: `Row ${row}: period is missing.` };
    if (values.period !== planYear) {
      return {
        row,
        values,
        error: `Row ${row}: period ${values.period} is not the current plan year ${planYear}.`,
      };
    }
    const target = Number(values.target);
    if (!Number.isFinite(target) || target <= 0) {
      return { row, values, error: `Row ${row}: target must be a positive number.` };
    }
    return { row, values };
  });

  return { rows };
}

export function toFinanceTarget(row: TargetImportRow, id: string): FinanceTarget {
  return {
    id,
    brandId: row.values.brand_code,
    metric: row.values.metric as TargetMetric,
    period: row.values.period,
    target: Number(row.values.target),
  };
}

/* ------------------------------------------------------------------ */
/* Guards                                                              */
/* ------------------------------------------------------------------ */

/** FR-1.1.03. Field-level errors; an empty object means the goal can be saved. */
export function validateGoalDraft(
  draft: {
    title: string;
    ownerStakeholderId: string;
    kpiId: string;
    targetValue: number;
    startDate: string;
    endDate: string;
    focusAreaId: string;
  },
  /** The pack's dictionary: a goal is set only on a measure the pack offers. */
  dictionary: readonly KpiDefinition[] = KPI_DEFINITIONS,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.title.trim()) errors.title = 'Name the goal.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'A goal needs one owner.';
  if (!dictionary.some((k) => k.id === draft.kpiId)) {
    errors.kpiId = 'Choose a metric from the KPI dictionary.';
  }
  if (!(draft.targetValue > 0)) errors.targetValue = 'Enter a target above zero.';
  if (!draft.startDate) errors.startDate = 'Choose a start date.';
  if (!draft.endDate) errors.endDate = 'Choose an end date.';
  if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
    errors.endDate = 'The end date is before the start date.';
  }
  if (!draft.focusAreaId) errors.focusAreaId = 'Choose a focus area.';
  return errors;
}

/** FR-1.1.04. The open requests that stop a focus area from being removed. */
export function requestsBlockingFocusRemoval(
  focusAreaId: string,
  requests: IntakeRequest[],
): IntakeRequest[] {
  return requests.filter(
    (r) => r.focusAreaId === focusAreaId && (r.status === 'Submitted' || r.status === 'Approved'),
  );
}

/** FR-1.1.05. A retired goal cannot take new requests. */
export function linkableGoals(goals: Goal[]): Goal[] {
  return goals.filter((g) => g.status === 'Active');
}

/** Goal attainment as a fraction, honouring KPIs where lower is better. */
export function goalAttainment(goal: Goal, kpi: KpiDefinition | undefined): number {
  if (goal.targetValue <= 0) return 0;
  if (kpi?.direction === 'down') {
    return goal.currentValue > 0 ? goal.targetValue / goal.currentValue : 0;
  }
  return goal.currentValue / goal.targetValue;
}

export const UNLINKED_FOCUS_ID = 'FOC-UNLINKED';

/** The parts of a plan line that spend attribution reads. */
export interface PlanSpendLine {
  campaignId?: string;
  requestId?: string;
  actuals: Record<string, number>;
}

/**
 * FR-1.1.04. Share of spend by focus area, from M1.2 plan-line actuals when
 * they are supplied and from committed campaign budgets otherwise.
 *
 * Spend with no focus area stays visible: every request must link to one, so an
 * unlinked line is a finding, not something to fold into the others.
 */
export function spendByFocusArea(
  db: Pick<SeedDB, 'campaigns'>,
  focusAreas: FocusArea[],
  planLines: PlanSpendLine[] = [],
  requests: Pick<IntakeRequest, 'id' | 'focusAreaId'>[] = [],
): { focusAreaId: string; name: string; spend: number; share: number }[] {
  const focusOfStrategy = (strategyId?: string): string | undefined =>
    focusAreas.find((f) => f.strategyId !== undefined && f.strategyId === strategyId)?.id;

  const spendOf = new Map<string, number>();
  const add = (focusId: string | undefined, amount: number): void => {
    const key = focusId ?? UNLINKED_FOCUS_ID;
    spendOf.set(key, (spendOf.get(key) ?? 0) + amount);
  };

  if (planLines.length > 0) {
    for (const line of planLines) {
      const campaign = db.campaigns.find((c) => c.id === line.campaignId);
      const focusId = campaign
        ? focusOfStrategy(campaign.strategyId)
        : requests.find((r) => r.id === line.requestId)?.focusAreaId;
      add(focusId, sum(Object.values(line.actuals)));
    }
  } else {
    for (const campaign of db.campaigns) {
      add(focusOfStrategy(campaign.strategyId), campaign.budgetAllocation);
    }
  }

  const rows = focusAreas.map((focus) => ({
    focusAreaId: focus.id,
    name: focus.name,
    spend: spendOf.get(focus.id) ?? 0,
  }));
  const unlinked = spendOf.get(UNLINKED_FOCUS_ID) ?? 0;
  const all =
    unlinked > 0
      ? [...rows, { focusAreaId: UNLINKED_FOCUS_ID, name: 'Not linked to a focus area', spend: unlinked }]
      : rows;
  const total = sum(all.map((r) => r.spend));
  return all.map((r) => ({ ...r, share: total > 0 ? r.spend / total : 0 }));
}
