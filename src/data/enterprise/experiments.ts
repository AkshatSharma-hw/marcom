/**
 * M8.2 Incrementality and Experimentation: the rules behind /experiments.
 *
 * Tests themselves are shared records (`LoopTest` in loop.ts), and so is the
 * statistics. This module adds what only this page reads: the approvals on a
 * test, the extra brands on a cross-brand test, and the persona segments for
 * lift by segment. It has no randomness and no clock.
 *
 * One gate hides an estimate. `visibleResult` is the only function that may
 * turn a test into a lift figure, and every list, card and CSV builder here
 * goes through it. The live key measure is the two arms pooled, because a rate
 * per arm would give the effect away.
 */

import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import { getAccountsSeed } from './accounts';
import { businessModelOf, getEnterpriseDB, kpisForBrand } from './index';
import {
  effectVisible,
  getLoopSeed,
  requiredSamplePerArm,
  testResult,
  type LoopTest,
  type Program,
  type ProgramDecision,
  type TestArm,
  type TestDesign,
  type TestResult,
  type TestStatus,
} from './loop';
import { splitExact, stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, KpiDefinition, MeasureUnit } from './types';
import { scopeLabelOf } from './scopeLabel';
import { OWN_DECISION_REFUSAL, isOwnDecision, narrowestHolder, verdictNoteProblem, type ReviewVerdict } from './orgApproval';

export const GOVERNANCE_COLLECTION = 'experiments.governance';

/** Stamp shown on the tiles. The exposure feed is seeded, not live. */
export const EXPOSURE_LAST_SYNC = `${TODAY}T06:00:00Z`;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's experimentation lead approves designs and early stops. */
export const EXPERIMENTATION_LEAD_ROLES: readonly AppRole[] = ['CMO'];
/** A test across brands sits above any one brand, so the CMO signs it off. */
export const ENTERPRISE_APPROVER_ROLES: readonly AppRole[] = ['CMO'];
/** The spec's finance approver. The CFO is the Executive role here. */
export const FINANCE_APPROVER_ROLES: readonly AppRole[] = ['Executive'];
/** The spec's channel owners, who run tests on the brands they hold. */
export const CHANNEL_OWNER_ROLES: readonly AppRole[] = [
  'Campaign Manager',
  'Content Manager',
  'Brand Manager',
];

export const ROLE_NOTE =
  'Roles here: the CMO acts as experimentation lead and enterprise approver, the Executive as finance, and Campaign, Content and Brand Managers as channel owners. There is no analyst role, so design review sits inside the design approval.';

const RUN_ROLES: readonly AppRole[] = [...EXPERIMENTATION_LEAD_ROLES, ...CHANNEL_OWNER_ROLES];

/** SC-04: a person with no right on one of the test's brands cannot run it. */
export function canRunTest(
  role: AppRole,
  stakeholderBrandIds: readonly string[],
  testBrandIds: readonly string[],
): boolean {
  if (!RUN_ROLES.includes(role)) return false;
  return testBrandIds.every((id) => stakeholderBrandIds.includes(id));
}

/** Roles above brand level see every test; the rest see their own brands. */
const ALL_BRAND_ROLES: readonly AppRole[] = ['CMO', 'Executive', 'Platform Admin'];

export function canSeeTest(
  role: AppRole,
  stakeholderBrandIds: readonly string[],
  testBrandIds: readonly string[],
): boolean {
  if (ALL_BRAND_ROLES.includes(role)) return true;
  return testBrandIds.some((id) => stakeholderBrandIds.includes(id));
}

/* ------------------------------------------------------------------ */
/* Governance records                                                  */
/* ------------------------------------------------------------------ */

export type ApprovalKind = 'design' | 'reserve' | 'enterprise';

export interface TestApproval {
  kind: ApprovalKind;
  approvedBy: string;
  role: AppRole;
  /** ISO date */
  approvedOn: string;
}

/** One per test; the id is the test id. */
export interface TestGovernance {
  id: string;
  /** Brands beyond `LoopTest.brandId`. Any entry makes it a cross-brand test. */
  additionalBrandIds: string[];
  approvals: TestApproval[];
  /** Report R38. Who designed the test in the app; they never approve its sign-offs. */
  createdByStakeholderId?: string;
  /** Report R39. Sign-offs sent back or rejected, with the reason, newest last. */
  returns?: TestApprovalReturn[];
}

/** Report R39. A sign-off that was not given: sent back for changes, or rejected. */
export interface TestApprovalReturn {
  kind: ApprovalKind;
  verdict: Exclude<ReviewVerdict, 'Approved'>;
  byStakeholderId: string;
  note: string;
  /** ISO date */
  on: string;
}

export const APPROVAL_LABELS: Record<ApprovalKind, { label: string; who: string; roles: readonly AppRole[] }> = {
  design: { label: 'Design approval', who: 'CMO, as experimentation lead', roles: EXPERIMENTATION_LEAD_ROLES },
  reserve: { label: 'Reserve approval', who: 'Executive, as finance', roles: FINANCE_APPROVER_ROLES },
  enterprise: { label: 'Enterprise approval', who: 'CMO, across brands', roles: ENTERPRISE_APPROVER_ROLES },
};

export function emptyGovernance(testId: string): TestGovernance {
  return { id: testId, additionalBrandIds: [], approvals: [] };
}

export function governanceFor(testId: string, records: readonly TestGovernance[]): TestGovernance {
  return records.find((g) => g.id === testId) ?? emptyGovernance(testId);
}

export function testBrandIds(test: Pick<LoopTest, 'brandId'>, governance: TestGovernance): string[] {
  return [test.brandId, ...governance.additionalBrandIds];
}

/** Scenario coverage: a test across brands needs enterprise approval. */
export function isCrossBrand(governance: Pick<TestGovernance, 'additionalBrandIds'>): boolean {
  return governance.additionalBrandIds.length > 0;
}

export function requiredApprovals(
  test: Pick<LoopTest, 'reserveAmount'>,
  governance: Pick<TestGovernance, 'additionalBrandIds'>,
): ApprovalKind[] {
  return [
    'design',
    ...(test.reserveAmount > 0 ? (['reserve'] as const) : []),
    ...(isCrossBrand(governance) ? (['enterprise'] as const) : []),
  ];
}

export function missingApprovals(
  test: Pick<LoopTest, 'reserveAmount'>,
  governance: TestGovernance,
): ApprovalKind[] {
  return requiredApprovals(test, governance).filter(
    (kind) => !governance.approvals.some((a) => a.kind === kind),
  );
}

export function canApprove(kind: ApprovalKind, role: AppRole): boolean {
  return APPROVAL_LABELS[kind].roles.includes(role);
}

/**
 * Report R38. Who a sign-off waits on, as the card says it. Where the CMO designed the test, its
 * design and enterprise sign-offs go up to the Chief Executive, so the card names them.
 */
export function approvalWaitingOn(kind: ApprovalKind, designerRole?: string): string {
  const leadDesigned = designerRole !== undefined && APPROVAL_LABELS[kind].roles.includes(designerRole as AppRole);
  return leadDesigned && kind !== 'reserve' ? 'Chief Executive, as the CMO designed this test' : APPROVAL_LABELS[kind].who;
}

/**
 * Report R38. Why this person cannot decide this sign-off, or null. The person who designed
 * or owns the test never signs it off, the CMO included: where the CMO designed it, the
 * design and enterprise sign-offs go up to the Chief Executive.
 */
export function testApprovalBlock(
  kind: ApprovalKind,
  test: Pick<LoopTest, 'ownerStakeholderId'>,
  governance: Pick<TestGovernance, 'createdByStakeholderId' | 'approvals'>,
  actor: { id: string; role: AppRole },
  designerRole?: string,
): string | null {
  if (governance.approvals.some((a) => a.kind === kind)) return `${APPROVAL_LABELS[kind].label} is already recorded.`;
  if (isOwnDecision(actor.id, test.ownerStakeholderId, governance.createdByStakeholderId)) return OWN_DECISION_REFUSAL;
  if (canApprove(kind, actor.role)) return null;
  const leadDesigned = designerRole !== undefined && APPROVAL_LABELS[kind].roles.includes(designerRole as AppRole);
  if (leadDesigned && kind !== 'reserve' && actor.role === 'Executive') return null;
  return `${APPROVAL_LABELS[kind].label} sits with the ${APPROVAL_LABELS[kind].who}.`;
}

/** Report R38, R39. Approve a sign-off, send it back or reject it with a reason. */
export function decideTestApproval(
  kind: ApprovalKind,
  verdict: ReviewVerdict,
  test: Pick<LoopTest, 'ownerStakeholderId'>,
  governance: TestGovernance,
  actor: { id: string; role: AppRole; name: string },
  note: string,
  designerRole?: string,
  today: string = TODAY,
): { ok: true; patch: Partial<TestGovernance> } | { ok: false; error: string } {
  const blocked = testApprovalBlock(kind, test, governance, actor, designerRole);
  if (blocked) return { ok: false, error: blocked };
  const problem = verdictNoteProblem(verdict, note);
  if (problem) return { ok: false, error: problem };
  if (verdict === 'Approved') {
    return { ok: true, patch: { approvals: withApproval(governance, { kind, role: actor.role, approvedBy: actor.name, approvedOn: today }) } };
  }
  const returned: TestApprovalReturn = { kind, verdict, byStakeholderId: actor.id, note: note.trim(), on: today };
  return { ok: true, patch: { returns: [...(governance.returns ?? []), returned] } };
}

/** Report R39. The latest send-back or rejection of a sign-off, when it is the last word on it. */
export const latestReturnOf = (governance: Pick<TestGovernance, 'returns'>, kind: ApprovalKind): TestApprovalReturn | undefined =>
  [...(governance.returns ?? [])].reverse().find((r) => r.kind === kind);

/** Replaces any earlier sign-off of the same kind. */
export function withApproval(governance: TestGovernance, approval: TestApproval): TestApproval[] {
  return [...governance.approvals.filter((a) => a.kind !== approval.kind), approval];
}

const MATERIAL_FIELDS = [
  'brandId',
  'primaryKpiId',
  'design',
  'unit',
  'baselineRatePct',
  'minimumDetectableEffectPct',
  'sampleSizePerArm',
  'treatmentSplitPct',
  'startDate',
  'endDate',
  'reserveAmount',
] as const satisfies readonly (keyof LoopTest)[];

/** An approval covers what was approved, so a changed design starts again. */
export function isMaterialEdit(
  before: LoopTest,
  beforeBrandIds: readonly string[],
  after: Pick<LoopTest, (typeof MATERIAL_FIELDS)[number]>,
  afterBrandIds: readonly string[],
): boolean {
  const sameBrands =
    beforeBrandIds.length === afterBrandIds.length && beforeBrandIds.every((id) => afterBrandIds.includes(id));
  return !sameBrands || MATERIAL_FIELDS.some((field) => before[field] !== after[field]);
}

/* ------------------------------------------------------------------ */
/* Design rules by business model                                      */
/* ------------------------------------------------------------------ */

export type DesignOptionId =
  | 'holdout-account'
  | 'ab-account'
  | 'holdout-individual'
  | 'holdout-household'
  | 'geo-individual'
  | 'ab-individual';

export interface DesignOption {
  id: DesignOptionId;
  design: TestDesign;
  unit: MeasureUnit;
  label: string;
  /** Business models this design is offered to. */
  models: readonly BusinessModel[];
}

/** Scenario coverage: B2B runs per account, B2C per individual and by geography. */
export const DESIGN_OPTIONS: readonly DesignOption[] = [
  { id: 'holdout-account', design: 'Holdout', unit: 'account', label: 'Account-level holdout', models: ['B2B', 'mixed'] },
  { id: 'ab-account', design: 'A/B', unit: 'account', label: 'Account-level A/B test', models: ['B2B', 'mixed'] },
  { id: 'holdout-individual', design: 'Holdout', unit: 'individual', label: 'Individual holdout', models: ['B2C', 'mixed'] },
  { id: 'holdout-household', design: 'Holdout', unit: 'household', label: 'Household holdout', models: ['B2C', 'mixed'] },
  { id: 'geo-individual', design: 'Geo', unit: 'individual', label: 'Geo holdout', models: ['B2C', 'mixed'] },
  { id: 'ab-individual', design: 'A/B', unit: 'individual', label: 'Individual A/B test', models: ['B2C', 'mixed'] },
];

export function designOptionOf(design: TestDesign, unit: MeasureUnit): DesignOption | undefined {
  return DESIGN_OPTIONS.find((o) => o.design === design && o.unit === unit);
}

export function designLabel(test: Pick<LoopTest, 'design' | 'unit'>): string {
  return designOptionOf(test.design, test.unit)?.label ?? `${test.design}, per ${test.unit}`;
}

/** What every brand on the test can run, narrowed to the measure's unit. */
export function designOptionsFor(models: readonly BusinessModel[], kpi?: KpiDefinition): DesignOption[] {
  return DESIGN_OPTIONS.filter(
    (option) =>
      models.every((model) => option.models.includes(model)) &&
      (!kpi || kpi.units.length === 0 || kpi.units.includes(option.unit)),
  );
}

export function designAllowed(model: BusinessModel, design: TestDesign, unit: MeasureUnit): boolean {
  return designOptionsFor([model]).some((o) => o.design === design && o.unit === unit);
}

/** SC-10 across a test: only measures that apply to every brand on it. */
export function kpisForBrands(brandIds: readonly string[], edb: EnterpriseDB): KpiDefinition[] {
  if (brandIds.length === 0) return [];
  const [first, ...rest] = brandIds;
  return kpisForBrand(first, edb).filter((kpi) =>
    rest.every((id) => kpisForBrand(id, edb).some((other) => other.id === kpi.id)),
  );
}

/* ------------------------------------------------------------------ */
/* Sample size                                                         */
/* ------------------------------------------------------------------ */

/**
 * FR-8.2.01. `requiredSamplePerArm` assumes equal arms. The planned sample is
 * the average of the two arms, and an uneven split loses power: the arms act
 * like two equal arms of their harmonic mean, which is `4s(1-s)` of the
 * average. So the minimum rises as the split moves off 50/50. Zero means the
 * inputs cannot be sized, never that no sample is needed.
 */
export function minimumSamplePerArm(
  baselineRatePct: number,
  minimumDetectableEffectPct: number,
  treatmentSplitPct: number,
): number {
  const share = treatmentSplitPct / 100;
  if (!(share > 0 && share < 1)) return 0;
  const required = requiredSamplePerArm(baselineRatePct, minimumDetectableEffectPct);
  if (!(required > 0)) return 0;
  return Math.ceil(required / (4 * share * (1 - share)));
}

type SampleFields = Pick<
  LoopTest,
  'baselineRatePct' | 'minimumDetectableEffectPct' | 'treatmentSplitPct' | 'sampleSizePerArm'
>;

export function calculatedMinimum(test: Omit<SampleFields, 'sampleSizePerArm'>): number {
  return minimumSamplePerArm(test.baselineRatePct, test.minimumDetectableEffectPct, test.treatmentSplitPct);
}

export function belowMinimum(test: SampleFields): boolean {
  return test.sampleSizePerArm < calculatedMinimum(test);
}

/** How the planned total divides between the arms. */
export function plannedArms(
  test: Pick<LoopTest, 'sampleSizePerArm' | 'treatmentSplitPct'>,
): { control: number; treatment: number } {
  const total = test.sampleSizePerArm * 2;
  const treatment = Math.round((total * test.treatmentSplitPct) / 100);
  return { control: total - treatment, treatment };
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;
const isoMs = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

export function addDays(iso: string, days: number): string {
  return new Date(isoMs(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((isoMs(to) - isoMs(from)) / DAY_MS);
}

/* ------------------------------------------------------------------ */
/* The design form                                                     */
/* ------------------------------------------------------------------ */

/** Numbers stay as typed text, so a failed save keeps what was entered. */
export interface TestDraft {
  name: string;
  hypothesis: string;
  brandId: string;
  additionalBrandIds: string[];
  programId: string;
  campaignId: string;
  primaryKpiId: string;
  designOptionId: string;
  baselineRatePct: string;
  minimumDetectableEffectPct: string;
  sampleSizePerArm: string;
  treatmentSplitPct: string;
  startDate: string;
  durationDays: string;
  ownerStakeholderId: string;
  reserveAmount: string;
}

export type DraftErrors = Partial<Record<keyof TestDraft, string>>;

export const DEFAULT_BASELINE_RATE_PCT = 4;
export const DEFAULT_MDE_PCT = 10;
export const DEFAULT_DURATION_DAYS = 56;
export const MIN_SPLIT_PCT = 5;
export const MAX_SPLIT_PCT = 95;

export function emptyDraft(brandId: string, today: string = TODAY): TestDraft {
  return {
    name: '',
    hypothesis: '',
    brandId,
    additionalBrandIds: [],
    programId: '',
    campaignId: '',
    primaryKpiId: '',
    designOptionId: '',
    baselineRatePct: String(DEFAULT_BASELINE_RATE_PCT),
    minimumDetectableEffectPct: String(DEFAULT_MDE_PCT),
    sampleSizePerArm: String(minimumSamplePerArm(DEFAULT_BASELINE_RATE_PCT, DEFAULT_MDE_PCT, 50)),
    treatmentSplitPct: '50',
    startDate: addDays(today, 7),
    durationDays: String(DEFAULT_DURATION_DAYS),
    ownerStakeholderId: '',
    reserveAmount: '0',
  };
}

export function draftFromTest(test: LoopTest, governance: TestGovernance): TestDraft {
  return {
    name: test.name,
    hypothesis: test.hypothesis,
    brandId: test.brandId,
    additionalBrandIds: governance.additionalBrandIds,
    programId: test.programId,
    campaignId: test.campaignId ?? '',
    primaryKpiId: test.primaryKpiId,
    designOptionId: designOptionOf(test.design, test.unit)?.id ?? '',
    baselineRatePct: String(test.baselineRatePct),
    minimumDetectableEffectPct: String(test.minimumDetectableEffectPct),
    sampleSizePerArm: String(test.sampleSizePerArm),
    treatmentSplitPct: String(test.treatmentSplitPct),
    startDate: test.startDate,
    durationDays: String(daysBetween(test.startDate, test.endDate)),
    ownerStakeholderId: test.ownerStakeholderId,
    reserveAmount: String(test.reserveAmount),
  };
}

const parse = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

/** The sized minimum for what is typed in the form so far. */
export function draftMinimum(draft: TestDraft): number {
  return minimumSamplePerArm(
    parse(draft.baselineRatePct),
    parse(draft.minimumDetectableEffectPct),
    parse(draft.treatmentSplitPct),
  );
}

export function draftBrandIds(draft: Pick<TestDraft, 'brandId' | 'additionalBrandIds'>): string[] {
  return [draft.brandId, ...draft.additionalBrandIds].filter((id) => id !== '');
}

export function draftModels(draft: TestDraft, edb: EnterpriseDB): BusinessModel[] {
  return draftBrandIds(draft).map((id) => businessModelOf(id, edb));
}

export function draftBelowMinimum(draft: TestDraft): boolean {
  const minimum = draftMinimum(draft);
  const planned = parse(draft.sampleSizePerArm);
  return minimum > 0 && Number.isFinite(planned) && planned < minimum;
}

export function programOptions(brandId: string, programs: readonly Program[]): Program[] {
  return programs.filter((p) => p.brandId === brandId && p.status !== 'Closed');
}

/**
 * Anyone in-house on the lead brand can own a test. `keepId` holds on to the
 * owner a saved test already has, who may come from its programme instead.
 */
export function ownerOptions(
  brandId: string,
  stakeholders: readonly Stakeholder[],
  keepId?: string,
): Stakeholder[] {
  return stakeholders.filter(
    (person) => person.id === keepId || (person.role !== 'Agency User' && person.brandIds.includes(brandId)),
  );
}

export interface DraftContext {
  edb: EnterpriseDB;
  programs: readonly Program[];
  stakeholders: readonly Stakeholder[];
  /** The owner already on the test being edited. */
  keepOwnerId?: string;
  today?: string;
}

/** Keeps the dependent picks valid when the brand or measure changes. */
export function reconcileDraft(draft: TestDraft, ctx: DraftContext, preferredOwnerId?: string): TestDraft {
  const brandIds = draftBrandIds(draft);
  const programs = programOptions(draft.brandId, ctx.programs);
  const program = programs.find((p) => p.id === draft.programId) ?? programs[0];
  const kpis = kpisForBrands(brandIds, ctx.edb);
  const kpi = kpis.find((k) => k.id === draft.primaryKpiId) ?? kpis[0];
  const options = designOptionsFor(draftModels(draft, ctx.edb), kpi);
  const owners = ownerOptions(draft.brandId, ctx.stakeholders, ctx.keepOwnerId);
  const owner =
    owners.find((o) => o.id === draft.ownerStakeholderId) ??
    owners.find((o) => o.id === preferredOwnerId) ??
    owners[0];
  return {
    ...draft,
    programId: program?.id ?? '',
    campaignId: program?.campaignIds.includes(draft.campaignId) ? draft.campaignId : '',
    primaryKpiId: kpi?.id ?? '',
    designOptionId: options.find((o) => o.id === draft.designOptionId)?.id ?? options[0]?.id ?? '',
    ownerStakeholderId: owner?.id ?? '',
  };
}

/** FR-8.2.01. Each message sits next to its field; the keys feed the summary. */
export function validateDraft(draft: TestDraft, ctx: DraftContext): DraftErrors {
  const errors: DraftErrors = {};
  const today = ctx.today ?? TODAY;
  const brandIds = draftBrandIds(draft);
  const kpis = kpisForBrands(brandIds, ctx.edb);
  const kpi = kpis.find((k) => k.id === draft.primaryKpiId);

  if (!draft.name.trim()) errors.name = 'Name the test.';
  if (!draft.hypothesis.trim()) errors.hypothesis = 'State the hypothesis the test will prove or disprove.';
  if (!draft.brandId) errors.brandId = 'Choose the brand.';

  const program = ctx.programs.find((p) => p.id === draft.programId);
  if (!program) {
    errors.programId = 'Choose the programme this test belongs to.';
  } else if (program.brandId !== draft.brandId || program.status === 'Closed') {
    errors.programId = 'Choose an open programme of this brand.';
  } else if (draft.campaignId && !program.campaignIds.includes(draft.campaignId)) {
    errors.campaignId = 'This campaign is not part of the chosen programme.';
  }

  if (kpis.length === 0 && brandIds.length > 1) {
    errors.primaryKpiId = 'These brands share no measure, so one test cannot cover them.';
  } else if (!kpi) {
    errors.primaryKpiId = 'Choose a measure that applies to every brand on this test.';
  }

  const options = designOptionsFor(draftModels(draft, ctx.edb), kpi);
  if (!options.some((o) => o.id === draft.designOptionId)) {
    errors.designOptionId =
      options.length === 0
        ? 'No design fits every brand on this test.'
        : 'Choose a design that fits these brands and this measure.';
  }

  const baseline = parse(draft.baselineRatePct);
  if (!(baseline > 0 && baseline < 100)) errors.baselineRatePct = 'Enter a rate above 0 and below 100.';

  const mde = parse(draft.minimumDetectableEffectPct);
  if (!(mde > 0)) {
    errors.minimumDetectableEffectPct = 'Enter an effect above 0.';
  } else if (!errors.baselineRatePct && requiredSamplePerArm(baseline, mde) <= 0) {
    errors.minimumDetectableEffectPct = 'This effect would take the rate past 100 percent.';
  }

  const split = parse(draft.treatmentSplitPct);
  if (!(split >= MIN_SPLIT_PCT && split <= MAX_SPLIT_PCT)) {
    errors.treatmentSplitPct = `Enter a treatment share from ${MIN_SPLIT_PCT} to ${MAX_SPLIT_PCT}.`;
  }

  const sample = parse(draft.sampleSizePerArm);
  if (!(Number.isInteger(sample) && sample > 0)) errors.sampleSizePerArm = 'Enter a whole number above 0.';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.startDate) || Number.isNaN(isoMs(draft.startDate))) {
    errors.startDate = 'Enter a start date.';
  } else if (draft.startDate < today) {
    errors.startDate = 'The start date cannot be in the past.';
  }

  const duration = parse(draft.durationDays);
  if (!(Number.isInteger(duration) && duration > 0)) errors.durationDays = 'Enter a whole number of days.';

  if (!ownerOptions(draft.brandId, ctx.stakeholders, ctx.keepOwnerId).some((s) => s.id === draft.ownerStakeholderId)) {
    errors.ownerStakeholderId = 'Choose an owner who holds this brand.';
  }

  const reserve = parse(draft.reserveAmount);
  if (!(reserve >= 0)) errors.reserveAmount = 'Enter 0 or more.';

  return errors;
}

/** The fields a saved draft sets on a test. Arms stay with the record. */
export function fieldsFromDraft(draft: TestDraft): Omit<LoopTest, 'id' | 'status' | 'control' | 'treatment'> {
  const option = DESIGN_OPTIONS.find((o) => o.id === draft.designOptionId) ?? DESIGN_OPTIONS[0];
  return {
    name: draft.name.trim(),
    hypothesis: draft.hypothesis.trim(),
    design: option.design,
    unit: option.unit,
    primaryKpiId: draft.primaryKpiId,
    baselineRatePct: Number(draft.baselineRatePct),
    minimumDetectableEffectPct: Number(draft.minimumDetectableEffectPct),
    sampleSizePerArm: Number(draft.sampleSizePerArm),
    treatmentSplitPct: Number(draft.treatmentSplitPct),
    startDate: draft.startDate,
    endDate: addDays(draft.startDate, Number(draft.durationDays)),
    ownerStakeholderId: draft.ownerStakeholderId,
    programId: draft.programId,
    campaignId: draft.campaignId || undefined,
    brandId: draft.brandId,
    reserveAmount: Number(draft.reserveAmount),
  };
}

export function newTestFromDraft(draft: TestDraft): Omit<LoopTest, 'id'> {
  return {
    ...fieldsFromDraft(draft),
    status: 'Planned',
    control: { exposed: 0, conversions: 0 },
    treatment: { exposed: 0, conversions: 0 },
  };
}

/* ------------------------------------------------------------------ */
/* Launch                                                              */
/* ------------------------------------------------------------------ */

export type LaunchBlockerCode = 'status' | 'sample' | 'sizing' | 'design' | ApprovalKind;

export interface LaunchBlocker {
  code: LaunchBlockerCode;
  message: string;
}

/**
 * FR-8.2.01 and the cross-brand rule. A test launches only when nothing here
 * comes back. `test.overrideReason` is the reason entered at launch.
 */
export function launchBlockers(
  test: LoopTest,
  governance: TestGovernance,
  models: readonly BusinessModel[],
): LaunchBlocker[] {
  const blockers: LaunchBlocker[] = [];
  if (test.status !== 'Planned') {
    blockers.push({ code: 'status', message: 'Only a planned test can be launched.' });
  }
  const minimum = calculatedMinimum(test);
  if (minimum <= 0) {
    blockers.push({ code: 'sizing', message: 'The sample cannot be sized from this baseline and effect.' });
  } else if (test.sampleSizePerArm < minimum && !test.overrideReason?.trim()) {
    blockers.push({
      code: 'sample',
      message: `The planned sample is below the calculated minimum of ${fmtCount(minimum)} per arm. Give an override reason to launch.`,
    });
  }
  if (!models.every((model) => designAllowed(model, test.design, test.unit))) {
    blockers.push({ code: 'design', message: 'This design does not fit the business model of every brand on the test.' });
  }
  for (const kind of missingApprovals(test, governance)) {
    blockers.push({ code: kind, message: `${APPROVAL_LABELS[kind].label} is missing (${APPROVAL_LABELS[kind].who}).` });
  }
  return blockers;
}

/** The test starts on the day it launches and keeps its planned length. */
export function launchPatch(
  test: LoopTest,
  overrideReason: string,
  today: string = TODAY,
): Pick<LoopTest, 'status' | 'startDate' | 'endDate' | 'overrideReason'> {
  return {
    status: 'Running',
    startDate: today,
    endDate: addDays(today, daysBetween(test.startDate, test.endDate)),
    overrideReason: belowMinimum(test) ? overrideReason.trim() : undefined,
  };
}

/** Amber is a person's sign-off, red is a rule the design fails. */
export type LaunchState = 'Ready' | 'Awaiting approval' | 'Blocked';

export function launchState(blockers: readonly LaunchBlocker[]): LaunchState {
  if (blockers.length === 0) return 'Ready';
  return blockers.every((b) => b.code in APPROVAL_LABELS) ? 'Awaiting approval' : 'Blocked';
}

/* ------------------------------------------------------------------ */
/* Stop and close                                                      */
/* ------------------------------------------------------------------ */

export function validateStopReason(reason: string): string | undefined {
  return reason.trim() ? undefined : 'Give the reason this test is stopping.';
}

export function canStop(test: Pick<LoopTest, 'status'>): boolean {
  return test.status === 'Running';
}

/* ------------------------------------------------------------------ */
/* EXP-001: who stops a running test, and who is told                  */
/* ------------------------------------------------------------------ */

export const STOP_NOTICE_PREFIX = 'NTF-EXP-';

interface StopActor {
  id: string;
  role: AppRole;
  name: string;
}

interface StopPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

/**
 * EXP-001. Stopping ends a test for good, so only its owner and the experimentation lead
 * (the CMO) stop it. Anyone else who runs tests on the brand asks them to.
 */
export const canStopTest = (test: Pick<LoopTest, 'status' | 'ownerStakeholderId'>, actor: Pick<StopActor, 'id' | 'role'>): boolean =>
  canStop(test) && (actor.id === test.ownerStakeholderId || EXPERIMENTATION_LEAD_ROLES.includes(actor.role));

const expBell = (id: string, recipientStakeholderId: string, testId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId, notifKind: 'assignment', subjectEntity: 'MetricResult', subjectId: testId,
  message, read: false, at, createdAt: at, updatedAt: at,
});

const stopRecipients = (ids: readonly (string | undefined)[], actorId: string): string[] =>
  [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];

const leadsOf = (people: readonly StopPerson[]): string[] =>
  people.filter((p) => EXPERIMENTATION_LEAD_ROLES.includes(p.role as AppRole)).map((p) => p.id);

/** EXP-001. "<actor> asks to stop <test> early: <reason>", to the CMO and the owner. */
export function stopRequestNotices(
  test: Pick<LoopTest, 'id' | 'name' | 'ownerStakeholderId'>,
  actor: StopActor,
  reason: string,
  people: readonly StopPerson[],
  at: string,
): Notification[] {
  return stopRecipients([...leadsOf(people), test.ownerStakeholderId], actor.id).map((to) =>
    expBell(`${STOP_NOTICE_PREFIX}ask-${test.id}-${to}`, to, test.id, `${actor.name} asks to stop ${test.name} early: ${reason.trim()}`, at),
  );
}

/** EXP-001. "<test> was stopped on <date> by <actor>: <reason>.", to the owner, the CMO and the brand's Brand Manager. */
export function stopNotices(
  test: Pick<LoopTest, 'id' | 'name' | 'ownerStakeholderId' | 'brandId'>,
  actor: StopActor,
  reason: string,
  people: readonly StopPerson[],
  at: string,
): Notification[] {
  const brandManager = narrowestHolder(people.filter((p) => p.role === 'Brand Manager' && p.brandIds.includes(test.brandId)))?.id;
  const text = reason.trim().replace(/[.!?]$/, '');
  return stopRecipients([test.ownerStakeholderId, ...leadsOf(people), brandManager], actor.id).map((to) =>
    expBell(`${STOP_NOTICE_PREFIX}stop-${test.id}-${to}`, to, test.id, `${test.name} was stopped on ${fmtDate(at)} by ${actor.name}: ${text}.`, at),
  );
}

/**
 * XC-001 (U-59). "<id> <test> is live, launched by <actor> on <date>.", to the test owner, the
 * Brand Manager of each brand on the test and the Performance Marketing Analyst, who reads results.
 */
export function launchNotices(
  test: Pick<LoopTest, 'id' | 'name' | 'ownerStakeholderId'>,
  brandIds: readonly string[],
  actor: StopActor,
  people: readonly StopPerson[],
  at: string,
): Notification[] {
  const brandManagers = brandIds.map((brandId) =>
    narrowestHolder(people.filter((p) => p.role === 'Brand Manager' && p.brandIds.includes(brandId)))?.id);
  const analysts = people.filter((p) => p.role === 'Performance Marketing Analyst').map((p) => p.id);
  return stopRecipients([test.ownerStakeholderId, ...brandManagers, ...analysts], actor.id).map((to) =>
    expBell(`${STOP_NOTICE_PREFIX}live-${test.id}-${to}`, to, test.id, `${test.id} ${test.name} is live, launched by ${actor.name} on ${fmtDate(at)}.`, at),
  );
}

/** FR-8.2.02. Arms are left alone, so the partial results stay on the record. */
export function stopPatch(reason: string): Pick<LoopTest, 'status' | 'stopReason'> {
  return { status: 'Stopped', stopReason: reason.trim() };
}

/**
 * FR-8.2.03. Approval only follows a stop: an estimate revealed on a test still
 * running is exactly the result that would change behaviour.
 */
export function canApproveEarlyStop(
  test: Pick<LoopTest, 'status' | 'endDate' | 'earlyStopApprovedBy'>,
  role: AppRole,
  today: string = TODAY,
): boolean {
  return (
    EXPERIMENTATION_LEAD_ROLES.includes(role) && test.status === 'Stopped' && !effectVisible(test, today)
  );
}

export function canClose(test: Pick<LoopTest, 'status' | 'endDate'>, today: string = TODAY): boolean {
  return test.status === 'Running' && test.endDate <= today;
}

/* ------------------------------------------------------------------ */
/* Live monitor                                                        */
/* ------------------------------------------------------------------ */

/** FR-8.2.03. The only route from a test to its estimate. */
export function visibleResult(test: LoopTest, today: string = TODAY): TestResult | null {
  return effectVisible(test, today) ? testResult(test) : null;
}

/** The hidden state's line, with the planned end date. */
export function hiddenLabel(test: Pick<LoopTest, 'endDate'>): string {
  return `Hidden until ${fmtDate(test.endDate)}`;
}

/** Both arms together. A rate per arm would show the effect. */
export function pooledRatePct(test: Pick<LoopTest, 'control' | 'treatment'>): number | null {
  const exposed = test.control.exposed + test.treatment.exposed;
  if (exposed <= 0) return null;
  return ((test.control.conversions + test.treatment.conversions) / exposed) * 100;
}

export interface MonitorView {
  id: string;
  name: string;
  status: TestStatus;
  ownerStakeholderId: string;
  startDate: string;
  endDate: string;
  controlExposed: number;
  treatmentExposed: number;
  exposed: number;
  plannedExposed: number;
  /** Share of the planned sample reached, in percent. */
  progressPct: number;
  keyMeasurePct: number | null;
  dayOfTest: number;
  lengthDays: number;
  effect: TestResult | null;
  hiddenUntil: string | null;
}

/** What the monitor may show. It carries no conversions and no rate per arm. */
export function monitorView(test: LoopTest, today: string = TODAY): MonitorView {
  const exposed = test.control.exposed + test.treatment.exposed;
  const plannedExposed = test.sampleSizePerArm * 2;
  const lengthDays = Math.max(daysBetween(test.startDate, test.endDate), 0);
  return {
    id: test.id,
    name: test.name,
    status: test.status,
    ownerStakeholderId: test.ownerStakeholderId,
    startDate: test.startDate,
    endDate: test.endDate,
    controlExposed: test.control.exposed,
    treatmentExposed: test.treatment.exposed,
    exposed,
    plannedExposed,
    progressPct: plannedExposed > 0 ? Math.min((exposed / plannedExposed) * 100, 100) : 0,
    keyMeasurePct: pooledRatePct(test),
    dayOfTest: Math.min(Math.max(daysBetween(test.startDate, today), 0), lengthDays),
    lengthDays,
    effect: visibleResult(test, today),
    hiddenUntil: effectVisible(test, today) ? null : test.endDate,
  };
}

export interface MonitorPoint {
  /** ISO date */
  date: string;
  exposed: number;
  keyMeasurePct: number | null;
}

/** Weekly and simulated. The last point is always the record's own figures. */
export function monitorSeries(test: LoopTest, today: string = TODAY): MonitorPoint[] {
  const total = test.control.exposed + test.treatment.exposed;
  const pooled = pooledRatePct(test);
  const last = test.endDate < today ? test.endDate : today;
  const span = daysBetween(test.startDate, last);
  if (span <= 0 || total <= 0 || pooled === null) return [];
  const steps = Math.ceil(span / 7);
  return Array.from({ length: steps }, (_, index) => {
    const step = index + 1;
    const share = step / steps;
    const wobble = (stableFraction(`${test.id}-measure-${step}`) - 0.5) * 0.24 * (1 - share);
    return {
      date: step === steps ? last : addDays(test.startDate, step * 7),
      exposed: Math.round(total * share),
      keyMeasurePct: Math.round(pooled * (1 + wobble) * 100) / 100,
    };
  });
}

export function monitorTests(tests: readonly LoopTest[], today: string = TODAY): LoopTest[] {
  return tests.filter((t) => t.status === 'Running' || (t.status === 'Stopped' && !effectVisible(t, today)));
}

export function monitorCsvRows(
  tests: readonly LoopTest[],
  kpiName: (id: string) => string,
  today: string = TODAY,
): Record<string, unknown>[] {
  return tests.map((test) => {
    const view = monitorView(test, today);
    return {
      'Test id': view.id,
      Name: view.name,
      Status: view.status,
      'Planned end': view.endDate,
      'Exposure, control': view.controlExposed,
      'Exposure, treatment': view.treatmentExposed,
      'Planned exposure': view.plannedExposed,
      'Primary measure': kpiName(test.primaryKpiId),
      'Key measure, both arms pooled (%)': view.keyMeasurePct === null ? '' : view.keyMeasurePct.toFixed(1),
      Lift: view.hiddenUntil ? hiddenLabel(test) : view.effect ? fmtSignedPct(view.effect.liftPct) : '',
    };
  });
}

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

const count = new Intl.NumberFormat(DEFAULT_LOCALE);

export function fmtCount(value: number): string {
  return count.format(value);
}

/** Percentages show one decimal place. */
export function fmtRate(value: number): string {
  return `${value.toFixed(1)}%`;
}

export function fmtSignedPct(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

export function fmtInterval(result: Pick<TestResult, 'ciLowPct' | 'ciHighPct'>): string {
  return `${fmtSignedPct(result.ciLowPct)} to ${fmtSignedPct(result.ciHighPct)}`;
}

export function fmtPValue(pValue: number): string {
  return pValue < 0.001 ? '< 0.001' : pValue.toFixed(3);
}

export type ResultVerdict = 'Winner' | 'Worse than control' | 'Inconclusive';

/**
 * FR-8.2.04. Significance alone never names a winner: the lift has to point the
 * good way for this measure, since less churn is a gain, and the test has to
 * have finished. A partial lift is not a result, however strong it looks.
 */
export function resultVerdict(
  result: TestResult | null,
  direction: KpiDefinition['direction'],
  status: TestStatus,
): ResultVerdict {
  if (!result || !result.significant) return 'Inconclusive';
  const better = direction === 'up' ? result.liftPct > 0 : result.liftPct < 0;
  if (!better) return 'Worse than control';
  return status === 'Complete' ? 'Winner' : 'Inconclusive';
}

export function plainLanguageResult(
  result: TestResult | null,
  kpi: Pick<KpiDefinition, 'name' | 'direction'>,
  status: TestStatus,
): string {
  if (!result) return 'There is no result yet: both arms need exposure and conversions first.';
  const measure = kpi.name.toLowerCase();
  const verdict = resultVerdict(result, kpi.direction, status);
  const interval = `The 95% interval runs from ${fmtInterval(result)}, p ${pValueClause(result.pValue)}.`;
  const moved = `${result.liftPct > 0 ? 'rose' : 'fell'} ${fmtRate(Math.abs(result.liftPct))}`;
  if (verdict === 'Winner') return `Treatment beat control: ${measure} ${moved} against control. ${interval}`;
  if (verdict === 'Worse than control') {
    return `Treatment did worse than control: ${measure} ${moved} against control. ${interval}`;
  }
  if (result.significant) {
    return `Inconclusive: ${measure} ${moved} against control, but the test did not complete, so this is not a result. ${interval}`;
  }
  return `Inconclusive: the ${fmtSignedPct(result.liftPct)} difference in ${measure} could be chance, so neither arm can be called better. ${interval}`;
}

const pValueClause = (pValue: number): string =>
  pValue < 0.001 ? 'below 0.001' : `= ${pValue.toFixed(3)}`;

/** Everything with an estimate to show, newest first. */
export function resultTests(tests: readonly LoopTest[], today: string = TODAY): LoopTest[] {
  return tests
    .filter((t) => t.status !== 'Planned' && effectVisible(t, today))
    .sort((a, b) => b.endDate.localeCompare(a.endDate, DEFAULT_LOCALE) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
}

export interface ResultsView {
  search: string;
  verdicts: ResultVerdict[];
  sort: 'endDate' | 'lift';
}

export const DEFAULT_RESULTS_VIEW: ResultsView = { search: '', verdicts: [], sort: 'endDate' };

export function queryResults(
  tests: readonly LoopTest[],
  view: ResultsView,
  directionOf: (kpiId: string) => KpiDefinition['direction'],
  today: string = TODAY,
): LoopTest[] {
  const needle = view.search.trim().toLowerCase();
  const kept = resultTests(tests, today).filter((test) => {
    const verdict = resultVerdict(visibleResult(test, today), directionOf(test.primaryKpiId), test.status);
    return (
      (needle === '' || `${test.id} ${test.name}`.toLowerCase().includes(needle)) &&
      (view.verdicts.length === 0 || view.verdicts.includes(verdict))
    );
  });
  if (view.sort === 'endDate') return kept;
  const lift = (test: LoopTest): number => visibleResult(test, today)?.liftPct ?? Number.NEGATIVE_INFINITY;
  return kept.sort((a, b) => lift(b) - lift(a) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
}

/** X8.06 reads this. Share of completed tests that found a winner. */
export function hitRate(
  tests: readonly LoopTest[],
  directionOf: (kpiId: string) => KpiDefinition['direction'],
): number | null {
  const complete = tests.filter((t) => t.status === 'Complete');
  if (complete.length === 0) return null;
  const wins = complete.filter(
    (t) => resultVerdict(visibleResult(t), directionOf(t.primaryKpiId), t.status) === 'Winner',
  );
  return (wins.length / complete.length) * 100;
}

/* ------------------------------------------------------------------ */
/* Lift by segment                                                     */
/* ------------------------------------------------------------------ */

export interface TestSegment {
  /** CustomerPersona id */
  id: string;
  name: string;
  cohortSize: number;
}

export interface SegmentPools {
  account: TestSegment[];
  individual: TestSegment[];
}

export interface SegmentRow {
  segment: TestSegment;
  control: TestArm;
  treatment: TestArm;
  result: TestResult | null;
  verdict: ResultVerdict;
}

export function segmentsForTest(test: Pick<LoopTest, 'unit'>, pools: SegmentPools): TestSegment[] {
  return test.unit === 'account' ? pools.account : pools.individual;
}

/**
 * Scenario coverage. A simulated cut of a completed test, deterministic from
 * the test and persona ids. Each arm's rows add up to that arm exactly, and a
 * row reaches its verdict by the same test as the whole experiment.
 */
export function segmentCut(
  test: LoopTest,
  segments: readonly TestSegment[],
  direction: KpiDefinition['direction'],
): SegmentRow[] {
  if (test.status !== 'Complete' || segments.length === 0) return [];
  const { control, treatment } = test;
  const weights = segments.map((s) => Math.sqrt(s.cohortSize));
  const controlExposed = splitExact(control.exposed, weights, 1);
  const treatmentExposed = splitExact(treatment.exposed, weights, 1);
  const rateFactor = segments.map((s) => 0.85 + 0.3 * stableFraction(`${test.id}-${s.id}-rate`));
  const overall = visibleResult(test)?.liftPct ?? 0;
  const liftFactor = segments.map(
    (s) => 1 + (overall / 100) * (0.3 + 1.4 * stableFraction(`${test.id}-${s.id}-lift`)),
  );
  const controlConversions = splitExact(
    control.conversions,
    controlExposed.map((n, i) => n * rateFactor[i]),
    1,
  );
  const treatmentConversions = splitExact(
    treatment.conversions,
    treatmentExposed.map((n, i) => n * rateFactor[i] * liftFactor[i]),
    1,
  );
  return segments.map((segment, index) => {
    const arms = {
      control: { exposed: controlExposed[index], conversions: controlConversions[index] },
      treatment: { exposed: treatmentExposed[index], conversions: treatmentConversions[index] },
    };
    const result = testResult(arms);
    return { segment, ...arms, result, verdict: resultVerdict(result, direction, test.status) };
  });
}

export function segmentCsvRows(
  tests: readonly LoopTest[],
  pools: SegmentPools,
  directionOf: (kpiId: string) => KpiDefinition['direction'],
): Record<string, unknown>[] {
  return tests.flatMap((test) =>
    segmentCut(test, segmentsForTest(test, pools), directionOf(test.primaryKpiId)).map((row) => ({
      'Test id': test.id,
      Test: test.name,
      Segment: row.segment.name,
      'Exposure, control': row.control.exposed,
      'Exposure, treatment': row.treatment.exposed,
      'Control rate (%)': row.result?.controlRatePct.toFixed(1) ?? '',
      'Treatment rate (%)': row.result?.treatmentRatePct.toFixed(1) ?? '',
      'Lift (%)': row.result?.liftPct.toFixed(1) ?? '',
      'Interval low (%)': row.result?.ciLowPct.toFixed(1) ?? '',
      'Interval high (%)': row.result?.ciHighPct.toFixed(1) ?? '',
      'p-value': row.result ? fmtPValue(row.result.pValue) : '',
      Result: row.verdict,
    })),
  );
}

/* ------------------------------------------------------------------ */
/* Decision link                                                       */
/* ------------------------------------------------------------------ */

export function linkedDecision(
  test: Pick<LoopTest, 'decisionId'>,
  decisions: readonly ProgramDecision[],
): ProgramDecision | undefined {
  return test.decisionId ? decisions.find((d) => d.id === test.decisionId) : undefined;
}

/** FR-8.2.05. A complete test with no decision belongs on the review agenda. */
export function needsDecision(
  test: Pick<LoopTest, 'status' | 'decisionId'>,
  decisions: readonly ProgramDecision[],
): boolean {
  return test.status === 'Complete' && !linkedDecision(test, decisions);
}

export function reviewAgenda(tests: readonly LoopTest[], decisions: readonly ProgramDecision[]): LoopTest[] {
  return tests.filter((t) => needsDecision(t, decisions));
}

/** Where M9.2 records the decision. */
export function decisionHref(testId: string): string {
  return `/programs?test=${testId}`;
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

export interface TestScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

export interface ScopeLinks {
  programs: readonly Program[];
  campaigns: readonly Pick<Campaign, 'id' | 'regionIds'>[];
}

/** A test carries its brand; its unit comes from the programme, its regions from the campaigns. */
export function testInScope(
  test: LoopTest,
  governance: TestGovernance,
  scope: TestScope,
  links: ScopeLinks,
): boolean {
  if (scope.brandId && !testBrandIds(test, governance).includes(scope.brandId)) return false;
  const program = links.programs.find((p) => p.id === test.programId);
  if (scope.businessUnitId && program && program.businessUnitId !== scope.businessUnitId) return false;
  if (scope.regionId) {
    const campaignIds = test.campaignId ? [test.campaignId] : (program?.campaignIds ?? []);
    const campaigns = links.campaigns.filter((c) => campaignIds.includes(c.id));
    if (campaigns.length > 0 && !campaigns.some((c) => c.regionIds.includes(scope.regionId as string))) return false;
  }
  return true;
}

/** XC-003: the shared scope line. */
export function scopeText(scope: TestScope, db: Pick<SeedDB, 'brands' | 'businessUnits' | 'regions'>): string {
  return scopeLabelOf(scope, db);
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

export type RegistryColumn =
  | 'status'
  | 'brand'
  | 'design'
  | 'measure'
  | 'owner'
  | 'dates'
  | 'campaign'
  | 'exposure'
  | 'lift'
  | 'decision'
  | 'stopReason';

export const REGISTRY_COLUMNS: readonly { key: RegistryColumn; label: string }[] = [
  { key: 'status', label: 'Status' },
  { key: 'brand', label: 'Brand' },
  { key: 'design', label: 'Design' },
  { key: 'measure', label: 'Primary measure' },
  { key: 'owner', label: 'Owner' },
  { key: 'dates', label: 'Dates' },
  { key: 'campaign', label: 'Linked campaign' },
  { key: 'exposure', label: 'Exposure' },
  { key: 'lift', label: 'Lift' },
  { key: 'decision', label: 'Decision' },
  { key: 'stopReason', label: 'Stop reason' },
];

export type RegistrySortKey = 'name' | RegistryColumn;

export interface RegistryView {
  search: string;
  statuses: TestStatus[];
  designs: TestDesign[];
  ownerIds: string[];
  needsDecisionOnly: boolean;
  columns: RegistryColumn[];
  sortKey: RegistrySortKey;
  sortDir: 'asc' | 'desc';
}

export const DEFAULT_REGISTRY_VIEW: RegistryView = {
  search: '',
  statuses: [],
  designs: [],
  ownerIds: [],
  needsDecisionOnly: false,
  columns: ['status', 'brand', 'owner', 'dates', 'campaign', 'exposure', 'lift', 'decision', 'stopReason'],
  sortKey: 'dates',
  sortDir: 'desc',
};

export interface RegistryContext {
  brandName: (id: string) => string;
  personName: (id: string) => string;
  campaignName: (id: string) => string;
  kpiOf: (id: string) => KpiDefinition | undefined;
  governance: readonly TestGovernance[];
  decisions: readonly ProgramDecision[];
}

/** A list row. It holds a lift only when the estimate may be shown. */
export interface RegistryRow {
  id: string;
  name: string;
  status: TestStatus;
  brandNames: string;
  crossBrand: boolean;
  design: TestDesign;
  designName: string;
  measure: string;
  ownerId: string;
  ownerName: string;
  startDate: string;
  endDate: string;
  campaignName: string;
  exposed: number;
  plannedExposed: number;
  liftPct: number | null;
  liftText: string;
  verdict: ResultVerdict | null;
  needsDecision: boolean;
  decisionText: string;
  stopReason: string;
}

function liftTextFor(test: LoopTest, result: TestResult | null, today: string): string {
  if (result) return fmtSignedPct(result.liftPct);
  if (test.status === 'Planned') return 'Not started';
  return effectVisible(test, today) ? 'No result' : hiddenLabel(test);
}

export function registryRow(test: LoopTest, ctx: RegistryContext, today: string = TODAY): RegistryRow {
  const governance = governanceFor(test.id, ctx.governance);
  const result = visibleResult(test, today);
  const kpi = ctx.kpiOf(test.primaryKpiId);
  const decision = linkedDecision(test, ctx.decisions);
  const open = needsDecision(test, ctx.decisions);
  return {
    id: test.id,
    name: test.name,
    status: test.status,
    brandNames: testBrandIds(test, governance).map(ctx.brandName).join(', '),
    crossBrand: isCrossBrand(governance),
    design: test.design,
    designName: designLabel(test),
    measure: kpi?.name ?? test.primaryKpiId,
    ownerId: test.ownerStakeholderId,
    ownerName: ctx.personName(test.ownerStakeholderId),
    startDate: test.startDate,
    endDate: test.endDate,
    campaignName: test.campaignId ? ctx.campaignName(test.campaignId) : '',
    exposed: test.control.exposed + test.treatment.exposed,
    plannedExposed: test.sampleSizePerArm * 2,
    liftPct: result?.liftPct ?? null,
    liftText: liftTextFor(test, result, today),
    verdict: result ? resultVerdict(result, kpi?.direction ?? 'up', test.status) : null,
    needsDecision: open,
    decisionText: decision ? decision.decision : open ? 'Needs decision' : '',
    stopReason: test.stopReason ?? '',
  };
}

function sortValue(row: RegistryRow, key: RegistrySortKey): string | number | null {
  switch (key) {
    case 'name': return row.name;
    case 'status': return row.status;
    case 'brand': return row.brandNames;
    case 'design': return row.designName;
    case 'measure': return row.measure;
    case 'owner': return row.ownerName;
    case 'dates': return row.startDate;
    case 'campaign': return row.campaignName;
    case 'exposure': return row.exposed;
    case 'lift': return row.liftPct;
    case 'decision': return row.decisionText;
    case 'stopReason': return row.stopReason;
  }
}

/**
 * A hidden lift sorts last in either direction, in id order, so sorting on lift
 * cannot rank a test whose estimate is hidden.
 */
export function queryRegistry(rows: readonly RegistryRow[], view: RegistryView): RegistryRow[] {
  const needle = view.search.trim().toLowerCase();
  const kept = rows.filter(
    (row) =>
      (needle === '' ||
        `${row.id} ${row.name} ${row.brandNames} ${row.ownerName} ${row.campaignName}`.toLowerCase().includes(needle)) &&
      (view.statuses.length === 0 || view.statuses.includes(row.status)) &&
      (view.designs.length === 0 || view.designs.includes(row.design)) &&
      (view.ownerIds.length === 0 || view.ownerIds.includes(row.ownerId)) &&
      (!view.needsDecisionOnly || row.needsDecision),
  );
  const sign = view.sortDir === 'asc' ? 1 : -1;
  return kept.sort((a, b) => {
    const left = sortValue(a, view.sortKey);
    const right = sortValue(b, view.sortKey);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
      return a.id.localeCompare(b.id, DEFAULT_LOCALE);
    }
    const leftText = String(left);
    const rightText = String(right);
    const order =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : leftText.localeCompare(rightText, DEFAULT_LOCALE);
    return order * sign || a.id.localeCompare(b.id, DEFAULT_LOCALE);
  });
}

/** Lists respect the column chooser, and a hidden estimate stays hidden here. */
export function registryCsvRows(
  rows: readonly RegistryRow[],
  columns: readonly RegistryColumn[],
): Record<string, unknown>[] {
  const include = (key: RegistryColumn): boolean => columns.includes(key);
  return rows.map((row) => ({
    'Test id': row.id,
    Name: row.name,
    ...(include('status') && { Status: row.status }),
    ...(include('brand') && { Brand: row.brandNames }),
    ...(include('design') && { Design: row.designName }),
    ...(include('measure') && { 'Primary measure': row.measure }),
    ...(include('owner') && { Owner: row.ownerName }),
    ...(include('dates') && { Start: row.startDate, End: row.endDate }),
    ...(include('campaign') && { 'Linked campaign': row.campaignName }),
    ...(include('exposure') && { Exposure: row.exposed, 'Planned exposure': row.plannedExposed }),
    ...(include('lift') && { Lift: row.liftText }),
    ...(include('decision') && { Decision: row.decisionText }),
    ...(include('stopReason') && { 'Stop reason': row.stopReason }),
  }));
}

/** One row per test. Figures appear only once `visibleResult` allows them. */
export function resultCsvRows(
  tests: readonly LoopTest[],
  ctx: Pick<RegistryContext, 'kpiOf' | 'decisions'>,
  today: string = TODAY,
): Record<string, unknown>[] {
  return tests.map((test) => {
    const result = visibleResult(test, today);
    const kpi = ctx.kpiOf(test.primaryKpiId);
    const hidden = !effectVisible(test, today);
    const blank = hidden ? hiddenLabel(test) : '';
    return {
      'Test id': test.id,
      Name: test.name,
      Status: test.status,
      'Primary measure': kpi?.name ?? test.primaryKpiId,
      'Control rate (%)': result ? result.controlRatePct.toFixed(1) : blank,
      'Treatment rate (%)': result ? result.treatmentRatePct.toFixed(1) : blank,
      'Lift (%)': result ? result.liftPct.toFixed(1) : blank,
      'Interval low (%)': result ? result.ciLowPct.toFixed(1) : blank,
      'Interval high (%)': result ? result.ciHighPct.toFixed(1) : blank,
      'p-value': result ? fmtPValue(result.pValue) : blank,
      Result: hidden ? blank : resultVerdict(result, kpi?.direction ?? 'up', test.status),
      'Stop reason': test.stopReason ?? '',
      Decision: linkedDecision(test, ctx.decisions)?.decision ?? (needsDecision(test, ctx.decisions) ? 'Needs decision' : ''),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

export interface ExperimentTile {
  label: string;
  value: string | number;
  unit: string;
  definition: string;
}

export function experimentTiles(
  tests: readonly LoopTest[],
  decisions: readonly ProgramDecision[],
  directionOf: (kpiId: string) => KpiDefinition['direction'],
  fmtMoney: (value: number) => string,
): ExperimentTile[] {
  const rate = hitRate(tests, directionOf);
  const inPlay = tests.filter((t) => t.status === 'Running' || t.status === 'Planned');
  return [
    {
      label: 'Running tests',
      value: tests.filter((t) => t.status === 'Running').length,
      unit: 'Per test',
      definition: 'Tests collecting exposure now. Their effect estimate stays hidden until the end date or an approved early stop.',
    },
    {
      label: 'Needs decision',
      value: reviewAgenda(tests, decisions).length,
      unit: 'Per test',
      definition: 'Completed tests with no linked decision. Each one is on the review agenda until a decision is recorded in Program review.',
    },
    {
      label: 'Hit rate',
      value: rate === null ? 'No data' : fmtRate(rate),
      unit: 'Per completed test',
      definition: 'Share of completed tests with a significant lift in the good direction. Inconclusive tests count as misses.',
    },
    {
      label: 'Test reserve in play',
      value: fmtMoney(inPlay.reduce((total, t) => total + t.reserveAmount, 0)),
      unit: 'Planned and running tests',
      definition: 'Reserve amount drawn by planned and running tests. Finance approves each draw before launch.',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface ExperimentsSeed {
  governance: TestGovernance[];
  segmentPools: SegmentPools;
}

/** The first other brand that can run this test unchanged. */
function partnerBrandId(test: LoopTest, db: SeedDB, edb: EnterpriseDB): string | undefined {
  return db.brands.find(
    (brand) =>
      brand.id !== test.brandId &&
      designAllowed(businessModelOf(brand.id, edb), test.design, test.unit) &&
      kpisForBrand(brand.id, edb).some((k) => k.id === test.primaryKpiId),
  )?.id;
}

function buildGovernance(tests: LoopTest[], db: SeedDB, edb: EnterpriseDB): TestGovernance[] {
  const person = (role: AppRole) => db.stakeholders.find((s) => s.role === role)?.name ?? role;
  /* One cross-brand test that ran with its sign-off, and, where the pack has a
     planned test, one still waiting for it. */
  const crossBrand = new Set(
    [tests.find((t) => t.status === 'Complete' && t.decisionId), tests.find((t) => t.status === 'Planned')]
      .filter((t): t is LoopTest => Boolean(t))
      .map((t) => t.id),
  );
  return tests.map((test) => {
    const partner = crossBrand.has(test.id) ? partnerBrandId(test, db, edb) : undefined;
    const approvedOn = test.status === 'Planned' ? addDays(TODAY, -3) : addDays(test.startDate, -7);
    const sign = (kind: ApprovalKind, role: AppRole): TestApproval => ({
      kind,
      role,
      approvedBy: person(role),
      approvedOn,
    });
    const approvals = [sign('design', 'CMO')];
    if (test.reserveAmount > 0) approvals.push(sign('reserve', 'Executive'));
    if (partner && test.status !== 'Planned') approvals.push(sign('enterprise', 'CMO'));
    return { id: test.id, additionalBrandIds: partner ? [partner] : [], approvals };
  });
}

const MAX_SEGMENTS = 4;

/** Buying-committee personas cut account tests; the other customers cut the rest. */
function buildSegmentPools(pack: DemoPackId, db: SeedDB): SegmentPools {
  const buying = new Set(Object.values(getAccountsSeed(pack).personaByRole));
  const customers = db.customerPersonas.filter(
    (p) => db.audiences.find((a) => a.id === p.audienceId)?.audienceKind === 'customer',
  );
  const others = customers.filter((p) => !buying.has(p.id));
  const top = (rows: typeof customers): TestSegment[] =>
    [...rows]
      .sort((a, b) => b.cohortSize - a.cohortSize || a.id.localeCompare(b.id, DEFAULT_LOCALE))
      .slice(0, MAX_SEGMENTS)
      .map(({ id, name, cohortSize }) => ({ id, name, cohortSize }));
  return {
    account: top(db.customerPersonas.filter((p) => buying.has(p.id))),
    individual: top(others.length >= 2 ? others : customers),
  };
}

const cache = new Map<DemoPackId, ExperimentsSeed>();

export function getExperimentsSeed(pack: DemoPackId = activeDemoPackId()): ExperimentsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const built: ExperimentsSeed = {
    governance: buildGovernance(getLoopSeed(pack).tests, db, getEnterpriseDB(pack)),
    segmentPools: buildSegmentPools(pack, db),
  };
  cache.set(pack, built);
  return built;
}
