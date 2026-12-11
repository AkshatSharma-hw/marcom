/**
 * M9.2 Program Review and Decision Engine.
 *
 * Programs, decisions, tests and stop records are the shared records in
 * `loop.ts`. This file adds what only this module reads: the central pool ledger
 * and the criterion readings behind the trend, plus every rule the page applies.
 * The page holds state and calls these functions.
 *
 * `Program.budget` stays the approved baseline. Stops and allocations are entries
 * in the pool ledger, and `programBudgetPosition` nets them, so one ledger is the
 * only record of money moving and an approval cannot be double counted.
 */

import type { DecisionEvent } from "@/lib/notify";
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import type { AppRole, Campaign, CampaignType, Notification, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtCurrency, fmtDate } from '@/lib/format';
import { HELD_CURRENCY, fmtMoneyIn } from '@/lib/money';
import { amountProblem, heldFromAmountText, shownAmountText } from '@/lib/approvalLimits';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { OWN_DECISION_REFUSAL, isOwnDecision, narrowestHolder, otherGateDecidedBy, verdictNoteProblem, type ReviewVerdict } from './orgApproval';
import { businessModelOf, getEnterpriseDB, kpisForBrand } from './index';
import { unspentBudget } from './learning';
import {
  effectVisible,
  confidenceFor,
  getLoopSeed,
  testResult,
  type ConfidenceLabel,
  type DecisionKind,
  type LoopSeed,
  type LoopTest,
  type Program,
  type ProgramCriterion,
  type ProgramDecision,
  type StopRecord,
} from './loop';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, KpiDefinition } from './types';
import { scopeLabelOf } from './scopeLabel';

export const POOL_COLLECTION = 'programs.pool';
export const READINGS_COLLECTION = 'programs.readings';

/** How far ahead the agenda looks for programs due a review. */
export const REVIEW_WINDOW_DAYS = 14;
const DEFAULT_FOLLOW_UP_DAYS = 90;
/** A move of less than this between two readings reads as flat. */
const FLAT_TREND_PCT = 1;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles have no AppRole of their own, so they map to the nearest. */
export const REVIEW_CHAIR_ROLE: AppRole = 'CMO';
export const CFO_ROLE: AppRole = 'Executive';
export const ENTERPRISE_APPROVER_ROLE: AppRole = 'Executive';

/** XC-020: the Platform Admin reads the register; programs are the CMO's and their owners'. */
const REGISTER_ALL_BRANDS: readonly AppRole[] = ['CMO'];
const REGISTER_OWN_BRANDS: readonly AppRole[] = ['Campaign Manager', 'Brand Manager'];

/** SC-16: a program owner holds the right per brand, not across the enterprise. */
export function canEditProgram(
  role: AppRole,
  brandId: string,
  actorBrandIds: readonly string[],
): boolean {
  if (REGISTER_ALL_BRANDS.includes(role)) return true;
  return REGISTER_OWN_BRANDS.includes(role) && actorBrandIds.includes(brandId);
}

/** The CMO chairs the review, so the CMO records its decisions. */
export function canRecordDecision(role: AppRole): boolean {
  return role === REVIEW_CHAIR_ROLE;
}

export function canProposeAllocation(role: AppRole): boolean {
  return role === REVIEW_CHAIR_ROLE;
}

export function canDecideGate(role: AppRole, gate: PoolGate): boolean {
  return role === (gate === 'CFO' ? CFO_ROLE : ENTERPRISE_APPROVER_ROLE);
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

/** `ProgramCriterion` is shared, so the optional persona rides on the stored row. */
export interface PersonaCriterion extends ProgramCriterion {
  personaId?: string;
}

/** One earlier value of a criterion. The current value lives on the criterion. */
export interface CriterionReading {
  id: string;
  programId: string;
  criterionId: string;
  /** ISO date */
  date: string;
  value: number;
  simulated: boolean;
}

export type PoolGate = 'CFO' | 'Enterprise';
export type GateStatus = 'Pending' | 'Approved' | 'Rejected';
/** The words the state taxonomy already colours: amber, green and red. XC-015: "Changes requested" moves nothing and returns it to its proposer. */
export type AllocationStatus = 'In approval' | 'Approved' | 'Rejected' | 'Changes requested';
export type AllocationTarget = 'Program' | 'Test reserve';

export interface PoolApproval {
  gate: PoolGate;
  status: GateStatus;
  decidedByStakeholderId?: string;
  decidedOn?: string;
  note?: string;
}

export interface PoolRelease {
  id: string;
  kind: 'Release';
  /** The brand the money came from. */
  sourceBrandId: string;
  /** The stopped program. Empty for a cancelled campaign's release (FIN-010). */
  programId: string;
  /** The stop decision. Empty for a cancelled campaign's release. */
  decisionId: string;
  /** FIN-010: the cancelled campaign, and the budget line on /finance that gave the money up. */
  campaignId?: string;
  lineId?: string;
  amount: number;
  /** ISO date */
  recordedOn: string;
  recordedByStakeholderId: string;
}

export interface PoolAllocation {
  id: string;
  kind: 'Allocation';
  sourceBrandId: string;
  target: AllocationTarget;
  targetProgramId?: string;
  targetBrandId: string;
  amount: number;
  reason: string;
  status: AllocationStatus;
  approvals: PoolApproval[];
  /** ISO date */
  proposedOn: string;
  proposedByStakeholderId: string;
  /** ISO date the money moved; empty until every gate is approved. */
  appliedOn?: string;
  /** WF-005 (XC-015): the CFO's note on a send-back or a rejection, shown in the row. */
  decisionNote?: string;
  decidedByStakeholderId?: string;
}

export type PoolEntry = PoolRelease | PoolAllocation;

export interface ProgramsSeed {
  pool: PoolEntry[];
  readings: CriterionReading[];
  /** FR-9.2.04. Packs differ in scale, so the set amount is set per pack. */
  approvalLimit: number;
  /** Seeded persona targets, by criterion id. A saved `personaId` wins. */
  criterionPersonas: Record<string, string>;
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const roundTo = (value: number, unit: number): number => Math.round(value / unit) * unit;

const sequenceOf = (id: string): number => Number(/(\d+)$/.exec(id)?.[1] ?? 0);

function toNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function fmtKpiValue(value: number, kpi: Pick<KpiDefinition, 'format'> | undefined): string {
  switch (kpi?.format) {
    case 'currency':
      return fmtCurrency(value);
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'days':
      return `${value.toFixed(1)} days`;
    case 'index':
      return value.toFixed(1);
    default:
      return value.toLocaleString(DEFAULT_LOCALE);
  }
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

export interface ProgramScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

function matchesUnitAndRegion(
  program: Program,
  scope: ProgramScope,
  campaigns: Pick<Campaign, 'id' | 'regionIds'>[],
): boolean {
  const { businessUnitId, regionId } = scope;
  if (businessUnitId && program.businessUnitId !== businessUnitId) return false;
  if (!regionId) return true;
  /* A program carries its region through its campaigns. */
  const linked = campaigns.filter((c) => program.campaignIds.includes(c.id));
  return linked.length === 0 || linked.some((c) => c.regionIds.includes(regionId));
}

export function programInScope(
  program: Program,
  scope: ProgramScope,
  campaigns: Pick<Campaign, 'id' | 'regionIds'>[],
): boolean {
  if (scope.brandId && program.brandId !== scope.brandId) return false;
  return matchesUnitAndRegion(program, scope, campaigns);
}

/** The pool is central, so an entry shows for the brand on either end of it. */
export function poolEntryInScope(
  entry: PoolEntry,
  scope: ProgramScope,
  programs: Program[],
  campaigns: Pick<Campaign, 'id' | 'regionIds'>[],
): boolean {
  const target = entry.kind === 'Allocation' ? entry.targetBrandId : entry.sourceBrandId;
  if (scope.brandId && entry.sourceBrandId !== scope.brandId && target !== scope.brandId) return false;
  const programId = entry.kind === 'Release' ? entry.programId : entry.targetProgramId;
  const program = programs.find((p) => p.id === programId);
  return !program || matchesUnitAndRegion(program, scope, campaigns);
}

/** XC-003. The page scope line, one rule for every page (see scopeLabel.ts). */
export function scopeText(scope: ProgramScope, db: Pick<SeedDB, 'brands' | 'businessUnits' | 'regions'>, storeNames: readonly string[] = []): string {
  return scopeLabelOf(scope, db, undefined, storeNames);
}

/* ------------------------------------------------------------------ */
/* FR-9.2.01 Program register                                          */
/* ------------------------------------------------------------------ */

/** SC scenario coverage: B2B runs pipeline programs and account plays, B2C runs promotions and launches. */
export function programKind(model: BusinessModel, leadType: CampaignType | undefined): string {
  const launchLike = leadType === 'product-launch' || leadType === 'seasonal';
  if (model === 'B2B') return launchLike ? 'Account play' : 'Pipeline program';
  if (leadType === 'product-launch') return 'Product launch';
  return model === 'B2C' || launchLike ? 'Promotion' : 'Pipeline program';
}

/** FR-9.2.01. Empty means the program can go live. */
export function activationBlockers(program: Pick<Program, 'status' | 'criteria' | 'reviewDate'>): string[] {
  if (program.status !== 'Draft') return ['Only a draft program can be activated.'];
  const blockers: string[] = [];
  if (program.criteria.length === 0) blockers.push('Add at least one success criterion.');
  if (!program.reviewDate) blockers.push('Set a review date.');
  return blockers;
}

/** Report R34. The role that approves a program going live. */
export const ACTIVATION_APPROVER_ROLE: AppRole = REVIEW_CHAIR_ROLE;

/**
 * Report R34. Why this person cannot activate this program themselves, or null. The CMO
 * activates a program someone else owns; the owner (or whoever registered it) asks the CMO.
 */
export function activationDecisionBlock(
  program: Pick<Program, 'status' | 'ownerStakeholderId' | 'registeredByStakeholderId'>,
  actor: { id: string; role: AppRole },
): string | null {
  if (program.status !== 'Draft') return 'Only a draft program can be activated.';
  if (isOwnDecision(actor.id, program.ownerStakeholderId, program.registeredByStakeholderId)) {
    return 'You own this program, so the CMO approves its activation.';
  }
  return actor.role === ACTIVATION_APPROVER_ROLE ? null : 'The CMO approves a program before it goes live.';
}

export type ActivationResult = { ok: true; patch: Partial<Program> } | { ok: false; error: string };

/** Report R34. The owner asks the CMO to activate it; the program stays a draft until then. */
export function requestActivation(
  program: Pick<Program, 'status' | 'criteria' | 'reviewDate' | 'activation'>,
  actorId: string,
  at: string = TODAY,
): ActivationResult {
  const blockers = activationBlockers(program);
  if (blockers.length > 0) return { ok: false, error: blockers[0] };
  if (program.activation?.state === 'Waiting') return { ok: false, error: 'Activation is already waiting on the CMO.' };
  return { ok: true, patch: { activation: { state: 'Waiting', requestedByStakeholderId: actorId, requestedAt: at } } };
}

/** Report R34, R39. The CMO approves (it goes live), sends it back or rejects it, with a reason for the last two. */
export function decideActivation(
  program: Program,
  verdict: ReviewVerdict,
  actor: { id: string; role: AppRole },
  note: string,
  at: string = TODAY,
): ActivationResult {
  const blocked = activationDecisionBlock(program, actor);
  if (blocked) return { ok: false, error: blocked };
  if (verdict === 'Approved') {
    const blockers = activationBlockers(program);
    if (blockers.length > 0) return { ok: false, error: blockers[0] };
  }
  const problem = verdictNoteProblem(verdict, note);
  if (problem) return { ok: false, error: problem };
  const activation = {
    state: verdict,
    requestedByStakeholderId: program.activation?.requestedByStakeholderId ?? actor.id,
    requestedAt: program.activation?.requestedAt ?? at,
    decidedByStakeholderId: actor.id,
    decidedAt: at,
    ...(note.trim() ? { note: note.trim() } : {}),
  };
  return { ok: true, patch: verdict === 'Approved' ? { status: 'Active', activation } : { activation } };
}

/** The decision that stands: the newest by date, then by sequence on the same day. */
export function latestDecision(
  programId: string,
  decisions: ProgramDecision[],
): ProgramDecision | undefined {
  return decisions
    .filter((d) => d.programId === programId)
    .reduce<ProgramDecision | undefined>((latest, d) => {
      if (!latest) return d;
      const order = d.decidedOn.localeCompare(latest.decidedOn, DEFAULT_LOCALE);
      return order > 0 || (order === 0 && sequenceOf(d.id) > sequenceOf(latest.id)) ? d : latest;
    }, undefined);
}

export function stopRecordFor(
  decision: Pick<ProgramDecision, 'id'>,
  stopRecords: StopRecord[],
): StopRecord | undefined {
  return stopRecords.find((r) => r.decisionId === decision.id);
}

/** M9.3 creates the record; this is where the block sends the user. */
export const stopRecordPath = (programId: string): string => `/learning?tab=stops&program=${programId}`;

export function missingStopRecord(
  program: Pick<Program, 'id'>,
  decisions: ProgramDecision[],
  stopRecords: StopRecord[],
): boolean {
  const latest = latestDecision(program.id, decisions);
  return latest?.decision === 'Stop' && !stopRecordFor(latest, stopRecords);
}

/**
 * FR-9.3.03. A close with no decision behind it would skip the stop record
 * altogether, so a program has to be decided before it can close.
 */
export function closeBlockers(
  program: Pick<Program, 'id' | 'status'>,
  decisions: ProgramDecision[],
  stopRecords: StopRecord[],
): string[] {
  if (program.status !== 'Active') return ['Only an active program can be closed.'];
  if (!latestDecision(program.id, decisions)) return ['Record a decision before closing this program.'];
  if (missingStopRecord(program, decisions, stopRecords)) {
    return ['The latest decision is Stop, so a stop record is needed before this program can close.'];
  }
  return [];
}

export interface CriterionDraft {
  /** Empty for a new row. */
  id: string;
  kpiId: string;
  target: string;
  actual: string;
  confidence: ConfidenceLabel;
  sourceDate: string;
  personaId: string;
}

export interface ProgramDraft {
  name: string;
  brandId: string;
  businessUnitId: string;
  ownerStakeholderId: string;
  campaignIds: string[];
  budget: string;
  reviewDate: string;
  criteria: CriterionDraft[];
}

export type DraftErrors = Record<string, string | undefined>;

export const CONFIDENCE_OPTIONS: ConfidenceLabel[] = ['Modelled', 'Judgement'];

export const emptyCriterionDraft = (): CriterionDraft => ({
  id: '',
  kpiId: '',
  target: '',
  actual: '',
  confidence: 'Modelled',
  sourceDate: '',
  personaId: '',
});

export function emptyProgramDraft(ownerStakeholderId: string, brandId = ''): ProgramDraft {
  return {
    name: '',
    brandId,
    businessUnitId: '',
    ownerStakeholderId,
    campaignIds: [],
    budget: '',
    reviewDate: '',
    criteria: [],
  };
}

export function personaOf(criterion: PersonaCriterion, seed: Pick<ProgramsSeed, 'criterionPersonas'>): string {
  return criterion.personaId ?? seed.criterionPersonas[criterion.id] ?? '';
}

/**
 * PROG-005. What a criterion is measured on, as a measure qualifier: the persona's audience
 * and the program's markets, for example "everyday kitchen shoppers (US)", never the
 * persona's own name. Falls back to the persona name when it has no audience.
 */
export function measureQualifier(
  personaId: string,
  program: Pick<Program, 'campaignIds'>,
  db: Pick<SeedDB, 'customerPersonas' | 'audiences' | 'campaigns' | 'regions'>,
): string {
  const persona = db.customerPersonas.find((p) => p.id === personaId);
  const audience = db.audiences.find((a) => a.id === persona?.audienceId);
  if (!persona || !audience) return persona?.name ?? personaId;
  const head = audience.name.split(',')[0].trim();
  const who = head.charAt(0).toLowerCase() + head.slice(1);
  const regionIds = new Set(db.campaigns.filter((c) => program.campaignIds.includes(c.id)).flatMap((c) => c.regionIds));
  const codes = db.regions.filter((r) => regionIds.has(r.id)).map((r) => r.code);
  return codes.length > 0 ? `${who} (${codes.join(', ')})` : who;
}

export function draftFromProgram(
  program: Program,
  seed: Pick<ProgramsSeed, 'criterionPersonas'>,
): ProgramDraft {
  return {
    name: program.name,
    brandId: program.brandId,
    businessUnitId: program.businessUnitId,
    ownerStakeholderId: program.ownerStakeholderId,
    campaignIds: program.campaignIds,
    /* The field is typed in the company's currency (report N2, here on /programs). */
    budget: shownAmountText(program.budget),
    reviewDate: program.reviewDate,
    criteria: program.criteria.map((c) => ({
      id: c.id,
      kpiId: c.kpiId,
      target: String(c.target),
      actual: c.actual === null ? '' : String(c.actual),
      /* Tested is earned from a test, never typed, so it is not an option here. */
      confidence: c.confidence === 'Tested' ? 'Modelled' : c.confidence,
      sourceDate: c.sourceDate,
      personaId: personaOf(c, seed),
    })),
  };
}

function criterionErrors(
  draft: CriterionDraft,
  index: number,
  kpiIds: readonly string[],
  today: string,
): DraftErrors {
  const errors: DraftErrors = {};
  const key = (field: string): string => `criteria.${index}.${field}`;
  const target = toNumber(draft.target);
  if (!draft.kpiId) errors[key('kpiId')] = 'Choose a measure.';
  else if (!kpiIds.includes(draft.kpiId)) errors[key('kpiId')] = 'This measure does not apply to the brand.';
  if (target === null || target <= 0) errors[key('target')] = 'Enter a target above zero.';
  if (draft.actual.trim() !== '') {
    if (toNumber(draft.actual) === null) errors[key('actual')] = 'Enter a number or leave this blank.';
    if (!ISO_DATE.test(draft.sourceDate)) errors[key('sourceDate')] = 'A result needs its source date.';
    else if (draft.sourceDate > today) errors[key('sourceDate')] = 'The source date cannot be in the future.';
  }
  return errors;
}

/** `status` is what the program is now: an active one cannot lose what activated it. */
export function validateProgramDraft(
  draft: ProgramDraft,
  status: Program['status'],
  edb: EnterpriseDB,
  today: string = TODAY,
): DraftErrors {
  const errors: DraftErrors = {};
  const budget = toNumber(draft.budget);
  if (!draft.name.trim()) errors.name = 'Enter a name.';
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.businessUnitId) errors.businessUnitId = 'Choose a business unit.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  if (budget === null || budget < 0) errors.budget = 'Enter a budget of zero or more.';
  else {
    const held = heldFromAmountText(draft.budget);
    const problem = Number.isNaN(held) ? 'Enter a budget of zero or more.' : amountProblem(held, { allowZero: true });
    if (problem) errors.budget = problem;
  }
  if (status === 'Active') {
    if (!draft.reviewDate) errors.reviewDate = 'An active program needs a review date.';
    if (draft.criteria.length === 0) errors.criteria = 'An active program needs at least one criterion.';
  }
  const kpiIds = draft.brandId ? kpisForBrand(draft.brandId, edb).map((k) => k.id) : [];
  draft.criteria.forEach((criterion, index) => {
    Object.assign(errors, criterionErrors(criterion, index, kpiIds, today));
  });
  const keys = draft.criteria.map((c) => `${c.kpiId}|${c.personaId}`);
  if (new Set(keys).size < keys.length) errors.criteria = 'Each measure can appear once per persona.';
  return errors;
}

export function programFromDraft(draft: ProgramDraft, id: string, before?: Program): Program {
  let next = Math.max(0, ...(before?.criteria ?? []).map((c) => sequenceOf(c.id)));
  return {
    id,
    name: draft.name.trim(),
    brandId: draft.brandId,
    businessUnitId: draft.businessUnitId,
    ownerStakeholderId: draft.ownerStakeholderId,
    campaignIds: draft.campaignIds,
    budget: heldFromAmountText(draft.budget, before?.budget),
    reviewDate: draft.reviewDate,
    status: before?.status ?? 'Draft',
    ...(before?.registeredByStakeholderId ? { registeredByStakeholderId: before.registeredByStakeholderId } : {}),
    ...(before?.activation ? { activation: before.activation } : {}),
    criteria: draft.criteria.map((c): PersonaCriterion => {
      next += c.id ? 0 : 1;
      return {
        id: c.id || `${id}-CRT-${next}`,
        kpiId: c.kpiId,
        target: Number(c.target),
        actual: c.actual.trim() === '' ? null : Number(c.actual),
        confidence: c.confidence,
        sourceDate: c.sourceDate,
        ...(c.personaId ? { personaId: c.personaId } : {}),
      };
    }),
  };
}

/** A new dated result retires the old one into the trend rather than overwriting it. */
export function supersededReadings(before: Program, after: Program): CriterionReading[] {
  return before.criteria.flatMap((old) => {
    const now = after.criteria.find((c) => c.id === old.id);
    if (!now || old.actual === null || !old.sourceDate || now.sourceDate === old.sourceDate) return [];
    return [{
      id: `RDG-${old.id}-${old.sourceDate}`,
      programId: before.id,
      criterionId: old.id,
      date: old.sourceDate,
      value: old.actual,
      simulated: false,
    }];
  });
}

/* ------------------------------------------------------------------ */
/* Review agenda                                                       */
/* ------------------------------------------------------------------ */

export function programsDueForReview(programs: Program[], today: string = TODAY): Program[] {
  const horizon = addDays(today, REVIEW_WINDOW_DAYS);
  return programs
    .filter((p) => p.status === 'Active' && p.reviewDate !== '' && p.reviewDate <= horizon)
    .sort((a, b) => a.reviewDate.localeCompare(b.reviewDate, DEFAULT_LOCALE));
}

/** FR-8.2.05. A complete test with no decision stays on the agenda until it has one. */
export function undecidedTests(tests: LoopTest[]): LoopTest[] {
  return tests.filter((t) => t.status === 'Complete' && !t.decisionId);
}

export function overdueDecisions(decisions: ProgramDecision[], today: string = TODAY): ProgramDecision[] {
  return decisions.filter((d) => followUpState(d, today) === 'Overdue');
}

/* ------------------------------------------------------------------ */
/* FR-9.2.02 Review pack                                               */
/* ------------------------------------------------------------------ */

export type TrendLabel = 'Improving' | 'Worsening' | 'Flat' | 'Not enough readings';

export interface TrendPoint {
  date: string;
  value: number;
  simulated: boolean;
}

/** Oldest first, ending on the criterion's current value. */
export function criterionTrend(criterion: ProgramCriterion, readings: CriterionReading[]): TrendPoint[] {
  const points: TrendPoint[] = readings
    .filter((r) => r.criterionId === criterion.id && r.date !== criterion.sourceDate)
    .map(({ date, value, simulated }) => ({ date, value, simulated }));
  if (criterion.actual !== null) {
    points.push({ date: criterion.sourceDate, value: criterion.actual, simulated: false });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date, DEFAULT_LOCALE));
}

export function trendLabel(points: TrendPoint[], direction: KpiDefinition['direction']): TrendLabel {
  if (points.length < 2) return 'Not enough readings';
  const last = points[points.length - 1].value;
  const previous = points[points.length - 2].value;
  const change = previous === 0 ? 0 : ((last - previous) / Math.abs(previous)) * 100;
  if (Math.abs(change) < FLAT_TREND_PCT) return 'Flat';
  return (change > 0) === (direction === 'up') ? 'Improving' : 'Worsening';
}

/** Percent of target, with the good direction taken into account. */
export function attainmentPct(
  criterion: Pick<ProgramCriterion, 'target' | 'actual'>,
  direction: KpiDefinition['direction'],
): number | null {
  const { actual, target } = criterion;
  if (actual === null || actual <= 0 || target <= 0) return null;
  return direction === 'up' ? (actual / target) * 100 : (target / actual) * 100;
}

/** FR-8.1.06. Tested is earned from a live test, and lost with it. */
export function packConfidence(
  criterion: Pick<ProgramCriterion, 'kpiId' | 'confidence'>,
  brandId: string,
  tests: LoopTest[],
): ConfidenceLabel {
  if (confidenceFor(criterion.kpiId, brandId, tests) === 'Tested') return 'Tested';
  return criterion.confidence === 'Tested' ? 'Modelled' : criterion.confidence;
}

export interface PackFigure {
  id: string;
  section: 'Criteria' | 'Trend' | 'Tests' | 'Budget';
  label: string;
  value: string;
  source: string;
  /** ISO date; empty is a gap the pack reports. */
  sourceDate: string;
}

export interface PackCriterionRow {
  id: string;
  kpiName: string;
  personaName: string;
  target: string;
  actual: string | null;
  attainmentPct: number | null;
  met: boolean | null;
  confidence: ConfidenceLabel;
  trend: TrendLabel;
  sourceDate: string;
  points: TrendPoint[];
  kpi: KpiDefinition | undefined;
}

export interface PackTestRow {
  id: string;
  name: string;
  status: LoopTest['status'];
  verdict: 'Significant' | 'Inconclusive' | 'Hidden until the end date' | 'No result yet';
  lift: string | null;
  sourceDate: string;
}

export interface ReviewPack {
  programId: string;
  generatedOn: string;
  rows: PackCriterionRow[];
  tests: PackTestRow[];
  budget: PackFigure[];
  latest: ProgramDecision | undefined;
  /** Every figure in the pack, each with its source date. */
  figures: PackFigure[];
}

export interface ReviewPackInput {
  program: Program;
  tests: LoopTest[];
  decisions: ProgramDecision[];
  entries: PoolEntry[];
  readings: CriterionReading[];
  seed: Pick<ProgramsSeed, 'criterionPersonas'>;
  edb: EnterpriseDB;
  personaName: (id: string) => string;
  today?: string;
}

function packTestRow(test: LoopTest, today: string): PackTestRow {
  /* FR-8.2.03: a pack must not leak an estimate the test monitor is hiding. */
  const shown = effectVisible(test, today);
  const result = shown ? testResult(test) : null;
  const hidden = !shown && test.status !== 'Planned';
  return {
    id: test.id,
    name: test.name,
    status: test.status,
    verdict: hidden
      ? 'Hidden until the end date'
      : !result
        ? 'No result yet'
        : result.significant
          ? 'Significant'
          : 'Inconclusive',
    lift: result ? `${result.liftPct >= 0 ? '+' : ''}${result.liftPct.toFixed(1)}%` : null,
    sourceDate: test.endDate,
  };
}

function packBudget(program: Program, entries: PoolEntry[], today: string): PackFigure[] {
  const position = programBudgetPosition(program, entries);
  const releases = entries.filter((e): e is PoolRelease => e.kind === 'Release' && e.programId === program.id);
  const applied = entries.filter(
    (e): e is PoolAllocation => e.kind === 'Allocation' && e.status === 'Approved' && e.targetProgramId === program.id,
  );
  const newest = (dates: string[]): string => [...dates].sort().pop() ?? '';
  const figure = (id: string, label: string, value: number, source: string, sourceDate: string): PackFigure => ({
    id: `${program.id}-${id}`,
    section: 'Budget',
    label,
    value: fmtCurrency(value),
    source,
    sourceDate,
  });
  return [
    figure('approved', 'Approved budget', position.approved, 'Program register', today),
    ...(releases.length > 0
      ? [figure('released', 'Released to the pool', position.released, 'Pool ledger', newest(releases.map((r) => r.recordedOn)))]
      : []),
    ...(applied.length > 0
      ? [figure('allocated', 'Allocated from the pool', position.allocatedIn, 'Pool ledger', newest(applied.map((a) => a.appliedOn ?? '')))]
      : []),
    figure('current', 'Current budget', position.current, 'Program register and pool ledger', today),
  ];
}

export function buildReviewPack(input: ReviewPackInput): ReviewPack {
  const { program, decisions, entries, readings, seed, edb, personaName, today = TODAY } = input;
  const tests = input.tests.filter((t) => t.programId === program.id);
  const figures: PackFigure[] = [];

  const rows = program.criteria.map((criterion: PersonaCriterion): PackCriterionRow => {
    const kpi = edb.kpiDefinitions.find((k) => k.id === criterion.kpiId);
    const kpiName = kpi?.name ?? criterion.kpiId;
    const persona = personaOf(criterion, seed);
    const label = persona ? `${kpiName}, ${personaName(persona)}` : kpiName;
    const direction = kpi?.direction ?? 'up';
    const points = criterionTrend(criterion, readings);
    const attainment = attainmentPct(criterion, direction);

    figures.push({
      id: `${criterion.id}-target`,
      section: 'Criteria',
      label: `${label}: target`,
      value: fmtKpiValue(criterion.target, kpi),
      source: 'Program register',
      sourceDate: today,
    });
    if (criterion.actual !== null) {
      figures.push({
        id: `${criterion.id}-actual`,
        section: 'Criteria',
        label: `${label}: actual`,
        value: fmtKpiValue(criterion.actual, kpi),
        source: kpi?.source ?? 'Program register',
        sourceDate: criterion.sourceDate,
      });
    }
    for (const point of points.filter((p) => p.date !== criterion.sourceDate)) {
      figures.push({
        id: `${criterion.id}-${point.date}`,
        section: 'Trend',
        label: `${label}: earlier reading`,
        value: fmtKpiValue(point.value, kpi),
        source: point.simulated ? 'Seeded reading (simulated)' : 'Earlier result',
        sourceDate: point.date,
      });
    }

    return {
      id: criterion.id,
      kpiName,
      personaName: persona ? personaName(persona) : '',
      target: fmtKpiValue(criterion.target, kpi),
      actual: criterion.actual === null ? null : fmtKpiValue(criterion.actual, kpi),
      attainmentPct: attainment,
      met: attainment === null ? null : attainment >= 100,
      confidence: packConfidence(criterion, program.brandId, input.tests),
      trend: trendLabel(points, direction),
      sourceDate: criterion.sourceDate,
      points,
      kpi,
    };
  });

  const testRows = tests.map((t) => packTestRow(t, today));
  for (const row of testRows.filter((r) => r.lift !== null)) {
    figures.push({
      id: `${row.id}-lift`,
      section: 'Tests',
      label: `${row.name}: lift`,
      value: row.lift ?? '',
      source: `Test ${row.id}`,
      sourceDate: row.sourceDate,
    });
  }
  const budget = packBudget(program, entries, today);
  figures.push(...budget);

  return {
    programId: program.id,
    generatedOn: today,
    rows,
    tests: testRows,
    budget,
    latest: latestDecision(program.id, decisions),
    figures,
  };
}

/** FR-9.2.02. Figures the pack cannot date. Empty is the acceptance check. */
export function undatedFigures(pack: Pick<ReviewPack, 'figures'>): PackFigure[] {
  return pack.figures.filter((f) => !ISO_DATE.test(f.sourceDate));
}

/* ------------------------------------------------------------------ */
/* FR-9.2.03 Decision form                                             */
/* ------------------------------------------------------------------ */

export const DECISION_KINDS: DecisionKind[] = ['Scale', 'Fix', 'Stop'];

export interface DecisionDraft {
  programId: string;
  /** Empty when the decision does not rest on a test. */
  testId: string;
  decision: DecisionKind | '';
  reason: string;
  evidenceLink: string;
  windowStart: string;
  windowEnd: string;
  nextReviewDate: string;
  /** Stop only. Starts from `suggestedRelease`, and the chair can change it. */
  releaseAmount: string;
}

export const testEvidencePath = (testId: string): string => `/experiments?test=${testId}`;

export function emptyDecisionDraft(
  programId: string,
  test?: Pick<LoopTest, 'id' | 'decisionId'>,
  today: string = TODAY,
): DecisionDraft {
  const linkable = test && !test.decisionId ? test.id : '';
  return {
    programId,
    testId: linkable,
    decision: '',
    reason: '',
    evidenceLink: linkable ? testEvidencePath(linkable) : '',
    windowStart: '',
    windowEnd: '',
    nextReviewDate: addDays(today, DEFAULT_FOLLOW_UP_DAYS),
    releaseAmount: '',
  };
}

/** A test can carry one decision, so only open ones are offered. */
export function linkableTests(programId: string, tests: LoopTest[]): LoopTest[] {
  return tests.filter((t) => t.programId === programId && !t.decisionId && t.status !== 'Planned');
}

const isInAppPath = (text: string): boolean => /^\/(?!\/)\S*$/.test(text.trim());

export interface DecisionContext {
  program: Program | undefined;
  tests: LoopTest[];
  decisions: ProgramDecision[];
  /** What the program holds now, from `programBudgetPosition`. */
  currentBudget: number;
  today?: string;
}

/** FR-9.2.03. Empty means the decision can be recorded. */
export function validateDecisionDraft(draft: DecisionDraft, context: DecisionContext): DraftErrors {
  const { program, tests, decisions, currentBudget, today = TODAY } = context;
  const errors: DraftErrors = {};
  if (!program) errors.programId = 'Choose a program.';
  else if (program.status !== 'Active') errors.programId = 'Only an active program can take a decision.';

  if (!draft.decision) errors.decision = 'Choose scale, fix or stop.';
  /* Report R41: a stopped (killed) program takes no later Scale or Fix. */
  const standing = program ? latestDecision(program.id, decisions) : undefined;
  if (standing?.decision === 'Stop' && draft.decision && draft.decision !== 'Stop') {
    errors.decision = `${standing.id} stopped this program on ${standing.decidedOn}, so a later ${draft.decision.toLowerCase()} is refused.`;
  }
  if (!draft.reason.trim()) errors.reason = 'Give the reason for this decision.';
  if (!draft.evidenceLink.trim()) errors.evidenceLink = 'Link the evidence.';
  else if (!isInAppPath(draft.evidenceLink)) errors.evidenceLink = 'Use an in-app path that starts with /.';

  if (!ISO_DATE.test(draft.nextReviewDate)) errors.nextReviewDate = 'Set the next review date.';
  else if (draft.nextReviewDate <= today) errors.nextReviewDate = 'The next review must be after today.';

  if (draft.testId) {
    const test = tests.find((t) => t.id === draft.testId);
    if (!test || test.programId !== draft.programId) errors.testId = 'This test belongs to another program.';
    else if (test.decisionId) errors.testId = `This test already has decision ${test.decisionId}.`;
  }

  if (draft.decision === 'Fix') {
    if (!ISO_DATE.test(draft.windowStart)) errors.windowStart = 'A fix needs a test window start date.';
    if (!ISO_DATE.test(draft.windowEnd)) errors.windowEnd = 'A fix needs a test window end date.';
    else if (draft.windowEnd <= today) errors.windowEnd = 'The test window must end after today.';
    else if (draft.windowStart && draft.windowEnd <= draft.windowStart) {
      errors.windowEnd = 'The end date must be after the start date.';
    }
  }

  if (draft.decision === 'Stop') {
    const amount = toNumber(draft.releaseAmount);
    if (program && latestDecision(program.id, decisions)?.decision === 'Stop') {
      errors.decision = 'This program is already stopped.';
    }
    if (amount === null || amount < 0) errors.releaseAmount = 'Enter the budget to release, zero or more.';
    else if (amount > currentBudget) {
      errors.releaseAmount = `This program holds ${fmtCurrency(currentBudget)}, so no more than that can be released.`;
    }
  }
  return errors;
}

export function decisionFromDraft(
  draft: DecisionDraft,
  ownerStakeholderId: string,
  today: string = TODAY,
): Omit<ProgramDecision, 'id'> {
  return {
    programId: draft.programId,
    ...(draft.testId ? { testId: draft.testId } : {}),
    decision: draft.decision as DecisionKind,
    reason: draft.reason.trim(),
    evidenceLink: draft.evidenceLink.trim(),
    decidedOn: today,
    ownerStakeholderId,
    ...(draft.decision === 'Fix'
      ? { testWindow: { startDate: draft.windowStart, endDate: draft.windowEnd } }
      : {}),
    nextReviewDate: draft.nextReviewDate,
  };
}

/* ------------------------------------------------------------------ */
/* FR-9.2.04 Reallocation                                              */
/* ------------------------------------------------------------------ */

export function nextPoolId(entries: PoolEntry[], prefix: 'REL' | 'ALC'): string {
  const used = entries.filter((e) => e.id.startsWith(prefix)).map((e) => sequenceOf(e.id));
  return `${prefix}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
}

/**
 * FIN-004 and PROG-002. One reallocation ledger: line moves on /finance and pool allocations
 * on /programs share the MOV- numbering, so the next record of either kind takes the number
 * after every move and allocation already held.
 */
export const MOVE_ID_PREFIX = 'MOV';
export function nextMoveId(ids: readonly string[]): string {
  const used = ids.filter((id) => id.startsWith(`${MOVE_ID_PREFIX}-`)).map(sequenceOf);
  return `${MOVE_ID_PREFIX}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
}

/** The two kinds of record the one ledger holds, as both pages name them. */
export type LedgerKind = 'Line move' | 'Pool allocation';

export function releaseFromDecision(
  decision: Pick<ProgramDecision, 'id' | 'programId' | 'decidedOn' | 'ownerStakeholderId'>,
  program: Pick<Program, 'brandId'>,
  amount: number,
  id: string,
): PoolRelease {
  return {
    id,
    kind: 'Release',
    sourceBrandId: program.brandId,
    programId: decision.programId,
    decisionId: decision.id,
    amount,
    recordedOn: decision.decidedOn,
    recordedByStakeholderId: decision.ownerStakeholderId,
  };
}

/**
 * What a stop should release: the budget not yet committed, which is also what
 * M9.3 prefills on the stop record, capped by what the program holds now.
 */
export function suggestedRelease(program: Program, currentBudget: number, db: SeedDB): number {
  return Math.max(0, Math.min(currentBudget, unspentBudget(program, db)));
}

export interface BudgetPosition {
  approved: number;
  released: number;
  allocatedIn: number;
  current: number;
}

/** Only an approved allocation counts: nothing moves while it waits. */
export function programBudgetPosition(
  program: Pick<Program, 'id' | 'budget'>,
  entries: PoolEntry[],
): BudgetPosition {
  let released = 0;
  let allocatedIn = 0;
  for (const entry of entries) {
    if (entry.kind === 'Release' && entry.programId === program.id) released += entry.amount;
    if (entry.kind === 'Allocation' && entry.status === 'Approved' && entry.targetProgramId === program.id) {
      allocatedIn += entry.amount;
    }
  }
  return {
    approved: program.budget,
    released,
    allocatedIn,
    current: program.budget - released + allocatedIn,
  };
}

export interface PoolBalance {
  brandId: string;
  released: number;
  allocated: number;
  /** Set aside for an allocation in approval, so it cannot be promised twice. */
  held: number;
  available: number;
}

/** The pool is central, but each pound remembers the brand it came from (SC-14). */
export function poolBalances(entries: PoolEntry[]): PoolBalance[] {
  const byBrand = new Map<string, PoolBalance>();
  const balance = (brandId: string): PoolBalance => {
    const found = byBrand.get(brandId);
    if (found) return found;
    const created = { brandId, released: 0, allocated: 0, held: 0, available: 0 };
    byBrand.set(brandId, created);
    return created;
  };
  /* A send-back holds nothing: the money is available again until the proposer resubmits. */
  for (const entry of entries) {
    const row = balance(entry.sourceBrandId);
    if (entry.kind === 'Release') row.released += entry.amount;
    else if (entry.status === 'Approved') row.allocated += entry.amount;
    else if (entry.status === 'In approval') row.held += entry.amount;
  }
  return [...byBrand.values()].map((row) => ({ ...row, available: row.released - row.allocated - row.held }));
}

export function poolTotals(balances: PoolBalance[]): Omit<PoolBalance, 'brandId'> {
  return balances.reduce(
    (sum, row) => ({
      released: sum.released + row.released,
      allocated: sum.allocated + row.allocated,
      held: sum.held + row.held,
      available: sum.available + row.available,
    }),
    { released: 0, allocated: 0, held: 0, available: 0 },
  );
}

/** Money applied to the test reserve, by brand. */
export function testReserveAllocated(entries: PoolEntry[], brandId?: string): number {
  return entries.reduce(
    (sum, e) =>
      e.kind === 'Allocation' &&
      e.status === 'Approved' &&
      e.target === 'Test reserve' &&
      (!brandId || e.targetBrandId === brandId)
        ? sum + e.amount
        : sum,
    0,
  );
}

/** Only a live program whose standing decision is Scale can take pool money. */
export function scalingPrograms(programs: Program[], decisions: ProgramDecision[]): Program[] {
  return programs.filter(
    (p) => p.status === 'Active' && latestDecision(p.id, decisions)?.decision === 'Scale',
  );
}

/**
 * FR-9.2.04 and SC-14, one rule for /finance and /programs (FIN-002): above the limit,
 * or between brands whatever the amount, money waits on the CFO. Exactly at the limit is
 * not above it. The CMO proposes and holds no gate. 'Enterprise' stays a gate only so a
 * row stored before this rule can still be decided.
 */
export function approvalsRequired(
  allocation: Pick<PoolAllocation, 'amount' | 'sourceBrandId' | 'targetBrandId'>,
  limit: number,
): PoolGate[] {
  return allocation.amount > limit || allocation.sourceBrandId !== allocation.targetBrandId ? ['CFO'] : [];
}

type NamedPerson = { role: string; name: string; brandIds: readonly string[] };

/** The person who holds the CFO gate, by name. */
export const cfoHolderName = (people: readonly NamedPerson[]): string | undefined =>
  narrowestHolder(people.filter((p) => p.role === CFO_ROLE))?.name;

/**
 * FIN-002. The one sentence /finance and /programs both show for the rule above, for
 * example "Above €51,354, or between brands, a move needs CFO approval (Chief Executive,
 * Meridian Consumer Group, acting as CFO). The CMO proposes."
 */
export function moveApprovalNote(limit: number, people: readonly NamedPerson[]): string {
  const who = cfoHolderName(people) ?? `the ${CFO_ROLE} role`;
  return `Above ${fmtCurrency(limit)}, or between brands, a move needs CFO approval (${who}, acting as CFO). The ${REVIEW_CHAIR_ROLE} proposes.`;
}

/**
 * Gap noted 7 Dec (U-62). The live limit an allocation is checked against, what the month's
 * related allocations between the same brands already used of it, and what is left before the
 * CFO, each in the company's reporting currency: "The limit is €46,685 on Budget governance;
 * €9,337 already allocated between these brands this month leaves €37,348."
 */
export function poolLimitNote(limit: number, related: number): string {
  const money = (held: number): string => fmtMoneyIn(held, HELD_CURRENCY);
  const left = Math.max(0, limit - related);
  return related > 0
    ? `The limit is ${money(limit)} on Budget governance; ${money(related)} already allocated between these brands this month leaves ${money(left)}.`
    : `The limit is ${money(limit)} on Budget governance; nothing is allocated between these brands this month yet.`;
}

export interface AllocationDraft {
  sourceBrandId: string;
  target: AllocationTarget;
  targetProgramId: string;
  reserveBrandId: string;
  amount: string;
  reason: string;
}

export const emptyAllocationDraft = (): AllocationDraft => ({
  sourceBrandId: '',
  target: 'Program',
  targetProgramId: '',
  reserveBrandId: '',
  amount: '',
  reason: '',
});

export function targetBrandOf(draft: AllocationDraft, programs: Program[]): string {
  if (draft.target === 'Test reserve') return draft.reserveBrandId;
  return programs.find((p) => p.id === draft.targetProgramId)?.brandId ?? '';
}

export function validateAllocationDraft(
  draft: AllocationDraft,
  entries: PoolEntry[],
  programs: Program[],
  decisions: ProgramDecision[],
): DraftErrors {
  const errors: DraftErrors = {};
  const amount = toNumber(draft.amount);
  const available = poolBalances(entries).find((b) => b.brandId === draft.sourceBrandId)?.available ?? 0;
  if (!draft.sourceBrandId) errors.sourceBrandId = 'Choose the pool money to draw on.';
  if (draft.target === 'Program') {
    if (!draft.targetProgramId) errors.targetProgramId = 'Choose a scaling program.';
    else if (!scalingPrograms(programs, decisions).some((p) => p.id === draft.targetProgramId)) {
      errors.targetProgramId = 'Only a program with a standing Scale decision can take pool money.';
    }
  } else if (!draft.reserveBrandId) {
    errors.reserveBrandId = 'Choose the brand whose test reserve this tops up.';
  }
  if (amount === null || amount <= 0) errors.amount = 'Enter an amount above zero.';
  else if (draft.sourceBrandId && amount > available) {
    errors.amount = `Only ${fmtCurrency(available)} of this money is available.`;
  }
  if (!draft.reason.trim()) errors.reason = 'Give the reason for this allocation.';
  return errors;
}

/** Above a gate the record is a request: it holds the money but moves none of it. */
/**
 * Report R22. Pool allocations from the same source brand to the same target brand in the same
 * month count together toward the CFO limit, so splitting one cannot avoid it.
 */
export function relatedAllocationTotal(
  entries: readonly PoolEntry[],
  pair: Pick<PoolAllocation, 'sourceBrandId' | 'targetBrandId'>,
  on: string,
  excludeId?: string,
): number {
  const period = on.slice(0, 7);
  return entries
    .filter((e): e is PoolAllocation => e.kind === 'Allocation')
    .filter((e) => e.id !== excludeId && e.status === 'Approved')
    .filter((e) => e.sourceBrandId === pair.sourceBrandId && e.targetBrandId === pair.targetBrandId && e.proposedOn.slice(0, 7) === period)
    .reduce((total, e) => total + e.amount, 0);
}

export function allocationFromDraft(
  draft: AllocationDraft,
  context: { id: string; limit: number; programs: Program[]; proposerId: string; today?: string; entries?: readonly PoolEntry[] },
): PoolAllocation {
  const { id, limit, programs, proposerId, today = TODAY, entries = [] } = context;
  const base = {
    amount: Number(draft.amount),
    sourceBrandId: draft.sourceBrandId,
    targetBrandId: targetBrandOf(draft, programs),
  };
  const related = relatedAllocationTotal(entries, base, today, id);
  const gates = approvalsRequired({ ...base, amount: base.amount + related }, limit);
  return {
    ...base,
    id,
    kind: 'Allocation',
    target: draft.target,
    ...(draft.target === 'Program' ? { targetProgramId: draft.targetProgramId } : {}),
    reason: draft.reason.trim(),
    status: gates.length > 0 ? 'In approval' : 'Approved',
    approvals: gates.map((gate) => ({ gate, status: 'Pending' })),
    proposedOn: today,
    proposedByStakeholderId: proposerId,
    ...(gates.length === 0 ? { appliedOn: today } : {}),
  };
}

export type GateResult = { ok: true; patch: Partial<PoolAllocation>; event?: DecisionEvent } | { ok: false; error: string };

export interface GateContext {
  role: AppRole;
  actorId: string;
  note: string;
  programs: Program[];
  decisions: ProgramDecision[];
  today?: string;
}

/**
 * One gate, one decision. The money moves only when the last pending gate is approved. The
 * CFO may also send it back with a note (XC-015): nothing moves and its proposer resubmits.
 */
export function decideGate(
  allocation: PoolAllocation,
  gate: PoolGate,
  verdict: 'Approved' | 'Rejected' | 'Changes requested',
  context: GateContext,
): GateResult {
  /* XC-001: the proposer is told of the decision; ALLOCATION_NOTICE_PREFIX's row says who. */
  const told = (outcome: string): DecisionEvent =>
    ({ notice: ALLOCATION_NOTICE_PREFIX, kind: 'decided', subjectId: allocation.id, actorId: context.actorId, outcome });
  const { role, actorId, note, programs, decisions, today = TODAY } = context;
  if (!canDecideGate(role, gate)) {
    return { ok: false, error: `${gate === 'CFO' ? 'CFO' : 'Enterprise'} approval sits with the ${CFO_ROLE} role.` };
  }
  if (isOwnDecision(actorId, allocation.proposedByStakeholderId)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (allocation.status !== 'In approval' || !allocation.approvals.some((a) => a.gate === gate && a.status === 'Pending')) {
    return { ok: false, error: 'This approval has already been decided.' };
  }
  /* Report R20: one person never decides both gates of a move. */
  const twice = otherGateDecidedBy(allocation.approvals, gate, actorId);
  if (twice) return { ok: false, error: twice };
  if (verdict === 'Rejected' && !note.trim()) return { ok: false, error: 'Give the reason for rejecting this.' };
  if (verdict === 'Changes requested') {
    if (!note.trim()) return { ok: false, error: 'Say what needs to change.' };
    return { ok: true, patch: { status: 'Changes requested', decisionNote: note.trim(), decidedByStakeholderId: actorId }, event: told(verdict) };
  }
  if (
    verdict === 'Approved' &&
    allocation.target === 'Program' &&
    !scalingPrograms(programs, decisions).some((p) => p.id === allocation.targetProgramId)
  ) {
    return { ok: false, error: 'The target program no longer has a standing Scale decision.' };
  }
  const approvals = allocation.approvals.map((a) =>
    a.gate === gate
      ? { ...a, status: verdict, decidedByStakeholderId: actorId, decidedOn: today, ...(note.trim() ? { note: note.trim() } : {}) }
      : a,
  );
  if (verdict === 'Rejected') return { ok: true, patch: { approvals, status: 'Rejected', decisionNote: note.trim(), decidedByStakeholderId: actorId }, event: told(verdict) };
  const done = approvals.every((a) => a.status === 'Approved');
  return { ok: true, patch: { approvals, ...(done ? { status: 'Approved' as const, appliedOn: today, decidedByStakeholderId: actorId } : {}) }, event: told(done ? 'Approved' : 'Signed') };
}

/**
 * XC-015. The proposer resubmits an allocation the CFO sent back: the same record with the
 * values as edited, routed afresh. Only its proposer may, and only while changes are requested.
 */
export function resubmitAllocation(
  allocation: PoolAllocation,
  draft: AllocationDraft,
  context: { actorId: string; limit: number; programs: Program[]; today?: string; entries?: readonly PoolEntry[] },
): GateResult {
  if (allocation.status !== 'Changes requested') return { ok: false, error: 'Only an allocation sent back for changes can be resubmitted.' };
  if (allocation.proposedByStakeholderId !== context.actorId) return { ok: false, error: 'Only the person who proposed this allocation resubmits it.' };
  const fresh = allocationFromDraft(draft, {
    id: allocation.id, limit: context.limit, programs: context.programs, proposerId: allocation.proposedByStakeholderId, today: context.today, entries: context.entries,
  });
  return { ok: true, patch: { ...fresh, decisionNote: undefined, decidedByStakeholderId: undefined } };
}

/** The draft an allocation sent back reopens with. */
export function draftFromAllocation(allocation: PoolAllocation): AllocationDraft {
  return {
    sourceBrandId: allocation.sourceBrandId,
    target: allocation.target,
    targetProgramId: allocation.targetProgramId ?? '',
    reserveBrandId: allocation.target === 'Test reserve' ? allocation.targetBrandId : '',
    amount: String(allocation.amount),
    reason: allocation.reason,
  };
}

/** WF-005: a recorded program decision opens the decision history for its owner. */
export const PROGRAM_DECISION_PREFIX = 'NTF-PRG-DEC-';
/** WF-005: a pool allocation waiting on the CFO, or decided, opens Program review > Reallocation. */
export const ALLOCATION_NOTICE_PREFIX = 'NTF-ALC-';

/**
 * WF-005 steps 1 and 2 on /programs: a pool allocation that waits on the CFO reaches the CFO,
 * and the CFO's decision reaches whoever proposed it, the same rule and wording as a move.
 */
export function allocationNotices(
  allocation: PoolAllocation,
  event: 'proposed' | 'decided',
  ctx: {
    people: readonly { id: string; role: string; name: string; brandIds: readonly string[] }[];
    actorId: string;
    target: string;
    brandName: (id: string) => string;
    limit: number;
    existingIds: ReadonlySet<string>;
    at: string;
  },
): Notification[] {
  const { people, actorId, target, brandName, limit, existingIds, at } = ctx;
  const fresh = (base: string): string => {
    let id = base;
    for (let n = 2; existingIds.has(id); n += 1) id = `${base}-${n}`;
    return id;
  };
  const make = (to: string, message: string, kind: Notification['notifKind']): Notification => ({
    id: fresh(`${ALLOCATION_NOTICE_PREFIX}${allocation.id}-${to}`),
    recipientStakeholderId: to, notifKind: kind, subjectEntity: 'Budget', subjectId: allocation.id, message, read: false, at, createdAt: at, updatedAt: at,
  });
  const amount = fmtCurrency(allocation.amount);
  if (event === 'proposed') {
    if (allocation.status !== 'In approval') return [];
    const cfo = narrowestHolder(people.filter((p) => p.role === CFO_ROLE));
    if (!cfo || cfo.id === allocation.proposedByStakeholderId) return [];
    const proposer = people.find((p) => p.id === allocation.proposedByStakeholderId)?.name ?? 'The CMO';
    const why = allocation.sourceBrandId !== allocation.targetBrandId ? 'between brands' : `above ${fmtCurrency(limit)}`;
    return [make(cfo.id, `${proposer} asks you to approve pool allocation ${allocation.id}: ${amount} from the ${brandName(allocation.sourceBrandId)} pool to ${target} (CFO approval: ${why}).`, 'approval-due')];
  }
  const to = allocation.proposedByStakeholderId;
  if (!to || to === actorId || allocation.status === 'In approval') return [];
  const actor = people.find((p) => p.id === actorId)?.name ?? 'The CFO';
  const note = (allocation.decisionNote ?? allocation.approvals.find((a) => a.note)?.note)?.replace(/[.\s]+$/, '');
  const message = allocation.status === 'Approved'
    ? `${allocation.id} was approved by ${actor} and applied: ${amount} moved to ${target}.`
    : allocation.status === 'Changes requested'
      ? `${allocation.id} needs changes: ${note ?? ''}. Nothing moved.`
      : `${allocation.id} was rejected by ${actor}${note ? `: ${note}` : ''}. Nothing moved.`;
  return [make(to, message, 'assignment')];
}

/**
 * WF-005 step 4. The program's owner hears the decision: "Stop decision recorded for
 * Brightwash seasonal programme; €23,343 released to the pool. Follow-up due Jan 20, 2027."
 * Nobody is told of their own decision.
 */
export function programDecisionNotice(input: {
  decision: Pick<ProgramDecision, 'id' | 'decision' | 'nextReviewDate' | 'ownerStakeholderId'>;
  program: Pick<Program, 'id' | 'name' | 'ownerStakeholderId'>;
  released: number;
  at: string;
}): Notification | null {
  const { decision, program, released, at } = input;
  const to = program.ownerStakeholderId;
  if (!to || to === decision.ownerStakeholderId) return null;
  const money = released > 0 ? `; ${fmtCurrency(released)} released to the pool` : '';
  return {
    id: `${PROGRAM_DECISION_PREFIX}${decision.id}-${to}`,
    recipientStakeholderId: to,
    notifKind: 'assignment',
    subjectEntity: 'Budget',
    subjectId: program.id,
    message: `${decision.decision} decision recorded for ${program.name}${money}. Follow-up due ${fmtDate(decision.nextReviewDate)}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/* ------------------------------------------------------------------ */
/* FR-9.2.05 Decision history                                          */
/* ------------------------------------------------------------------ */

export type FollowUpState = 'Overdue' | 'Outcome recorded' | 'Awaiting review';

export function followUpState(
  decision: Pick<ProgramDecision, 'outcome' | 'nextReviewDate'>,
  today: string = TODAY,
): FollowUpState {
  if (decision.outcome?.trim()) return 'Outcome recorded';
  return decision.nextReviewDate < today ? 'Overdue' : 'Awaiting review';
}

export function validateOutcome(text: string): string | undefined {
  return text.trim() ? undefined : 'Say what happened at the review.';
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const READING_DAYS_BACK = [84, 56, 28];

function buildReadings(loop: LoopSeed): CriterionReading[] {
  return loop.programs.flatMap((program) =>
    program.criteria.flatMap((criterion) => {
      const { actual } = criterion;
      if (actual === null) return [];
      const step = 0.03 + 0.07 * stableFraction(`${criterion.id}-step`);
      const sign = stableFraction(`${criterion.id}-sign`) < 0.65 ? -1 : 1;
      return READING_DAYS_BACK.map((back, index): CriterionReading => {
        const date = addDays(criterion.sourceDate, -back);
        return {
          id: `RDG-${criterion.id}-${date}`,
          programId: program.id,
          criterionId: criterion.id,
          date,
          value: Math.round(actual * (1 + sign * step * (READING_DAYS_BACK.length - index)) * 100) / 100,
          simulated: true,
        };
      });
    }),
  );
}

function buildPool(loop: LoopSeed, db: SeedDB): { pool: PoolEntry[]; approvalLimit: number } {
  const stops = loop.decisions.filter((d) => d.decision === 'Stop');
  const releases = stops.flatMap((decision, index): PoolRelease[] => {
    const program = loop.programs.find((p) => p.id === decision.programId);
    if (!program) return [];
    const record = stopRecordFor(decision, loop.stopRecords);
    const amount = record?.budgetReleased ?? unspentBudget(program, db);
    return [releaseFromDecision(decision, program, amount, `REL-${String(index + 1).padStart(3, '0')}`)];
  });
  const total = releases.reduce((sum, r) => sum + r.amount, 0);
  const approvalLimit = roundTo(total * 0.25, 5000);
  const [first] = releases;
  const scaling = scalingPrograms(loop.programs, loop.decisions)[0];
  if (!first || !scaling) return { pool: releases, approvalLimit };

  /* FIN-004 and PROG-002: pool allocations are numbered in the one MOV- ledger, after the
     line moves /finance seeds (MOV-001 to MOV-003). */
  const reserve: PoolAllocation = {
    id: 'MOV-004',
    kind: 'Allocation',
    sourceBrandId: first.sourceBrandId,
    target: 'Test reserve',
    targetBrandId: first.sourceBrandId,
    amount: roundTo(first.amount * 0.1, 1000),
    reason: 'Tops up the test reserve so the next round of tests is funded.',
    status: 'Approved',
    approvals: [],
    proposedOn: demoDate(-16),
    proposedByStakeholderId: first.recordedByStakeholderId,
    appliedOn: demoDate(-16),
  };
  const amount = roundTo(approvalLimit * 1.2, 1000);
  const pending: PoolAllocation = {
    id: 'MOV-005',
    kind: 'Allocation',
    sourceBrandId: first.sourceBrandId,
    target: 'Program',
    targetProgramId: scaling.id,
    targetBrandId: scaling.brandId,
    amount,
    reason: `The test behind ${scaling.name} beat its target, so released budget moves to it.`,
    status: 'In approval',
    approvals: approvalsRequired(
      { amount, sourceBrandId: first.sourceBrandId, targetBrandId: scaling.brandId },
      approvalLimit,
    ).map((gate) => ({ gate, status: 'Pending' })),
    proposedOn: demoDate(-2),
    proposedByStakeholderId: first.recordedByStakeholderId,
  };
  return { pool: [pending, reserve, ...releases], approvalLimit };
}

const cache = new Map<DemoPackId, ProgramsSeed>();

export function getProgramsSeed(pack: DemoPackId = activeDemoPackId()): ProgramsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const loop = getLoopSeed(pack);
  const firstCriterion = loop.programs.find((p) => p.criteria.length > 0)?.criteria[0];
  const firstPersona = db.customerPersonas[0];
  const built: ProgramsSeed = {
    ...buildPool(loop, db),
    readings: buildReadings(loop),
    criterionPersonas: firstCriterion && firstPersona ? { [firstCriterion.id]: firstPersona.id } : {},
  };
  cache.set(pack, built);
  return built;
}

/** Program kind for the register, from the brand's model and its lead campaign. */
export function programKindOf(
  program: Pick<Program, 'brandId' | 'campaignIds'>,
  campaigns: Pick<Campaign, 'id' | 'campaignType'>[],
  edb: EnterpriseDB = getEnterpriseDB(),
): string {
  const lead = campaigns.find((c) => c.id === program.campaignIds[0]);
  return programKind(businessModelOf(program.brandId, edb), lead?.campaignType);
}
