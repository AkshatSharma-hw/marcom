/**
 * The learning loop's shared records: programs (M9.2), tests (M8.2), decisions
 * (M9.2) and stop records (M9.3), plus the statistics all of them read.
 *
 * These four modules point at each other: a completed test links to a decision,
 * a stop decision needs a stop record before the program closes, and the
 * scorecard (M8.3) labels a number "tested" when a test stands behind it. One
 * seed here keeps those links real on every pack. Each module's own file adds
 * its rules and any records nothing else reads.
 *
 * The seeded states are deliberate, so every acceptance check has something to
 * show on first load:
 *   program 1   complete, significant test with NO decision (review agenda)
 *   program 2   complete test with a Scale decision
 *   program 3   Fix decision past its follow-up date with no outcome (overdue)
 *   program 4   Stop decision with a stop record, program closed
 *   program 5   Stop decision with NO stop record, so it cannot close yet
 *   last        Draft with no criteria, so it cannot be activated
 */

import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import type { Campaign, CampaignType, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { businessModelOf, getEnterpriseDB, kpisForBrand } from './index';
import { stableFraction } from './strategy';
import type { EnterpriseDB, MeasureUnit } from './types';

/** Fixed so a module can read another module's live records. */
export const LOOP_COLLECTIONS = {
  programs: 'programs.register',
  decisions: 'programs.decisions',
  tests: 'experiments.tests',
  stopRecords: 'learning.stopRecords',
} as const;

/** FR-8.1.06. Every number published to the scorecard carries one. */
export type ConfidenceLabel = 'Tested' | 'Modelled' | 'Judgement';

export type DecisionKind = 'Scale' | 'Fix' | 'Stop';
export type ProgramStatus = 'Draft' | 'Active' | 'Closed';
export type TestStatus = 'Planned' | 'Running' | 'Complete' | 'Stopped';
export type TestDesign = 'A/B' | 'Holdout' | 'Geo';

export interface ProgramCriterion {
  id: string;
  /** KpiDefinition id */
  kpiId: string;
  target: number;
  /** Null until a result exists. */
  actual: number | null;
  confidence: ConfidenceLabel;
  /** ISO date of the figure behind `actual`. */
  sourceDate: string;
}

export interface Program {
  id: string;
  name: string;
  brandId: string;
  businessUnitId: string;
  ownerStakeholderId: string;
  campaignIds: string[];
  budget: number;
  /** ISO date; empty until set. */
  reviewDate: string;
  status: ProgramStatus;
  criteria: ProgramCriterion[];
  /** Report R34. Who registered it in the app; seeded programs carry none. */
  registeredByStakeholderId?: string;
  /** Report R34. The owner's request to go live, which the CMO decides. */
  activation?: ProgramActivation;
}

/** Report R34. A program goes live on the CMO's approval, never on its owner's click alone. */
export interface ProgramActivation {
  state: 'Waiting' | 'Approved' | 'Changes requested' | 'Rejected';
  requestedByStakeholderId: string;
  requestedAt: string;
  decidedByStakeholderId?: string;
  decidedAt?: string;
  note?: string;
}

export interface TestArm {
  exposed: number;
  conversions: number;
}

export interface LoopTest {
  id: string;
  name: string;
  hypothesis: string;
  design: TestDesign;
  /** SC-07: holdouts are per account for B2B, per individual for B2C. */
  unit: MeasureUnit;
  /** KpiDefinition id */
  primaryKpiId: string;
  baselineRatePct: number;
  /** Relative effect the test is sized to detect, in percent. */
  minimumDetectableEffectPct: number;
  /** Planned sample per arm. */
  sampleSizePerArm: number;
  /** Share of the sample in treatment, in percent. */
  treatmentSplitPct: number;
  /** ISO dates */
  startDate: string;
  endDate: string;
  status: TestStatus;
  ownerStakeholderId: string;
  programId: string;
  campaignId?: string;
  brandId: string;
  /** Test reserve this test draws on (X8). */
  reserveAmount: number;
  control: TestArm;
  treatment: TestArm;
  stopReason?: string;
  /** Required to launch below the calculated minimum sample (FR-8.2.01). */
  overrideReason?: string;
  /** Set when an early stop is approved; reveals the estimate (FR-8.2.03). */
  earlyStopApprovedBy?: string;
  decisionId?: string;
}

export interface ProgramDecision {
  id: string;
  programId: string;
  testId?: string;
  decision: DecisionKind;
  reason: string;
  /** An in-app path to the evidence. */
  evidenceLink: string;
  /** ISO date */
  decidedOn: string;
  ownerStakeholderId: string;
  /** Required for a Fix decision (FR-9.2.03). */
  testWindow?: { startDate: string; endDate: string };
  /** ISO date the outcome is due back. */
  nextReviewDate: string;
  /** Empty until the next review records what happened. */
  outcome?: string;
}

export interface StopRecord {
  id: string;
  programId: string;
  decisionId: string;
  reason: string;
  evidence: string;
  decisionOwnerStakeholderId: string;
  budgetReleased: number;
  /** ISO date */
  recordedOn: string;
}

export interface LoopSeed {
  programs: Program[];
  tests: LoopTest[];
  decisions: ProgramDecision[];
  stopRecords: StopRecord[];
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

/** Abramowitz and Stegun 7.1.26. Accurate to about 1.5e-7. */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return sign * (1 - poly * Math.exp(-x * x));
}

export const SIGNIFICANCE_ALPHA = 0.05;
const Z_95 = 1.959964;
const Z_POWER_80 = 0.841621;

export interface TestResult {
  controlRatePct: number;
  treatmentRatePct: number;
  /** Relative lift of treatment over control, in percent. */
  liftPct: number;
  /** 95 percent interval on the relative lift, in percent. */
  ciLowPct: number;
  ciHighPct: number;
  pValue: number;
  significant: boolean;
}

/** Two-proportion z test. Null until both arms have exposure. */
export function testResult(test: Pick<LoopTest, 'control' | 'treatment'>): TestResult | null {
  const { control, treatment } = test;
  if (control.exposed <= 0 || treatment.exposed <= 0 || control.conversions <= 0) return null;
  const p1 = control.conversions / control.exposed;
  const p2 = treatment.conversions / treatment.exposed;
  const pooled =
    (control.conversions + treatment.conversions) / (control.exposed + treatment.exposed);
  const pooledSe = Math.sqrt(pooled * (1 - pooled) * (1 / control.exposed + 1 / treatment.exposed));
  const z = pooledSe > 0 ? (p2 - p1) / pooledSe : 0;
  const pValue = 1 - erf(Math.abs(z) / Math.SQRT2);
  const se = Math.sqrt((p1 * (1 - p1)) / control.exposed + (p2 * (1 - p2)) / treatment.exposed);
  return {
    controlRatePct: p1 * 100,
    treatmentRatePct: p2 * 100,
    liftPct: ((p2 - p1) / p1) * 100,
    ciLowPct: ((p2 - p1 - Z_95 * se) / p1) * 100,
    ciHighPct: ((p2 - p1 + Z_95 * se) / p1) * 100,
    pValue,
    significant: pValue < SIGNIFICANCE_ALPHA,
  };
}

/** FR-8.2.01. Sample per arm for 80 percent power at 95 percent confidence. */
export function requiredSamplePerArm(baselineRatePct: number, mdePct: number): number {
  const p1 = baselineRatePct / 100;
  const p2 = p1 * (1 + mdePct / 100);
  if (p1 <= 0 || p1 >= 1 || p2 >= 1 || p1 === p2) return 0;
  const variance = p1 * (1 - p1) + p2 * (1 - p2);
  return Math.ceil(((Z_95 + Z_POWER_80) ** 2 * variance) / (p2 - p1) ** 2);
}

/**
 * FR-8.2.03. The estimate stays hidden until the planned end date or an
 * approved early stop, so nobody acts on a result part way through.
 */
export function effectVisible(
  test: Pick<LoopTest, 'status' | 'endDate' | 'earlyStopApprovedBy'>,
  today: string = TODAY,
): boolean {
  if (test.status === 'Complete') return true;
  if (test.earlyStopApprovedBy) return true;
  return test.status === 'Running' || test.status === 'Stopped' ? test.endDate <= today : false;
}

/**
 * FR-8.1.06. "Tested" only when a completed, significant test on this KPI and
 * brand stands behind the number; anything else is modelled at best.
 */
export function confidenceFor(
  kpiId: string,
  brandId: string,
  tests: LoopTest[],
): ConfidenceLabel {
  const tested = tests.some(
    (t) =>
      t.status === 'Complete' &&
      t.primaryKpiId === kpiId &&
      t.brandId === brandId &&
      testResult(t)?.significant === true,
  );
  return tested ? 'Tested' : 'Modelled';
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const TYPE_LABEL: Record<CampaignType, string> = {
  'product-launch': 'launch programme',
  seasonal: 'seasonal programme',
  'always-on': 'always-on programme',
  'thought-leadership': 'thought leadership programme',
  internal: 'internal programme',
};

const ELIGIBLE: Campaign['status'][] = ['Live', 'Paused', 'Completed', 'Approved', 'Planned'];
const MAX_PROGRAMS = 7;
/** Enough programs that every seeded state in the header has one to sit on. */
const MIN_PROGRAMS = 6;

function groupCampaigns(
  campaigns: Campaign[],
  keyOf: (campaign: Campaign) => string,
): Map<string, Campaign[]> {
  const groups = new Map<string, Campaign[]>();
  for (const campaign of campaigns) {
    const key = keyOf(campaign);
    groups.set(key, [...(groups.get(key) ?? []), campaign]);
  }
  return groups;
}

/** Roles that own a brand's budget, so they own its programs (PROG-004). */
const PROGRAM_OWNER_ROLES = ['Campaign Manager', 'Brand Manager'];

/**
 * PROG-004. A program is owned by its lead campaign's owner when that person holds a brand
 * budget role; otherwise (a PR Manager owning a US campaign) by the brand's Campaign Manager,
 * the one holding the fewest brands.
 */
export function programOwnerOf(lead: Pick<Campaign, 'brandId' | 'ownerStakeholderId'>, db: Pick<SeedDB, 'stakeholders'>): string {
  const owner = db.stakeholders.find((s) => s.id === lead.ownerStakeholderId);
  if (owner && PROGRAM_OWNER_ROLES.includes(owner.role)) return owner.id;
  const managers = db.stakeholders.filter((s) => s.role === 'Campaign Manager' && s.brandIds.includes(lead.brandId));
  const manager = managers.reduce<(typeof managers)[number] | undefined>((best, s) => (!best || s.brandIds.length < best.brandIds.length ? s : best), undefined);
  return manager?.id ?? lead.ownerStakeholderId;
}

function buildPrograms(db: SeedDB, edb: EnterpriseDB): Program[] {
  const eligible = db.campaigns.filter((c) => ELIGIBLE.includes(c.status));
  /* Smaller packs have too few brand and type pairs, so there a program is one
     campaign. */
  const byType = groupCampaigns(eligible, (c) => `${c.brandId}|${c.campaignType}`);
  const perCampaign = byType.size < MIN_PROGRAMS;
  const groups = perCampaign ? groupCampaigns(eligible, (c) => c.id) : byType;
  const ranked = [...groups.entries()]
    .map(([key, campaigns]) => ({
      key,
      campaigns,
      budget: campaigns.reduce((total, c) => total + c.budgetAllocation, 0),
    }))
    .sort((a, b) => b.budget - a.budget || a.key.localeCompare(b.key, DEFAULT_LOCALE))
    .slice(0, MAX_PROGRAMS);

  return ranked.map(({ campaigns, budget }, index) => {
    const lead = campaigns[0];
    const brand = db.brands.find((b) => b.id === lead.brandId);
    const id = `PRG-${String(index + 1).padStart(3, '0')}`;
    const isDraft = index === ranked.length - 1;
    const metrics = kpisForBrand(lead.brandId, edb).slice(0, 2);
    const criteria: ProgramCriterion[] = isDraft
      ? []
      : metrics.map((kpi, kpiIndex) => {
          const attainment = 0.72 + 0.42 * stableFraction(`${id}-${kpi.id}`);
          return {
            id: `${id}-CRT-${kpiIndex + 1}`,
            kpiId: kpi.id,
            target: kpi.sampleTarget,
            actual:
              Math.round(
                (kpi.direction === 'up' ? kpi.sampleTarget * attainment : kpi.sampleTarget / attainment) * 100,
              ) / 100,
            confidence: kpiIndex === 0 ? 'Modelled' : 'Judgement',
            /* One of the twelve days before today. */
            sourceDate: demoDate(Math.floor(stableFraction(`${id}-src-${kpiIndex}`) * 12) - 12),
          };
        });
    return {
      id,
      name: perCampaign ? `${lead.name} programme` : `${brand?.name ?? lead.brandId} ${TYPE_LABEL[lead.campaignType]}`,
      brandId: lead.brandId,
      businessUnitId: lead.businessUnitId,
      ownerStakeholderId: programOwnerOf(lead, db),
      campaignIds: campaigns.map((c) => c.id),
      budget,
      /* Upcoming: alternately within days and about a month out. */
      reviewDate: isDraft ? '' : demoDate(index % 2 === 0 ? 1 + index * 2 : 32 + index * 2),
      status: isDraft ? 'Draft' : 'Active',
      criteria,
    };
  });
}

interface TestPlan {
  status: TestStatus;
  /** Relative lift in the treatment arm; 0.15 is clearly significant here. */
  lift: number;
  startDate: string;
  endDate: string;
  /** Share of the planned sample reached so far. */
  progress: number;
  stopReason?: string;
}

/**
 * One test per program by position; a pack with fewer programs wraps round, so every pack shows every state.
 * Dates are days from today: the finished tests ended weeks ago, the running one straddles today.
 */
const TEST_PLANS: TestPlan[] = [
  { status: 'Complete', lift: 0.15, startDate: demoDate(-101), endDate: demoDate(-41), progress: 1 },
  { status: 'Complete', lift: 0.18, startDate: demoDate(-122), endDate: demoDate(-62), progress: 1 },
  { status: 'Running', lift: 0.12, startDate: demoDate(-24), endDate: demoDate(29), progress: 0.45 },
  { status: 'Complete', lift: 0.018, startDate: demoDate(-87), endDate: demoDate(-27), progress: 1 },
  {
    status: 'Stopped',
    lift: 0.02,
    startDate: demoDate(-59),
    endDate: demoDate(-6),
    progress: 0.6,
    stopReason: 'Creative withdrawn after a claim review, so the treatment could not run to the end.',
  },
  { status: 'Planned', lift: 0, startDate: demoDate(25), endDate: demoDate(78), progress: 0 },
];

const DESIGNS: TestDesign[] = ['A/B', 'Holdout', 'Geo'];
const SAMPLE_PER_ARM = 40_000;
const BASELINE_RATE_PCT = 4;

function buildTests(edb: EnterpriseDB, programs: Program[]): LoopTest[] {
  const active = programs.filter((p) => p.status !== 'Draft');
  return TEST_PLANS.map((plan, index): LoopTest => {
    const program = active[index % active.length];
    const id = `EXP-${String(index + 1).padStart(3, '0')}`;
    const kpiId = program.criteria[0]?.kpiId ?? edb.kpiDefinitions[0].id;
    const kpi = edb.kpiDefinitions.find((k) => k.id === kpiId);
    const model = businessModelOf(program.brandId, edb);
    /* The unit follows the KPI: a mixed brand can measure a metric per account. */
    const unit: MeasureUnit =
      model === 'B2B' ? 'account' : kpi?.units.includes('individual') ? 'individual' : (kpi?.units[0] ?? 'individual');
    /* Geo tests need individual reach, so anything counted per account runs a holdout. */
    const design = unit === 'account' && DESIGNS[index % 3] === 'Geo' ? 'Holdout' : DESIGNS[index % 3];
    const exposed = Math.round(SAMPLE_PER_ARM * plan.progress);
    const controlConversions = Math.round((exposed * BASELINE_RATE_PCT) / 100);
    return {
      id,
      name: `${program.name}: ${kpi?.name.toLowerCase() ?? 'lift'} test`,
      hypothesis: `A sharper message for ${program.name} will lift ${kpi?.name.toLowerCase() ?? 'the primary measure'} against the control.`,
      design,
      unit,
      primaryKpiId: kpiId,
      baselineRatePct: BASELINE_RATE_PCT,
      minimumDetectableEffectPct: 10,
      sampleSizePerArm: SAMPLE_PER_ARM,
      treatmentSplitPct: 50,
      startDate: plan.startDate,
      endDate: plan.endDate,
      status: plan.status,
      ownerStakeholderId: program.ownerStakeholderId,
      programId: program.id,
      campaignId: program.campaignIds[0],
      brandId: program.brandId,
      reserveAmount: Math.round((program.budget * 0.05) / 1000) * 1000,
      control: { exposed, conversions: controlConversions },
      treatment: { exposed, conversions: Math.round(controlConversions * (1 + plan.lift)) },
      stopReason: plan.stopReason,
    };
  });
}

function buildDecisions(
  programs: Program[],
  tests: LoopTest[],
  cmoId: string,
): { decisions: ProgramDecision[]; stopRecords: StopRecord[] } {
  const decisions: ProgramDecision[] = [];
  const stopRecords: StopRecord[] = [];
  const add = (
    programIndex: number,
    decision: DecisionKind,
    fields: Pick<ProgramDecision, 'reason' | 'decidedOn' | 'nextReviewDate'> &
      Partial<Pick<ProgramDecision, 'testWindow' | 'outcome'>>,
  ): ProgramDecision | undefined => {
    const program = programs[programIndex];
    if (!program || program.status === 'Draft') return undefined;
    const test = tests.find((t) => t.programId === program.id && t.status !== 'Planned');
    const record: ProgramDecision = {
      id: `DEC-${String(decisions.length + 1).padStart(3, '0')}`,
      programId: program.id,
      testId: test?.id,
      decision,
      evidenceLink: test ? `/experiments?test=${test.id}` : '/performance',
      ownerStakeholderId: cmoId,
      ...fields,
    };
    decisions.push(record);
    if (test) test.decisionId = record.id;
    return record;
  };

  add(1, 'Scale', {
    reason: 'The test beat its target with a significant lift, so the programme takes more budget.',
    decidedOn: demoDate(-52),
    nextReviewDate: demoDate(40),
  });
  add(2, 'Fix', {
    reason: 'Results are behind the criteria. The message changes and a new window tests the fix.',
    decidedOn: demoDate(-38),
    nextReviewDate: demoDate(-10),
    testWindow: { startDate: demoDate(-24), endDate: demoDate(29) },
  });
  const stopped = add(3, 'Stop', {
    reason: 'The test was inconclusive and the criteria were missed, so the budget goes back to the pool.',
    decidedOn: demoDate(-20),
    nextReviewDate: demoDate(53),
    outcome: 'Budget released to the central pool.',
  });
  add(4, 'Stop', {
    reason: 'The test could not finish and the programme no longer meets its criteria.',
    decidedOn: demoDate(-3),
    nextReviewDate: demoDate(81),
  });

  if (stopped) {
    const index = programs.findIndex((p) => p.id === stopped.programId);
    programs[index] = { ...programs[index], status: 'Closed' };
    stopRecords.push({
      id: 'STP-001',
      programId: stopped.programId,
      decisionId: stopped.id,
      reason: stopped.reason,
      evidence: stopped.evidenceLink,
      decisionOwnerStakeholderId: cmoId,
      budgetReleased: Math.round((programs[index].budget * 0.4) / 1000) * 1000,
      recordedOn: demoDate(-17),
    });
  }
  return { decisions, stopRecords };
}

const cache = new Map<DemoPackId, LoopSeed>();

export function getLoopSeed(pack: DemoPackId = activeDemoPackId()): LoopSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const programs = buildPrograms(db, edb);
  const tests = buildTests(edb, programs);
  const cmoId = db.stakeholders.find((s) => s.role === 'CMO')?.id ?? db.stakeholders[0].id;
  const { decisions, stopRecords } = buildDecisions(programs, tests, cmoId);
  const built: LoopSeed = { programs, tests, decisions, stopRecords };
  cache.set(pack, built);
  return built;
}

/** Every link in the loop against its pack. Empty means healthy. */
export function assertLoopLinks(seed: LoopSeed, db: SeedDB, edb: EnterpriseDB): string[] {
  const problems: string[] = [];
  const has = <T extends { id: string }>(rows: T[], id: string | undefined): boolean =>
    rows.some((row) => row.id === id);
  for (const program of seed.programs) {
    if (!has(db.brands, program.brandId)) problems.push(`${program.id} -> brand`);
    if (!has(db.stakeholders, program.ownerStakeholderId)) problems.push(`${program.id} -> owner`);
    for (const id of program.campaignIds) {
      if (!has(db.campaigns, id)) problems.push(`${program.id} -> campaign ${id}`);
    }
    for (const criterion of program.criteria) {
      if (!has(edb.kpiDefinitions, criterion.kpiId)) problems.push(`${criterion.id} -> kpi`);
    }
  }
  for (const test of seed.tests) {
    if (!has(seed.programs, test.programId)) problems.push(`${test.id} -> program`);
    if (!has(edb.kpiDefinitions, test.primaryKpiId)) problems.push(`${test.id} -> kpi`);
    if (test.decisionId && !has(seed.decisions, test.decisionId)) problems.push(`${test.id} -> decision`);
  }
  for (const decision of seed.decisions) {
    if (!has(seed.programs, decision.programId)) problems.push(`${decision.id} -> program`);
    if (decision.testId && !has(seed.tests, decision.testId)) problems.push(`${decision.id} -> test`);
  }
  for (const record of seed.stopRecords) {
    if (!has(seed.decisions, record.decisionId)) problems.push(`${record.id} -> decision`);
  }
  return problems;
}
