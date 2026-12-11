/**
 * X5 Partners and Agency Management: every rule the pages show, as pure functions,
 * and the records only this module owns.
 *
 * An agency stays where it is. Contract, scope, fee terms, owner and status sit in
 * an overlay keyed by agency id, because `Agency` has no such fields.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - an agency with no contract reference, which takes no new tasks (FR-X5.01)
 *   - a latest quarter below the exit threshold, which raises a review (FR-X5.02)
 *   - a fee waiting on an unconfirmed outcome, which is held (FR-X5.03)
 *   - an exit date inside 90 days, which raises a reminder (FR-X5.05)
 *
 * The rule that blocks a task lives in `agencyTaskBlockReason` in execution.ts, where
 * tasks are built. The approved-asset rule lives in src/lib/agencyScope.ts.
 */

import { shownToHeld } from '@/lib/money';
import { amountProblem } from '@/lib/approvalLimits';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Notification, SeedDB } from '@/data/types';
import type { AgencyScope } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { reasonProblem } from '@/lib/decisionConfirm';
import { fmtDate } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import { ALL_BRAND_ROLES, agencyTaskBlockReason, daysBetween, type ExecutionTask } from './execution';
import { businessModelOf, getEnterpriseDB, kpisForBrand } from './index';
import { getLoopSeed } from './loop';
import { addDays, type DraftErrors } from './programs';
import {
  SCORECARD_PERIODS, cellFor, currentKpi, fmtKpiValue, getScorecardSeed, scorecardAccess,
  type CellRef, type GovernedTileView, type ScorecardCell, type ScorecardContext,
} from './scorecard';
import { stableFraction } from './strategy';
import { OWN_DECISION_REFUSAL, isOwnDecision, verdictNoteProblem, type ReviewVerdict } from './orgApproval';
import type { BusinessModel, EnterpriseDB, KpiDefinition } from './types';

export const AGENCY_COLLECTIONS = {
  records: 'agencies.records',
  scorecards: 'agencies.scorecards',
  fees: 'agencies.fees',
  tasks: 'agencies.tasks',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles that do not exist map to their nearest `AppRole`. */
export const AGENCY_MANAGER_ROLE: AppRole = 'Campaign Manager';
export const PROCUREMENT_ROLE: AppRole = 'Executive';
export const MAJOR_PARTNER_ROLE: AppRole = 'CMO';
export const AGENCY_LEAD_ROLE: AppRole = 'Agency User';

/**
 * XC-020, AGY-002. The Platform Admin configures the platform and reads the agencies: it
 * edits no record, holds no contract and decides no major partner.
 */
export const AGENCY_EDIT_ROLES: readonly AppRole[] = [AGENCY_MANAGER_ROLE, MAJOR_PARTNER_ROLE];
/** Procurement holds contracts, so the agency manager cannot clear the block alone. */
export const CONTRACT_EDIT_ROLES: readonly AppRole[] = [PROCUREMENT_ROLE, MAJOR_PARTNER_ROLE];
export const MAJOR_PARTNER_ROLES: readonly AppRole[] = [MAJOR_PARTNER_ROLE];
/** Who reads every manager's task list. Reading is all the Platform Admin does with it. */
export const TASK_OVERVIEW_ROLES: readonly AppRole[] = [MAJOR_PARTNER_ROLE, 'Platform Admin'];
/** AGY-002. Who is told a fee was released, besides the agency manager and the agency's lead. */
export const FINANCE_ROLE = 'Finance Analyst';

export const ROLE_NOTE =
  'The Campaign Manager is the agency manager and edits records. The Executive stands in for procurement and holds contracts, the CMO decides the status of major partners, and an Agency User is the agency lead who submits results.';

export interface AgencyActor {
  role: AppRole;
  stakeholderId: string;
  brandIds: readonly string[];
}

/* ------------------------------------------------------------------ */
/* FR-X5.01 Agency record                                              */
/* ------------------------------------------------------------------ */

export const AGENCY_STATUSES = ['Active', 'Under review', 'Exiting', 'Inactive'] as const;
export type AgencyStatus = (typeof AGENCY_STATUSES)[number];

export const AGENCY_SERVICES = ['ABM', 'Events', 'Content', 'Media', 'Creators', 'Retail'] as const;
export type AgencyService = (typeof AGENCY_SERVICES)[number];

/** Scenario coverage for X5: B2B runs ABM, events and content, B2C media, creators and retail. */
const SERVICES_BY_MODEL: Record<BusinessModel, readonly AgencyService[]> = {
  B2B: ['ABM', 'Events', 'Content'],
  B2C: ['Media', 'Creators', 'Retail'],
  mixed: AGENCY_SERVICES,
};

export const servicesForModel = (model: BusinessModel): readonly AgencyService[] => SERVICES_BY_MODEL[model];

/** Agency scope is per brand, and what an agency does can differ by brand. */
export interface AgencyScopeLine {
  brandId: string;
  services: AgencyService[];
}

export interface AgencyRecord {
  /** The agency id. */
  id: string;
  name: string;
  /** Empty blocks new campaign tasks. */
  contractReference: string;
  scope: AgencyScopeLine[];
  feeTerms: string;
  ownerStakeholderId: string;
  status: AgencyStatus;
  majorPartner: boolean;
  /** ISO date. Empty when none is set. */
  renewalDate: string;
  /** ISO date. Empty when none is set. */
  exitDate: string;
  /**
   * Report R30. A rate change waiting on approval: the fee terms stay as they were until
   * someone other than the person who raised it approves it.
   */
  pendingFeeTerms?: PendingRateChange;
}

/** Report R30. A change to an agency's fee terms, held until another person approves it. */
export interface PendingRateChange {
  terms: string;
  raisedByStakeholderId: string;
  raisedAt: string;
}

export const hasContract = (record: Pick<AgencyRecord, 'contractReference'>): boolean => record.contractReference.trim() !== '';

export const servicesOf = (record: Pick<AgencyRecord, 'scope'>): AgencyService[] =>
  AGENCY_SERVICES.filter((service) => record.scope.some((line) => line.services.includes(service)));

/** SC-16: rights are per scope, so a manager reaches the agencies of their brands or their own. */
export function agencyVisibleTo(record: Pick<AgencyRecord, 'scope' | 'ownerStakeholderId'>, actor: AgencyActor): boolean {
  return (
    ALL_BRAND_ROLES.includes(actor.role) ||
    record.ownerStakeholderId === actor.stakeholderId ||
    record.scope.some((line) => actor.brandIds.includes(line.brandId))
  );
}

export const canEditAgency = (record: Pick<AgencyRecord, 'scope' | 'ownerStakeholderId'>, actor: AgencyActor): boolean =>
  AGENCY_EDIT_ROLES.includes(actor.role) && agencyVisibleTo(record, actor);

export const canEditContract = (role: AppRole): boolean => CONTRACT_EDIT_ROLES.includes(role);

/**
 * AGY-002. An outcome fee is the agency manager's decision: the person who owns the
 * agency, and the CMO as well for a major partner. A role alone is not enough.
 */
export const canDecideFee = (
  record: Pick<AgencyRecord, 'ownerStakeholderId' | 'majorPartner'>,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
): boolean =>
  (actor.stakeholderId !== '' && actor.stakeholderId === record.ownerStakeholderId) ||
  (record.majorPartner && actor.role === MAJOR_PARTNER_ROLE);

/**
 * Report R30. Who may release a fee: whoever decides it, procurement (the Chief Executive)
 * and the Marketing Finance Analyst, so a fee whose outcome the agency manager confirmed is
 * released by someone else.
 */
export const canReleaseFee = (
  record: Pick<AgencyRecord, 'ownerStakeholderId' | 'majorPartner'>,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
): boolean => canDecideFee(record, actor) || actor.role === FINANCE_ROLE || actor.role === PROCUREMENT_ROLE;

const feeDeciders = (record: Pick<AgencyRecord, 'majorPartner'>): string =>
  record.majorPartner ? 'the agency manager or the CMO' : 'the agency manager';

/** A major partner's status is the CMO's call. */
export const canChangeStatus = (record: Pick<AgencyRecord, 'majorPartner'>, role: AppRole): boolean =>
  AGENCY_EDIT_ROLES.includes(role) && (!record.majorPartner || MAJOR_PARTNER_ROLES.includes(role));

export interface AgencyListScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** A brand matches on scope, a region on the agency, a business unit through its campaigns. */
export function agencyInScope(
  record: Pick<AgencyRecord, 'scope'>,
  regionIds: readonly string[],
  campaigns: readonly Pick<Campaign, 'businessUnitId'>[],
  scope: AgencyListScope,
): boolean {
  return (
    (!scope.brandId || record.scope.some((line) => line.brandId === scope.brandId)) &&
    (!scope.regionId || regionIds.includes(scope.regionId)) &&
    (!scope.businessUnitId || campaigns.some((c) => c.businessUnitId === scope.businessUnitId))
  );
}

/** An agency only sees campaigns it holds an activity on, so a task can only join one of those. */
export const assignableCampaigns = <T extends Pick<Campaign, 'brandId' | 'status'>>(record: AgencyRecord, assigned: readonly T[]): T[] =>
  assigned.filter((campaign) => agencyTaskBlockReason(record, campaign) === null);

/** FR-X5.01. Why the agency can take no new task at all. Null when it can take one. */
export function assignmentBlock(record: AgencyRecord, assigned: readonly Pick<Campaign, 'brandId' | 'status'>[]): string | null {
  if (assignableCampaigns(record, assigned).length > 0) return null;
  const [first] = assigned;
  return first ? agencyTaskBlockReason(record, first) : `${record.name} holds no campaign to add a task to.`;
}

export type AgencyDraft = Omit<AgencyRecord, 'id'>;

export const draftFromAgency = ({ id: _id, ...fields }: AgencyRecord): AgencyDraft => ({
  ...fields,
  scope: fields.scope.map((line) => ({ ...line, services: [...line.services] })),
});

export function validateAgencyDraft(draft: AgencyDraft, modelOf: (brandId: string) => BusinessModel): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the agency.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  if (!draft.feeTerms.trim()) errors.feeTerms = 'Set out the fee terms.';
  if (draft.status === 'Exiting' && !draft.exitDate) errors.exitDate = 'An exiting agency needs an exit date.';
  if (draft.scope.length === 0) errors.scope = 'Put the agency in scope for at least one brand.';
  else if (draft.scope.some((line) => line.services.length === 0)) errors.scope = 'Choose a service for every brand in scope.';
  else if (draft.scope.some((line) => line.services.some((s) => !servicesForModel(modelOf(line.brandId)).includes(s)))) {
    errors.scope = 'A brand can only take the services of its business model.';
  }
  return errors;
}

/** What this actor may change. A contract or status they do not hold stays as it was. */
export function agencyPatch(draft: AgencyDraft, before: AgencyRecord, role: AppRole, actorId = '', at: string = DEMO_NOW_ISO): Partial<AgencyRecord> {
  /* Report R30: a changed rate is held for someone else's approval; the terms stay as they were. */
  const terms = draft.feeTerms.trim();
  const rateChanged = terms !== before.feeTerms.trim();
  return {
    ...draft,
    name: draft.name.trim(),
    feeTerms: before.feeTerms,
    pendingFeeTerms: rateChanged ? { terms, raisedByStakeholderId: actorId, raisedAt: at } : before.pendingFeeTerms,
    contractReference: canEditContract(role) ? draft.contractReference.trim() : before.contractReference,
    status: canChangeStatus(before, role) ? draft.status : before.status,
    majorPartner: MAJOR_PARTNER_ROLES.includes(role) ? draft.majorPartner : before.majorPartner,
  };
}

/**
 * Report R63. A new agency starts under review, with no contract: its people have no
 * access (src/lib/agencyAccess.ts) until procurement enters the contract.
 */
export const blankAgencyDraft = (ownerStakeholderId: string): AgencyDraft => ({
  name: '', contractReference: '', scope: [], feeTerms: '', ownerStakeholderId,
  status: 'Under review', majorPartner: false, renewalDate: '', exitDate: '',
});

/** Report R63. Who adds an agency to the roster: the agency manager and the CMO. */
export const canAddAgency = (role: AppRole): boolean => AGENCY_EDIT_ROLES.includes(role);

/**
 * Report R63. What procurement changes on a record it does not otherwise edit: the
 * contract reference and its dates, nothing else. Anyone without the contract gets nothing.
 */
export function contractPatch(draft: Pick<AgencyDraft, 'contractReference' | 'renewalDate' | 'exitDate'>, role: AppRole): Partial<AgencyRecord> {
  if (!canEditContract(role)) return {};
  return { contractReference: draft.contractReference.trim(), renewalDate: draft.renewalDate, exitDate: draft.exitDate };
}

/* ------------------------------------------------------------------ */
/* FR-X5.02 Scorecard                                                  */
/* ------------------------------------------------------------------ */

export const SCORE_MEASURES = ['delivery', 'quality', 'cost', 'outcome'] as const;
export type ScoreMeasure = (typeof SCORE_MEASURES)[number];

export const MEASURE_LABELS: Record<ScoreMeasure, string> = {
  delivery: 'Delivery', quality: 'Quality', cost: 'Cost', outcome: 'Outcome',
};

export const DEFAULT_WEIGHTS: Readonly<Record<ScoreMeasure, number>> = { delivery: 30, quality: 30, cost: 15, outcome: 25 };

/** A weighted score under this opens a review of the agency. */
export const EXIT_THRESHOLD = 60;

export interface AgencyScorecard {
  /** `agencyId:quarter`, so a quarter can only be scored once. */
  id: string;
  agencyId: string;
  /** `2026-Q2` */
  quarter: string;
  /** 0 to 100 */
  scores: Record<ScoreMeasure, number>;
  /** Percentages that add up to 100. */
  weights: Record<ScoreMeasure, number>;
  note: string;
  scoredByStakeholderId: string;
}

export const scorecardId = (agencyId: string, quarter: string): string => `${agencyId}:${quarter}`;

export function weightedScore(card: Pick<AgencyScorecard, 'scores' | 'weights'>): number {
  const sum = SCORE_MEASURES.reduce((total, m) => total + card.scores[m] * card.weights[m], 0);
  return Math.round(sum / 10) / 10;
}

export const belowExitThreshold = (card: Pick<AgencyScorecard, 'scores' | 'weights'>, threshold: number = EXIT_THRESHOLD): boolean =>
  weightedScore(card) < threshold;

export const quarterOf = (iso: string): string => `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;

/** Newest first: the quarter in progress, then the `count` before it. */
export function recentQuarters(count: number, today: string = TODAY): string[] {
  const start = quarterOf(today);
  let year = Number(start.slice(0, 4));
  let quarter = Number(start.slice(-1));
  return Array.from({ length: count + 1 }, () => {
    const label = `${year}-Q${quarter}`;
    quarter -= 1;
    if (quarter === 0) [year, quarter] = [year - 1, 4];
    return label;
  });
}

const byQuarterDesc = (a: Pick<AgencyScorecard, 'quarter'>, b: Pick<AgencyScorecard, 'quarter'>): number => {
  const [left, right] = [b.quarter, a.quarter];
  return left.localeCompare(right, DEFAULT_LOCALE);
};

export const scorecardsOf = (agencyId: string, cards: readonly AgencyScorecard[]): AgencyScorecard[] =>
  cards.filter((c) => c.agencyId === agencyId).sort(byQuarterDesc);

export const latestScorecard = (agencyId: string, cards: readonly AgencyScorecard[]): AgencyScorecard | undefined =>
  scorecardsOf(agencyId, cards)[0];

export interface ScorecardDraft {
  quarter: string;
  scores: Record<ScoreMeasure, string>;
  weights: Record<ScoreMeasure, string>;
  note: string;
}

const asText = (values: Readonly<Record<ScoreMeasure, number>>): Record<ScoreMeasure, string> => ({
  delivery: String(values.delivery), quality: String(values.quality), cost: String(values.cost), outcome: String(values.outcome),
});

export const emptyScorecardDraft = (quarter: string): ScorecardDraft => ({
  quarter, scores: { delivery: '', quality: '', cost: '', outcome: '' }, weights: asText(DEFAULT_WEIGHTS), note: '',
});

export const draftFromScorecard = (card: AgencyScorecard): ScorecardDraft => ({
  quarter: card.quarter, scores: asText(card.scores), weights: asText(card.weights), note: card.note,
});

const isNumber = (text: string): boolean => text.trim() !== '' && Number.isFinite(Number(text));

export function validateScorecardDraft(draft: ScorecardDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.quarter) errors.quarter = 'Choose a quarter.';
  for (const measure of SCORE_MEASURES) {
    const value = Number(draft.scores[measure]);
    if (!isNumber(draft.scores[measure]) || value < 0 || value > 100) {
      errors[`score-${measure}`] = `Score ${MEASURE_LABELS[measure].toLowerCase()} from 0 to 100.`;
    }
  }
  const weights = SCORE_MEASURES.map((m) => draft.weights[m]);
  if (!weights.every(isNumber) || weights.some((w) => Number(w) < 0)) errors.weights = 'Enter a weight for every measure.';
  else if (weights.reduce((sum, w) => sum + Number(w), 0) !== 100) errors.weights = 'The weights must add up to 100.';
  return errors;
}

export function scorecardFromDraft(agencyId: string, draft: ScorecardDraft, scoredByStakeholderId: string): AgencyScorecard {
  const numbers = (text: Record<ScoreMeasure, string>): Record<ScoreMeasure, number> => ({
    delivery: Number(text.delivery), quality: Number(text.quality), cost: Number(text.cost), outcome: Number(text.outcome),
  });
  return {
    id: scorecardId(agencyId, draft.quarter), agencyId, quarter: draft.quarter,
    scores: numbers(draft.scores), weights: numbers(draft.weights), note: draft.note.trim(), scoredByStakeholderId,
  };
}

/* ------------------------------------------------------------------ */
/* FR-X5.03 Outcome-linked fees                                        */
/* ------------------------------------------------------------------ */

export type FeeState = 'Held' | 'Payable' | 'Not earned' | 'Released';

/** A payment tied to one M8.3 measure, for one brand and one scorecard period. */
export interface AgencyFee {
  id: string;
  agencyId: string;
  brandId: string;
  label: string;
  /** Dictionary KPI id in the scorecard. */
  kpiId: string;
  periodId: string;
  /** What the outcome must reach, in the KPI's own unit. */
  target: number;
  amount: number;
  /** The agency lead's reported result. It informs the check and never confirms it. */
  submittedValue: number | null;
  submittedNote: string;
  submittedByStakeholderId: string;
  submittedAt: string;
  /** Empty until the agency manager confirms the outcome. */
  confirmedByStakeholderId: string;
  confirmedAt: string;
  releasedByStakeholderId: string;
  releasedAt: string;
  /** AGY-002. The optional note given in the release confirm (AGY-001: the required reason on an early release). */
  releaseNote?: string;
  /** AGY-001. Released while still held, before its outcome was confirmed; the CMO was told. */
  releasedBeforeOutcome?: boolean;
  /**
   * Report R30. Who added the fee. A fee added in the app waits on approval by someone else
   * (the CMO or procurement) before its outcome can be confirmed or it can be released.
   * Seeded fees carry none and stand approved.
   */
  addedByStakeholderId?: string;
  approvedByStakeholderId?: string;
  approvedAt?: string;
  /** Report R30, R39. Set when the approver sends the fee back or rejects it, with the reason. */
  approvalReturn?: { verdict: Exclude<ReviewVerdict, 'Approved'>; byStakeholderId: string; note: string; at: string };
}

/** Report R30. Who approves a fee or a rate change: the CMO or procurement, never the person who added it. */
export const FEE_APPROVER_ROLES: readonly AppRole[] = [MAJOR_PARTNER_ROLE, PROCUREMENT_ROLE];

/** Report R30. A fee added in the app that nobody else has approved yet. */
export const feeAwaitsApproval = (fee: Pick<AgencyFee, 'addedByStakeholderId' | 'approvedByStakeholderId'>): boolean =>
  Boolean(fee.addedByStakeholderId) && !fee.approvedByStakeholderId;

export const FEE_AWAITS_APPROVAL = 'This fee waits on approval by the CMO or procurement, someone other than the person who added it.';

/** Report R30. Why this person cannot decide this fee's approval, or null. */
export function feeApprovalBlock(
  fee: Pick<AgencyFee, 'addedByStakeholderId' | 'approvedByStakeholderId' | 'approvalReturn'>,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
): string | null {
  if (!feeAwaitsApproval(fee)) return 'This fee is not waiting on approval.';
  if (fee.approvalReturn?.verdict === 'Rejected') return 'This fee was rejected.';
  if (isOwnDecision(actor.stakeholderId, fee.addedByStakeholderId)) return OWN_DECISION_REFUSAL;
  return FEE_APPROVER_ROLES.includes(actor.role) ? null : 'Only the CMO or procurement approves an agency fee.';
}

/** Report R30, R39. Approve, send back or reject a fee someone else added; the last two say why. */
export function decideFeeApproval(
  fee: AgencyFee,
  verdict: ReviewVerdict,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
  note: string,
  at: string = DEMO_NOW_ISO,
): FeeResult {
  const blocked = feeApprovalBlock(fee, actor);
  if (blocked) return { ok: false, reason: blocked };
  const problem = verdictNoteProblem(verdict, note);
  if (problem) return { ok: false, reason: problem };
  return verdict === 'Approved'
    ? { ok: true, patch: { approvedByStakeholderId: actor.stakeholderId, approvedAt: at, approvalReturn: undefined } }
    : { ok: true, patch: { approvalReturn: { verdict, byStakeholderId: actor.stakeholderId, note: note.trim(), at } } };
}

/** Report R30. Why this person cannot decide the agency's pending rate change, or null. */
export function rateChangeBlock(
  record: Pick<AgencyRecord, 'pendingFeeTerms'>,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
): string | null {
  if (!record.pendingFeeTerms) return 'No rate change is waiting.';
  if (isOwnDecision(actor.stakeholderId, record.pendingFeeTerms.raisedByStakeholderId)) return OWN_DECISION_REFUSAL;
  return FEE_APPROVER_ROLES.includes(actor.role) ? null : 'Only the CMO or procurement approves a rate change.';
}

/** Report R30. Approving applies the new terms; rejecting (with a reason) leaves the old ones. */
export function decideRateChange(
  record: Pick<AgencyRecord, 'pendingFeeTerms' | 'feeTerms'>,
  verdict: 'Approved' | 'Rejected',
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
  note: string,
): { ok: true; patch: Partial<AgencyRecord> } | { ok: false; reason: string } {
  const blocked = rateChangeBlock(record, actor);
  if (blocked) return { ok: false, reason: blocked };
  const problem = verdictNoteProblem(verdict, note);
  if (problem) return { ok: false, reason: problem };
  return verdict === 'Approved'
    ? { ok: true, patch: { feeTerms: record.pendingFeeTerms?.terms ?? record.feeTerms, pendingFeeTerms: undefined } }
    : { ok: true, patch: { pendingFeeTerms: undefined } };
}

export type KpiDirection = KpiDefinition['direction'];

export const feeCellRef = (fee: Pick<AgencyFee, 'kpiId' | 'brandId' | 'periodId'>): CellRef => ({
  kpiId: fee.kpiId, dimension: 'brand', rowKey: fee.brandId, periodId: fee.periodId,
});

/** Why the scorecard cannot verify this outcome yet. Null when a measured figure stands. */
export function outcomeGap(cell: Pick<ScorecardCell, 'value' | 'confidence'>): string | null {
  if (cell.value === null) return 'The scorecard has no figure for this outcome in this period.';
  return cell.confidence === 'Judgement' ? 'The scorecard figure is a manual judgement, not a measured outcome.' : null;
}

export const outcomeConfirmed = (fee: Pick<AgencyFee, 'confirmedByStakeholderId'>): boolean => fee.confirmedByStakeholderId !== '';

export function targetMet(fee: Pick<AgencyFee, 'target'>, value: number | null, direction: KpiDirection): boolean {
  if (value === null) return false;
  return direction === 'up' ? value >= fee.target : value <= fee.target;
}

/** FR-X5.03. Unverified means held, however good the reported number looks. */
export function feeState(
  fee: Pick<AgencyFee, 'target' | 'confirmedByStakeholderId' | 'releasedAt'>,
  cell: Pick<ScorecardCell, 'value' | 'confidence'>,
  direction: KpiDirection,
): FeeState {
  if (fee.releasedAt) return 'Released';
  if (outcomeGap(cell) !== null || !outcomeConfirmed(fee)) return 'Held';
  return targetMet(fee, cell.value, direction) ? 'Payable' : 'Not earned';
}

export function feeHoldReason(
  fee: Pick<AgencyFee, 'confirmedByStakeholderId'>,
  cell: Pick<ScorecardCell, 'value' | 'confidence'>,
): string | null {
  return outcomeGap(cell) ?? (outcomeConfirmed(fee) ? null : 'The outcome is waiting for the agency manager to confirm it.');
}

export type FeeResult = { ok: true; patch: Partial<AgencyFee> } | { ok: false; reason: string };

export function confirmOutcome(
  fee: AgencyFee,
  record: Pick<AgencyRecord, 'ownerStakeholderId' | 'majorPartner'>,
  cell: Pick<ScorecardCell, 'value' | 'confidence'>,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
  at: string = DEMO_NOW_ISO,
): FeeResult {
  if (!canDecideFee(record, actor)) return { ok: false, reason: `Only ${feeDeciders(record)} can confirm this outcome.` };
  if (feeAwaitsApproval(fee)) return { ok: false, reason: FEE_AWAITS_APPROVAL };
  if (outcomeConfirmed(fee)) return { ok: false, reason: 'This outcome is already confirmed.' };
  const gap = outcomeGap(cell);
  return gap ? { ok: false, reason: gap } : { ok: true, patch: { confirmedByStakeholderId: actor.stakeholderId, confirmedAt: at } };
}

/** AGY-001. What releasing a held fee asks for. */
export const EARLY_RELEASE_ASK = 'Give a reason to release it before the outcome is confirmed; the CMO is told.';

export function releaseFee(
  fee: AgencyFee,
  record: Pick<AgencyRecord, 'ownerStakeholderId' | 'majorPartner'>,
  cell: Pick<ScorecardCell, 'value' | 'confidence'>,
  direction: KpiDirection,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
  at: string = DEMO_NOW_ISO,
  note: string = '',
): FeeResult {
  if (!canReleaseFee(record, actor)) return { ok: false, reason: `Only ${feeDeciders(record)}, procurement or the Marketing Finance Analyst can release this fee.` };
  if (feeAwaitsApproval(fee)) return { ok: false, reason: FEE_AWAITS_APPROVAL };
  /* Report R30: the person who confirmed the outcome does not also release the payment. */
  if (isOwnDecision(actor.stakeholderId, fee.confirmedByStakeholderId)) {
    return { ok: false, reason: 'You confirmed this outcome, so someone else releases the fee.' };
  }
  const state = feeState(fee, cell, direction);
  /* AGY-001 (decided): a held fee may be released before its outcome is confirmed, with a reason. */
  if (state === 'Held') {
    const problem = reasonProblem(note, true);
    if (problem) {
      const hold = feeHoldReason(fee, cell) ?? 'This fee is held.';
      return { ok: false, reason: note.trim() === '' ? `${hold} ${EARLY_RELEASE_ASK}` : problem };
    }
    return { ok: true, patch: { releasedByStakeholderId: actor.stakeholderId, releasedAt: at, releaseNote: note.trim(), releasedBeforeOutcome: true } };
  }
  if (state === 'Not earned') return { ok: false, reason: 'The confirmed outcome missed the target, so this fee is not earned.' };
  if (state === 'Released') return { ok: false, reason: 'This fee is already released.' };
  const kept = note.trim();
  return { ok: true, patch: { releasedByStakeholderId: actor.stakeholderId, releasedAt: at, ...(kept ? { releaseNote: kept } : {}) } };
}

/** An agency lead reports on its own fees only, and only until the outcome is confirmed. */
export function submitResult(
  fee: AgencyFee,
  input: { value: string; note: string },
  agency: AgencyScope | null,
  stakeholderId: string,
  at: string = DEMO_NOW_ISO,
): FeeResult {
  if (!agency || agency.agencyId !== fee.agencyId) return { ok: false, reason: 'Only the agency on this fee can submit its result.' };
  if (outcomeConfirmed(fee)) return { ok: false, reason: 'This outcome is confirmed, so the result is closed.' };
  if (!isNumber(input.value)) return { ok: false, reason: 'Enter the result as a number.' };
  return {
    ok: true,
    patch: { submittedValue: Number(input.value), submittedNote: input.note.trim(), submittedByStakeholderId: stakeholderId, submittedAt: at },
  };
}

/** "Release €26,775 to Saltmarsh Creative for …?" The amount reads as on the fee's row. */
export const feeAmountText = (fee: Pick<AgencyFee, 'amount'>, currency: string): string =>
  fmtKpiValue({ format: 'currency' }, fee.amount, currency);

export const releaseNoticeId = (feeId: string, recipientId: string): string => `NTF-FEE-RELEASED-${feeId}-${recipientId}`;

interface NoticePerson {
  id: string;
  role: string;
  agencyId?: string;
}

/**
 * AGY-002. Who is told a fee was released: the agency manager, the Marketing Finance
 * Analyst and the agency's own lead. The person who released it is not told their own act.
 */
export function releaseRecipients(
  fee: Pick<AgencyFee, 'agencyId'> & Partial<Pick<AgencyFee, 'releasedBeforeOutcome'>>,
  record: Pick<AgencyRecord, 'ownerStakeholderId'>,
  people: readonly NoticePerson[],
  actorId: string,
): string[] {
  const finance = people.find((p) => p.role === FINANCE_ROLE);
  const lead = people.find((p) => p.role === AGENCY_LEAD_ROLE && p.agencyId === fee.agencyId);
  /* AGY-001: a fee released before its outcome was confirmed also reaches the CMO. */
  const cmo = fee.releasedBeforeOutcome ? people.find((p) => p.role === MAJOR_PARTNER_ROLE) : undefined;
  const ids = [record.ownerStakeholderId, finance?.id, lead?.id, cmo?.id].filter((id): id is string => !!id && id !== actorId);
  return [...new Set(ids)];
}

/** "<fee> for <agency> was released by <name> on Oct 31, 2026: €26,775." */
export function releaseNotices(input: {
  fee: Pick<AgencyFee, 'id' | 'label' | 'agencyId' | 'amount'> & Partial<Pick<AgencyFee, 'releasedBeforeOutcome' | 'releaseNote'>>;
  record: Pick<AgencyRecord, 'name' | 'ownerStakeholderId'>;
  currency: string;
  people: readonly NoticePerson[];
  actor: { id: string; name: string };
  at?: string;
}): Notification[] {
  const { fee, record, currency, people, actor, at = DEMO_NOW_ISO } = input;
  const message = fee.releasedBeforeOutcome
    ? `${fee.label} for ${record.name} was released by ${actor.name} on ${fmtDate(at)} before its outcome was confirmed: ${feeAmountText(fee, currency)}. Reason: ${fee.releaseNote ?? ''}`
    : `${fee.label} for ${record.name} was released by ${actor.name} on ${fmtDate(at)}: ${feeAmountText(fee, currency)}.`;
  return releaseRecipients(fee, record, people, actor.id).map((recipientId) => ({
    id: releaseNoticeId(fee.id, recipientId),
    recipientStakeholderId: recipientId,
    notifKind: 'assignment',
    subjectEntity: 'Agency',
    subjectId: fee.agencyId,
    message,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  }));
}

export interface FeeDraft {
  label: string;
  brandId: string;
  kpiId: string;
  periodId: string;
  target: string;
  amount: string;
}

export const emptyFeeDraft = (record: Pick<AgencyRecord, 'scope'>): FeeDraft => ({
  label: '', brandId: record.scope[0]?.brandId ?? '', kpiId: '', periodId: SCORECARD_PERIODS[0].id, target: '', amount: '',
});

export function validateFeeDraft(draft: FeeDraft, record: Pick<AgencyRecord, 'scope'>, edb: EnterpriseDB): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.label.trim()) errors.label = 'Name the fee.';
  if (!record.scope.some((line) => line.brandId === draft.brandId)) errors.brandId = 'Choose a brand this agency is in scope for.';
  if (!draft.kpiId) errors.kpiId = 'Link the fee to an outcome measure.';
  else if (!kpisForBrand(draft.brandId, edb).some((k) => k.id === draft.kpiId)) errors.kpiId = 'This measure does not apply to this brand.';
  if (!draft.periodId) errors.periodId = 'Choose a period.';
  if (!isNumber(draft.target) || Number(draft.target) <= 0) errors.target = 'Enter a target above zero.';
  if (!isNumber(draft.amount) || Number(draft.amount) <= 0) errors.amount = 'Enter an amount above zero.';
  else {
    /* Report R30: a fee of any size was accepted; the shared single-amount ceiling applies here too. */
    const tooBig = amountProblem(Math.round(shownToHeld(Number(draft.amount), 'USD')));
    if (tooBig) errors.amount = tooBig;
  }
  return errors;
}

/** Report R30: a fee added in the app names who added it, so it waits on someone else's approval. */
export const feeFromDraft = (agencyId: string, draft: FeeDraft, addedByStakeholderId?: string): Omit<AgencyFee, 'id'> => ({
  agencyId, brandId: draft.brandId, label: draft.label.trim(), kpiId: draft.kpiId, periodId: draft.periodId,
  target: Number(draft.target), amount: Math.round(shownToHeld(Number(draft.amount), 'USD')),
  submittedValue: null, submittedNote: '', submittedByStakeholderId: '', submittedAt: '',
  confirmedByStakeholderId: '', confirmedAt: '', releasedByStakeholderId: '', releasedAt: '',
  ...(addedByStakeholderId ? { addedByStakeholderId } : {}),
});

/* ------------------------------------------------------------------ */
/* FR-X5.05 Renewal and exit calendar                                  */
/* ------------------------------------------------------------------ */

export const REMINDER_DAYS = 90;

export type ContractDateKind = 'Renewal' | 'Exit';

export interface ContractDate {
  id: string;
  agencyId: string;
  agencyName: string;
  kind: ContractDateKind;
  /** ISO date */
  date: string;
  daysAway: number;
  inWindow: boolean;
}

export function withinReminder(date: string, today: string = TODAY): boolean {
  if (!date) return false;
  const days = daysBetween(today, date);
  return days >= 0 && days <= REMINDER_DAYS;
}

export function contractDates(
  records: readonly Pick<AgencyRecord, 'id' | 'name' | 'renewalDate' | 'exitDate'>[],
  today: string = TODAY,
): ContractDate[] {
  return records
    .flatMap((record) =>
      ([['Renewal', record.renewalDate], ['Exit', record.exitDate]] as const).flatMap(([kind, date]) =>
        date
          ? [{
              id: `${record.id}:${kind}`, agencyId: record.id, agencyName: record.name, kind, date,
              daysAway: daysBetween(today, date), inWindow: withinReminder(date, today),
            }]
          : [],
      ),
    )
    .sort((a, b) => a.daysAway - b.daysAway);
}

/** `YYYY-MM` plus or minus some months. */
export function shiftMonth(month: string, by: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
}

/** One month as Monday-first weeks. A null is a day of the month before or after. */
export function monthGrid(month: string): (string | null)[][] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/* ------------------------------------------------------------------ */
/* The agency manager's task list (FR-X5.02, FR-X5.05)                 */
/* ------------------------------------------------------------------ */

export type ManagerTaskKind = 'Scorecard review' | 'Exit reminder' | 'Renewal reminder';
export type ManagerTaskStatus = 'Open' | 'Done';

/** The id carries the event, so a task is raised once however many times the rule runs. */
export interface AgencyManagerTask {
  id: string;
  agencyId: string;
  kind: ManagerTaskKind;
  title: string;
  assigneeStakeholderId: string;
  /** ISO date */
  dueOn: string;
  status: ManagerTaskStatus;
  /** ISO timestamp */
  raisedAt: string;
  /** AGY-003. What the review decided, in the words of whoever marked it done. */
  outcomeNote?: string;
  doneByStakeholderId?: string;
  /** ISO timestamp */
  doneAt?: string;
}

export const REVIEW_DUE_DAYS = 14;

export const reviewTaskId = (agencyId: string, quarter: string): string => `AGT-REVIEW-${agencyId}-${quarter}`;
export const reminderTaskId = (agencyId: string, kind: ContractDateKind, date: string): string =>
  `AGT-${kind.toUpperCase()}-${agencyId}-${date}`;

/**
 * FR-X5.02 and FR-X5.05, the pattern of `connectorAlertsDue`: what should exist and
 * does not yet. A Done task still counts as raised, so finishing one never re-raises it.
 */
export function agencyTasksDue(
  records: readonly AgencyRecord[],
  cards: readonly AgencyScorecard[],
  stored: readonly Pick<AgencyManagerTask, 'id'>[],
  today: string = TODAY,
): AgencyManagerTask[] {
  const raised = new Set(stored.map((t) => t.id));
  const base = { status: 'Open', raisedAt: DEMO_NOW_ISO } as const;
  const due = records.flatMap((record): AgencyManagerTask[] => {
    const latest = latestScorecard(record.id, cards);
    const review: AgencyManagerTask[] = latest && belowExitThreshold(latest)
      ? [{
          ...base,
          id: reviewTaskId(record.id, latest.quarter),
          agencyId: record.id,
          kind: 'Scorecard review',
          title: `Review ${record.name}: ${latest.quarter} scored ${weightedScore(latest).toFixed(1)}, below the exit threshold of ${EXIT_THRESHOLD}`,
          assigneeStakeholderId: record.ownerStakeholderId,
          dueOn: addDays(today, REVIEW_DUE_DAYS),
        }]
      : [];
    const reminders = contractDates([record], today)
      .filter((d) => d.inWindow)
      .map((d): AgencyManagerTask => ({
        ...base,
        id: reminderTaskId(record.id, d.kind, d.date),
        agencyId: record.id,
        kind: d.kind === 'Exit' ? 'Exit reminder' : 'Renewal reminder',
        title: `${record.name}: ${d.kind.toLowerCase()} date ${fmtDate(d.date)} is ${d.daysAway} days away`,
        assigneeStakeholderId: record.ownerStakeholderId,
        dueOn: d.date,
      }));
    return [...review, ...reminders];
  });
  return due.filter((t) => t.assigneeStakeholderId !== '' && !raised.has(t.id));
}

export const alertIdOf = (taskId: string): string => `NTF-${taskId}`;

/** The same event reaches the manager's bell, once per task. */
export function agencyAlertsDue(
  tasks: readonly AgencyManagerTask[],
  notifications: readonly Pick<Notification, 'id'>[],
): Notification[] {
  const sent = new Set(notifications.map((n) => n.id));
  return tasks
    .filter((t) => t.status === 'Open' && !sent.has(alertIdOf(t.id)))
    .map((t) => ({
      id: alertIdOf(t.id),
      recipientStakeholderId: t.assigneeStakeholderId,
      notifKind: 'assignment',
      subjectEntity: 'Agency',
      subjectId: t.agencyId,
      message: t.title,
      read: false,
      at: t.raisedAt,
      createdAt: t.raisedAt,
      updatedAt: t.raisedAt,
    }));
}

/** Moved dates leave a reminder pointing at nothing, so saving the record closes it. */
export const staleReminders = (
  record: Pick<AgencyRecord, 'id' | 'exitDate' | 'renewalDate'>,
  tasks: readonly AgencyManagerTask[],
): AgencyManagerTask[] =>
  tasks.filter(
    (t) =>
      t.agencyId === record.id &&
      t.status === 'Open' &&
      ((t.kind === 'Exit reminder' && t.dueOn !== record.exitDate) ||
        (t.kind === 'Renewal reminder' && t.dueOn !== record.renewalDate)),
  );

/** The manager sees their own list. The CMO and the admin see everyone's; the admin only reads it. */
export const managerTaskList = (
  tasks: readonly AgencyManagerTask[],
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
): AgencyManagerTask[] =>
  TASK_OVERVIEW_ROLES.includes(actor.role) ? [...tasks] : tasks.filter((t) => t.assigneeStakeholderId === actor.stakeholderId);

/** AGY-003. The task's own assignee, the agency manager, closes it, and the CMO may. */
export const canCompleteManagerTask = (
  task: Pick<AgencyManagerTask, 'assigneeStakeholderId'>,
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>,
): boolean =>
  (actor.stakeholderId !== '' && actor.stakeholderId === task.assigneeStakeholderId) || actor.role === MAJOR_PARTNER_ROLE;

/** The toast: "Review Rio Verde Comunicação marked done". */
export const taskDoneText = (task: Pick<AgencyManagerTask, 'kind'>, agencyName: string): string =>
  task.kind === 'Scorecard review' ? `Review ${agencyName} marked done` : `${agencyName} ${task.kind.toLowerCase()} marked done`;

export const taskDoneNoticeId = (taskId: string): string => `NTF-DONE-${taskId}`;

export type CompleteTaskResult =
  | { ok: true; patch: Partial<AgencyManagerTask>; notifications: Notification[]; readIds: string[] }
  | { ok: false; reason: string };

/**
 * AGY-003. Marking a task done records what it decided. When someone other than the
 * assignee closes it, the assignee is told, and their open bell item is cleared either way.
 */
export function completeManagerTask(input: {
  task: AgencyManagerTask;
  actor: Pick<AgencyActor, 'role' | 'stakeholderId'>;
  actorName: string;
  note: string;
  notifications: readonly Pick<Notification, 'id' | 'read'>[];
  at?: string;
}): CompleteTaskResult {
  const { task, actor, actorName, notifications, at = DEMO_NOW_ISO } = input;
  if (!canCompleteManagerTask(task, actor)) return { ok: false, reason: 'Only the agency manager on this task or the CMO can mark it done.' };
  if (task.status === 'Done') return { ok: false, reason: 'This task is already done.' };
  const note = input.note.trim();
  const problem = reasonProblem(note, true);
  if (problem) return { ok: false, reason: problem };
  const byOther = actor.stakeholderId !== task.assigneeStakeholderId;
  const notice: Notification[] = byOther
    ? [{
        id: taskDoneNoticeId(task.id),
        recipientStakeholderId: task.assigneeStakeholderId,
        notifKind: 'assignment',
        subjectEntity: 'Agency',
        subjectId: task.agencyId,
        message: `${task.title} was marked done by ${actorName} on ${fmtDate(at)}: ${note}${/[.!?]$/.test(note) ? '' : '.'}`,
        read: false,
        at,
        createdAt: at,
        updatedAt: at,
      }]
    : [];
  const open = notifications.find((n) => n.id === alertIdOf(task.id) && !n.read);
  return {
    ok: true,
    patch: { status: 'Done', outcomeNote: note, doneByStakeholderId: actor.stakeholderId, doneAt: at },
    notifications: notice,
    readIds: open ? [open.id] : [],
  };
}

/* ------------------------------------------------------------------ */
/* FR-X5.04 Agency workspace                                           */
/* ------------------------------------------------------------------ */

export const workspaceCampaigns = <T extends Pick<Campaign, 'id'>>(campaigns: readonly T[], agency: AgencyScope | null): T[] =>
  agency ? campaigns.filter((c) => agency.campaignIds.has(c.id)) : [];

/** Its own tasks only: a shared campaign also carries other agencies' work. */
export const workspaceTasks = (tasks: readonly ExecutionTask[], agency: AgencyScope | null): ExecutionTask[] =>
  agency?.agencyId
    ? tasks.filter((t) => t.agencyId === agency.agencyId && agency.campaignIds.has(t.campaignId))
    : [];

export const workspaceFees = (fees: readonly AgencyFee[], agency: AgencyScope | null): AgencyFee[] =>
  agency?.agencyId ? fees.filter((f) => f.agencyId === agency.agencyId) : [];

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

export interface AgencyTileInput {
  records: readonly AgencyRecord[];
  cards: readonly AgencyScorecard[];
  heldFees: number;
  today?: string;
}

/** AGY-001. Each risk tile opens its own list, filtered to the rows it counts. */
export type AgencyFocus = 'no-contract' | 'below-threshold' | 'held' | 'exits';

export const TILE_FOCUS: Readonly<Record<string, { focus: AgencyFocus; tab: string }>> = {
  'Agencies under contract': { focus: 'no-contract', tab: 'roster' },
  'Below the exit threshold': { focus: 'below-threshold', tab: 'scorecards' },
  'Fees held': { focus: 'held', tab: 'fees' },
  [`Exits within ${REMINDER_DAYS} days`]: { focus: 'exits', tab: 'renewals' },
};

export const FOCUS_LABEL: Record<AgencyFocus, string> = {
  'no-contract': 'agencies without a contract reference',
  'below-threshold': 'agencies below the exit threshold',
  held: 'fees held',
  exits: `exits within ${REMINDER_DAYS} days`,
};

export function agencyTiles({ records, cards, heldFees, today = TODAY }: AgencyTileInput): GovernedTileView[] {
  const contracted = records.filter(hasContract).length;
  const below = records.filter((r) => {
    const latest = latestScorecard(r.id, cards);
    return latest !== undefined && belowExitThreshold(latest);
  }).length;
  const exits = contractDates(records, today).filter((d) => d.kind === 'Exit' && d.inWindow).length;
  const common = {
    trend: null,
    confidence: 'Modelled',
    periodLabel: `As of ${fmtDate(today)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Seeded records, simulated clock',
    stale: false,
    unitLabel: 'per agency',
  } as const;
  return [
    {
      ...common,
      name: 'Agencies under contract',
      definition: 'Share of the agencies in this view with a contract reference. An agency without one cannot receive new campaign tasks.',
      valueText: records.length > 0 ? `${((contracted / records.length) * 100).toFixed(1)}%` : 'No agencies',
      status: contracted < records.length ? 'Off track' : 'On track',
    },
    {
      ...common,
      name: 'Below the exit threshold',
      definition: `Agencies whose latest quarter has a weighted score under ${EXIT_THRESHOLD}. Each raises one review task for its agency manager.`,
      valueText: String(below),
      status: below > 0 ? 'At risk' : 'On track',
    },
    {
      ...common,
      name: 'Fees held',
      definition: 'Outcome-linked fees waiting on an unverified outcome. Nothing is paid until the agency manager confirms the outcome against the scorecard.',
      unitLabel: 'per fee',
      valueText: String(heldFees),
      status: heldFees > 0 ? 'At risk' : 'On track',
    },
    {
      ...common,
      name: `Exits within ${REMINDER_DAYS} days`,
      definition: `Agencies with an exit date in the next ${REMINDER_DAYS} days. Each puts a reminder on the agency manager's task list.`,
      valueText: String(exits),
      status: exits > 0 ? 'At risk' : 'On track',
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface AgenciesSeed {
  records: AgencyRecord[];
  scorecards: AgencyScorecard[];
  fees: AgencyFee[];
  /** Empty: the rule raises every task, so the trigger is real on first open. */
  tasks: AgencyManagerTask[];
}

const SERVICE_MATCH: Record<AgencyService, RegExp> = {
  ABM: /developer|public-affairs|hcp/,
  Events: /event|congress/,
  Content: /content|creative|film|education|localisation|relations/,
  Media: /media|paid|out-of-home|programmatic/,
  Creators: /creative|social|film/,
  Retail: /retail/,
};

function seedServices(capabilities: readonly string[], model: BusinessModel): AgencyService[] {
  const allowed = servicesForModel(model);
  const matched = allowed.filter((service) => capabilities.some((c) => SERVICE_MATCH[service].test(c)));
  return matched.length > 0 ? matched : [allowed[0]];
}

function brandsWorkedOn(db: SeedDB, agencyId: string): string[] {
  const campaignIds = new Set(db.campaignActivities.filter((a) => a.agencyId === agencyId).map((a) => a.campaignId));
  const brandIds = [...new Set(db.campaigns.filter((c) => campaignIds.has(c.id)).map((c) => c.brandId))];
  return brandIds.length > 0 ? brandIds : [db.brands[0].id];
}

/** Reads every seeded figure, so a fee resolves the same way here and on the page. */
export function scorecardContextFor(pack: DemoPackId = activeDemoPackId()): ScorecardContext {
  const seed = getScorecardSeed(pack);
  return {
    facts: [...seed.facts, ...seed.judgements],
    dictionary: seed.dictionary,
    tests: getLoopSeed(pack).tests,
    refreshLog: seed.refreshLog,
    edb: getEnterpriseDB(pack),
    access: scorecardAccess('CMO', getPackDB(pack)),
  };
}

const CLOSED_PERIOD = SCORECARD_PERIODS[1].id;

/** The measures with a real figure for the brand: a fee on nothing proves nothing. */
function measuredKpis(brandId: string, ctx: ScorecardContext): KpiDefinition[] {
  return kpisForBrand(brandId, ctx.edb).filter(
    (kpi) => outcomeGap(cellFor(ctx, feeCellRef({ kpiId: kpi.id, brandId, periodId: CLOSED_PERIOD }))) === null,
  );
}

function seedFee(id: string, record: AgencyRecord, kpi: KpiDefinition, ctx: ScorecardContext, label: string): AgencyFee {
  const brandId = record.scope[0].brandId;
  const value = cellFor(ctx, feeCellRef({ kpiId: kpi.id, brandId, periodId: CLOSED_PERIOD })).value ?? 0;
  return {
    ...feeFromDraft(record.id, {
      label, brandId, kpiId: kpi.id, periodId: CLOSED_PERIOD,
      target: (value * (kpi.direction === 'up' ? 0.95 : 1.05)).toFixed(2),
      amount: String(20000 + Math.round(stableFraction(id) * 6) * 5000),
    }),
    id,
  };
}

function buildSeed(pack: DemoPackId): AgenciesSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const ctx = scorecardContextFor(pack);
  const manager = db.stakeholders.find((s) => s.role === AGENCY_MANAGER_ROLE) ?? db.stakeholders[0];
  /* The agency with a signed-in lead keeps its contract, so its workspace has work to show. */
  const leadPerson = db.stakeholders.find((s) => s.role === AGENCY_LEAD_ROLE && s.agencyId);
  const led = db.agencies.find((a) => a.id === leadPerson?.agencyId) ?? db.agencies[0];
  const other = db.agencies.find((a) => a.id !== led.id) ?? led;
  const spendOf = (agencyId: string): number =>
    db.campaignActivities.filter((a) => a.agencyId === agencyId).reduce((sum, a) => sum + a.spendAllocated, 0);
  const major = db.agencies.reduce((best, a) => (spendOf(a.id) > spendOf(best.id) ? a : best), db.agencies[0]);

  const records = db.agencies.map((agency): AgencyRecord => {
    const scope = brandsWorkedOn(db, agency.id).map((brandId) => ({
      brandId, services: seedServices(agency.capabilities, businessModelOf(brandId, edb)),
    }));
    const measure = measuredKpis(scope[0].brandId, ctx)[0];
    const exiting = agency.id === led.id;
    return {
      id: agency.id,
      name: agency.name,
      contractReference: agency.id === other.id && other.id !== led.id ? '' : `MSA-${Number(TODAY.slice(0, 4)) - 1}-${agency.id.slice(-3)}`,
      scope,
      feeTerms: `Monthly retainer, plus an outcome-linked fee on ${measure?.name ?? 'the agreed measure'}.`,
      ownerStakeholderId: manager.id,
      status: exiting ? 'Exiting' : 'Under review',
      majorPartner: agency.id === major.id,
      renewalDate: addDays(TODAY, exiting ? 250 : 120),
      exitDate: exiting ? addDays(TODAY, 64) : '',
    };
  });

  const quarters = recentQuarters(4).slice(1);
  const scorecards = records.flatMap((record) =>
    quarters.map((quarter, index): AgencyScorecard => {
      const low = record.id === other.id && index === 0;
      const score = (measure: ScoreMeasure): number => {
        const fraction = stableFraction(`${pack}:${record.id}:${quarter}:${measure}`);
        return Math.round(low ? 40 + fraction * 18 : 70 + fraction * 22);
      };
      return {
        id: scorecardId(record.id, quarter), agencyId: record.id, quarter,
        scores: { delivery: score('delivery'), quality: score('quality'), cost: score('cost'), outcome: score('outcome') },
        weights: { ...DEFAULT_WEIGHTS },
        note: low ? 'Late delivery and rework across the quarter.' : '',
        scoredByStakeholderId: manager.id,
      };
    }),
  );

  const ledRecord = records.find((r) => r.id === led.id) as AgencyRecord;
  const otherRecord = records.find((r) => r.id === other.id) as AgencyRecord;
  const ledKpis = measuredKpis(ledRecord.scope[0].brandId, ctx);
  const otherKpis = measuredKpis(otherRecord.scope[0].brandId, ctx);
  const held = seedFee('FEE-001', ledRecord, ledKpis[0], ctx, `${ledKpis[0].name} outcome fee`);
  const lastKpi = ledKpis[ledKpis.length - 1];
  const paid = seedFee('FEE-002', ledRecord, lastKpi, ctx, `${lastKpi.name} outcome fee`);
  const reported = cellFor(ctx, feeCellRef(held)).value ?? 0;
  const fees: AgencyFee[] = [
    {
      ...held,
      submittedValue: Number(reported.toFixed(2)),
      submittedNote: 'Reported from the agency delivery log.',
      submittedByStakeholderId: leadPerson?.id ?? '',
      submittedAt: `${addDays(TODAY, -6)}T09:00:00Z`,
    },
    { ...paid, confirmedByStakeholderId: manager.id, confirmedAt: `${addDays(TODAY, -20)}T09:00:00Z` },
    seedFee('FEE-003', otherRecord, otherKpis[0], ctx, `${otherKpis[0].name} outcome fee`),
  ];

  return { records, scorecards, fees, tasks: [] };
}

const cache = new Map<DemoPackId, AgenciesSeed>();

export function getAgenciesSeed(pack: DemoPackId = activeDemoPackId()): AgenciesSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = buildSeed(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in the seed. Empty means healthy. */
export function assertAgencyLinks(seed: AgenciesSeed, db: SeedDB, ctx: ScorecardContext): string[] {
  const problems: string[] = [];
  const has = <T extends { id: string }>(rows: readonly T[], id: string): boolean => rows.some((row) => row.id === id);
  for (const record of seed.records) {
    if (!has(db.agencies, record.id)) problems.push(`${record.id} -> agency`);
    if (!has(db.stakeholders, record.ownerStakeholderId)) problems.push(`${record.id} -> owner`);
    for (const line of record.scope) if (!has(db.brands, line.brandId)) problems.push(`${record.id} -> brand ${line.brandId}`);
  }
  for (const card of seed.scorecards) if (!has(seed.records, card.agencyId)) problems.push(`${card.id} -> agency`);
  for (const fee of seed.fees) {
    if (!has(seed.records, fee.agencyId)) problems.push(`${fee.id} -> agency`);
    if (!currentKpi(ctx.dictionary, fee.kpiId)) problems.push(`${fee.id} -> kpi`);
    if (!SCORECARD_PERIODS.some((p) => p.id === fee.periodId)) problems.push(`${fee.id} -> period`);
  }
  return problems;
}
