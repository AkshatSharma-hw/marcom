/**
 * M1.2 Marketing Resource Management and Planning: seed builders and the pure
 * rules behind /planning. The page calls these and re-implements none of them.
 *
 * Intake requests themselves are seeded by `getEnterpriseDB().intakeRequests`
 * and live in the store under `intakeRequests`, which M1.1 also reads. The
 * fields this module adds are optional, so a seeded row stays a valid
 * `PlanRequest` and M1.1 needs to know nothing about them.
 *
 * Determinism: figures come from `stableFraction`, dates from the demo clock.
 * No randomness and no wall clock.
 */

import type { DecisionEvent } from "@/lib/notify";
import { getPackDB } from '@/data/seed';
import { campaignCommittedSpend, campaignSpend } from '@/data/selectors/budgetSelectors';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import { demoAt, demoMonthDay, demoQuarterStart, demoYearDate, quarterLabelOf } from '@/lib/demoClock';
import type { Approval, ApprovalStatus, Campaign, Content, CustomerPersona, Notification, SeedDB, Stakeholder } from '@/data/types';
import type { Claim } from './brandMarket';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { HELD_CURRENCY, fmtMoneyIn } from '@/lib/money';
import { reasonProblem } from '@/lib/decisionConfirm';
import { CMO_APPROVAL_THRESHOLD_USD, REAPPROVAL_STATUS, amountProblem, heldText, isRealIsoDate, needsCmoApproval } from '@/lib/approvalLimits';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { OWN_DECISION_REFUSAL, isOwnDecision, scopedApproverFor, type LeadReview } from './orgApproval';
import type { AppRole } from '@/lib/rbac';
import { getEnterpriseDB } from './index';
import { routablePeople } from './access';
import { linkableGoals, splitExact, stableFraction } from './strategy';
import { storeHeld } from './stores';
import {
  SCORE_CRITERIA,
  type BusinessModel,
  type EnterpriseDB,
  type FocusArea,
  type Goal,
  type IntakeRequest,
  type ScoreCriterion,
} from './types';

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/**
 * The spec names a planning lead and a finance analyst; rbac.ts has neither, so
 * two existing roles stand in. Campaign Manager already owns the plan's
 * activities, and Executive is the one non-CMO role that sees the budget page.
 */
export const PLANNING_LEAD_ROLE: AppRole = 'Campaign Manager';
export const PLAN_APPROVER_ROLE: AppRole = 'CMO';
export const FINANCE_ROLE: AppRole = 'Executive';
export const FUNCTIONAL_LEAD_ROLES: readonly AppRole[] = [
  'Corporate Comms Manager',
  'Content Manager',
  'Brand Manager',
  'PR Manager',
  'Internal Comms Manager',
];

/**
 * PLAN-007: regional and trade roles ask for money too. Their home tiles promise
 * "Requests and the regional plan" and "Trade requests and the plan".
 */
export const FIELD_REQUESTER_ROLES: readonly AppRole[] = ['Regional Marketing Lead', 'Trade Marketer'];
/** M1.2: the Local Promotions Coordinator starts requests and keeps drafts. */
const CREATE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([PLANNING_LEAD_ROLE, PLAN_APPROVER_ROLE, ...FUNCTIONAL_LEAD_ROLES, ...FIELD_REQUESTER_ROLES], 'planning', 'C');
/** M1.2: whoever holds S sends a request in, which is how intake raises one. */
const SUBMIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>(CREATE_ROLES, 'planning', 'S');
const EDIT_PLAN_ROLES: readonly AppRole[] = withOrgRights<AppRole>([PLANNING_LEAD_ROLE], 'planning', 'E');
/** PLAN-001: the Marketing Finance Analyst, who decides plan budget lines beside the CFO. */
export const FINANCE_ANALYST_ROLE: AppRole = 'Finance Analyst';
/**
 * PLAN-001: finance approves plan budget lines, and only finance: the Marketing Finance
 * Analyst and the Executive acting as CFO. A manager's A on M1.2 is a decision on a plan
 * change (see `PLAN_CHANGE_APPROVER_ROLES`), not on a budget line.
 */
const BUDGET_APPROVER_ROLES: readonly AppRole[] = [FINANCE_ANALYST_ROLE, FINANCE_ROLE];

export interface PlanningRights {
  /** Start a request and keep it as a draft. */
  canCreate: boolean;
  /** Raise requests and change requests. */
  canSubmit: boolean;
  /** Edit unlocked plan items, the capacity plan and brand priority. */
  canEditPlan: boolean;
  canLockPlan: boolean;
  canSetWeights: boolean;
  /** Approve or decline requests into the annual plan. */
  canApprovePlan: boolean;
  /** Approve budget lines: finance only (PLAN-001). */
  canApproveBudget: boolean;
  /** Be named to approve a change to a locked plan item. */
  canApproveChange: boolean;
  /** Set the tolerance and reload the extract. */
  canManageExtract: boolean;
  /** PLAN-007: raise a trade request (retailer, mechanic, dates, trade spend). */
  canRaiseTrade: boolean;
}

/**
 * PLAN-007 (decided 1 Dec): the trade roles raise trade requests through the trade form,
 * the Trade Marketing Specialist included although M1.2 gives it no S. Only that form.
 */
export const TRADE_REQUEST_ROLES: readonly string[] = ['Trade Marketer', 'Trade Marketing Specialist'];

export function planningRights(role: AppRole): PlanningRights {
  const lead = role === PLANNING_LEAD_ROLE;
  const approver = role === PLAN_APPROVER_ROLE;
  const finance = role === FINANCE_ROLE;
  return {
    canCreate: CREATE_ROLES.includes(role),
    canSubmit: SUBMIT_ROLES.includes(role),
    canEditPlan: EDIT_PLAN_ROLES.includes(role),
    canLockPlan: lead,
    canSetWeights: approver,
    canApprovePlan: approver,
    canApproveBudget: BUDGET_APPROVER_ROLES.includes(role),
    canApproveChange: PLAN_CHANGE_APPROVER_ROLES.includes(role),
    /* PLAN-002: the Marketing Finance Analyst sets the tolerance and reloads actuals beside the CFO. */
    canManageExtract: finance || role === FINANCE_ANALYST_ROLE,
    canRaiseTrade: TRADE_REQUEST_ROLES.includes(role),
  };
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ScoreWeights = Record<ScoreCriterion, number>;

/** An intake request plus what M1.2 records on it. All optional: see the top. */
export interface PlanRequest extends IntakeRequest {
  /** Who raised it; a draft can exist before it has an owner. */
  requesterStakeholderId?: string;
  personaIds?: string[];
  /** Attached post-launch reviews (FR-1.2.06). */
  lessonIds?: string[];
  /** ISO timestamp of the last draft save. */
  savedAt?: string;
  /** The score the decision was taken on; a weight change leaves it alone. */
  scoreAtDecision?: number;
  decidedBy?: string;
  decidedAt?: string;
  /** Set when a specialist submits: their lead reads it before the plan approver does. */
  leadReview?: LeadReview;
  /** WF-001 (XC-015): the CMO's reason on a rejection, kept on the record and sent to the requester. */
  decisionNote?: string;
  /** WF-001 (PLAN-005): the CMO sent it back; it is a draft again until the requester resubmits. */
  changesRequested?: { note: string; by: string; at: string };
  /** WF-007 (PLAN-006). The event an event budget request pays for. */
  eventId?: string;
  /** WF-001 variant (IDEA-001): the draft campaign a promoted idea opened; its plan line links to it. */
  campaignId?: string;
  /** WF-001 variant: the market of a promoted idea, carried to its plan line. PLAN-007: the request's region. */
  regionIds?: string[];
  /** PLAN-007. A trade request: the retailer, the mechanic and its dates. */
  trade?: TradeTerms;
  /** PLAN-007. The own budget line the request is charged to (the Local Promotions Coordinator's). */
  chargeLineId?: string;
}

/** PLAN-007. What a trade request asks for, beside its trade spend (the requested budget). */
export interface TradeTerms {
  /** The retailer's trade account id, which is also its store id. */
  retailerId: string;
  retailer: string;
  mechanic: string;
  /** ISO dates. */
  start: string;
  end: string;
}

export interface IntakeForm {
  id?: string;
  name: string;
  brandId: string;
  goalId: string;
  focusAreaId: string;
  outputType: string;
  channelKind: string;
  requestedBudget: number;
  ownerStakeholderId: string;
  requiredBy: string;
  attachments: string[];
  lessonIds: string[];
  personaIds: string[];
  scores: ScoreWeights;
  /** WF-007 (PLAN-006). Optional: the event an event budget request pays for. */
  eventId?: string;
  /** PLAN-007. The region the request is for; fixed to the requester's for a regional role. */
  regionId?: string;
}

export type IntakeField = keyof Omit<IntakeForm, 'id'>;
export type IntakeErrors = Partial<Record<IntakeField, string>>;

export interface WeightSet {
  id: string;
  weights: ScoreWeights;
  setBy: string;
  setAt: string;
}

export interface WeightChange {
  id: string;
  at: string;
  actorStakeholderId: string;
  before: ScoreWeights;
  after: ScoreWeights;
  /** Every open request, with its score under each set of weights. */
  rescored: { requestId: string; name: string; before: number; after: number }[];
}

export interface CapacityPerson {
  /** The stakeholder id. */
  id: string;
  name: string;
  role: string;
  team: string;
  businessUnitId: string;
  regionId: string;
  brandIds: string[];
  weeklyCapacityHours: number;
}

export interface CapacityTask {
  id: string;
  personId: string;
  name: string;
  brandId: string;
  /** ISO date of a Monday. */
  startWeek: string;
  weeks: number;
  hoursPerWeek: number;
  campaignId?: string;
  requestId?: string;
}

/** Team capacity is shared across brands in this order; rank 1 goes first. */
export interface BrandPriority {
  /** The brand id. */
  id: string;
  rank: number;
}

export interface OverAllocatedWeek {
  week: string;
  hours: number;
  capacity: number;
  overBy: number;
  /** Item names, highest brand priority first, so the last moves first. */
  items: string[];
}

export interface OverAllocatedPerson {
  personId: string;
  name: string;
  team: string;
  weeks: OverAllocatedWeek[];
}

export interface PlanLine {
  id: string;
  name: string;
  source: 'campaign' | 'request';
  campaignId?: string;
  requestId?: string;
  brandId: string;
  businessUnitId?: string;
  regionIds: string[];
  fiscalYear: string;
  planned: number;
  forecast: number;
  /** Actuals as loaded on the line, by period. Reconciled against the extract. */
  actuals: Record<string, number>;
  locked: boolean;
  /** Finance has approved this budget line. */
  budgetApproved: boolean;
  /** PLAN-001: who approved the line and when; seeded approvals predate both. */
  budgetApprovedBy?: string;
  budgetApprovedAt?: string;
  /** WF-001: above the limit the Finance Analyst approves first and the CFO funds it; this is the first step. */
  financeApprovedBy?: string;
  financeApprovedAt?: string;
  /** PLAN-008. The store the line pays for, from its campaign or request. */
  storeId?: string;
  /** FIN-007: finance returned the line to its requester to edit and resubmit; cleared on resubmit. */
  financeReturn?: { by: string; at: string; reason: string };
}

export interface PlanLock {
  id: string;
  quarter: string;
  lockedAt: string;
  lockedBy: string;
  itemIds: string[];
}

export type ChangeStatus = 'Requested' | 'Approved' | 'Rejected' | 'Applied';
export type PlanPatch = Record<string, unknown>;

export interface ChangeRequest {
  id: string;
  targetKind: 'line' | 'request';
  targetId: string;
  targetName: string;
  /** Exactly the values this request allows to change. */
  patch: PlanPatch;
  before: PlanPatch;
  reason: string;
  requesterStakeholderId: string;
  approverStakeholderId: string;
  status: ChangeStatus;
  raisedAt: string;
  decidedAt?: string;
  decisionNote?: string;
  /** PLAN-011. A change to a line that books media is reviewed by the Paid Media Manager before its approver. */
  reviewerStakeholderId?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface Commitment {
  id: string;
  planLineId: string;
  kind: 'Purchase order' | 'Media booking';
  reference: string;
  supplier: string;
  amount: number;
}

/** One posting in the simulated SAP extract. */
export interface SapExtractRow {
  id: string;
  planLineId: string;
  /** YYYY-MM */
  period: string;
  document: string;
  amount: number;
}

export interface SapSync {
  id: string;
  at: string;
  kind: 'Scheduled' | 'Manual';
  actorStakeholderId?: string;
  linesUpdated: number;
}

export interface PlanningSettings {
  id: string;
  /** Set by finance (FR-1.2.05). The tolerance in force from the open month on. */
  tolerancePct: number;
  /**
   * Report R27. Every change to the tolerance: proposed with a reason by one finance person,
   * decided by another, and in force only from the month it is approved in, never backwards.
   */
  toleranceChanges?: ToleranceChange[];
}

export type ToleranceChangeStatus = 'Pending' | 'Approved' | 'Rejected';

export interface ToleranceChange {
  id: string;
  pct: number;
  previousPct: number;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  /** YYYY-MM. The first period it reconciles; closed periods keep the tolerance they closed on. */
  effectiveFrom: string;
  status: ToleranceChangeStatus;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

/** The seed for M9.3: `learning.reviews` extends these records and owns them at runtime. */
export interface PostLaunchReview {
  id: string;
  title: string;
  focusAreaId: string;
  channelKind: string;
  brandId: string;
  campaignId: string;
  ownerStakeholderId: string;
  completedOn: string;
  whatWorked: string;
  whatSlipped: string;
  whatToChange: string;
}

export interface PlanningSeed {
  weights: WeightSet[];
  weightLog: WeightChange[];
  people: CapacityPerson[];
  tasks: CapacityTask[];
  brandPriority: BrandPriority[];
  planLines: PlanLine[];
  planLocks: PlanLock[];
  changeRequests: ChangeRequest[];
  commitments: Commitment[];
  sapExtract: SapExtractRow[];
  sapSyncs: SapSync[];
  settings: PlanningSettings[];
  reviews: PostLaunchReview[];
  /** Personas for seeded requests, which predate the `personaIds` field. */
  requestPersonas: Record<string, string[]>;
}

/* ------------------------------------------------------------------ */
/* FR-1.2.01 intake                                                    */
/* ------------------------------------------------------------------ */

export const NEUTRAL_SCORES: ScoreWeights = {
  goalFit: 5,
  reach: 5,
  cost: 5,
  risk: 5,
  dependency: 5,
};

/** The form reads this for its asterisks, so marks and rules cannot diverge. */
export const INTAKE_REQUIRED_FIELDS: readonly IntakeField[] = [
  'name',
  'brandId',
  'goalId',
  'focusAreaId',
  'outputType',
  'channelKind',
  'requestedBudget',
  'ownerStakeholderId',
  'requiredBy',
  'personaIds',
];

const OUTPUT_TYPES: Record<Exclude<BusinessModel, 'mixed'>, string[]> = {
  B2B: ['ABM programme', 'Event', 'Sales enablement'],
  B2C: ['Promotion', 'Retail activation', 'Loyalty offer'],
};

/** Scenario coverage: what intake offers depends on the brand's business model. */
export function outputTypesFor(model: BusinessModel): string[] {
  if (model !== 'mixed') return OUTPUT_TYPES[model];
  return [...new Set(['Campaign', 'Content series', ...OUTPUT_TYPES.B2B, ...OUTPUT_TYPES.B2C])];
}

export function emptyIntakeForm(ownerStakeholderId = '', brandId = ''): IntakeForm {
  return {
    name: '',
    brandId,
    goalId: '',
    focusAreaId: '',
    outputType: '',
    channelKind: '',
    requestedBudget: 0,
    ownerStakeholderId,
    requiredBy: '',
    attachments: [],
    lessonIds: [],
    personaIds: [],
    scores: { ...NEUTRAL_SCORES },
  };
}

export function personasOf(
  request: PlanRequest,
  requestPersonas: Record<string, string[]>,
): string[] {
  return request.personaIds ?? requestPersonas[request.id] ?? [];
}

export function formFromRequest(
  request: PlanRequest,
  requestPersonas: Record<string, string[]>,
): IntakeForm {
  return {
    id: request.id,
    name: request.name,
    brandId: request.brandId,
    goalId: request.goalId,
    focusAreaId: request.focusAreaId,
    outputType: request.outputType,
    channelKind: request.channelKind,
    requestedBudget: request.requestedBudget,
    ownerStakeholderId: request.ownerStakeholderId,
    requiredBy: request.requiredBy,
    attachments: request.attachments,
    lessonIds: request.lessonIds ?? [],
    personaIds: personasOf(request, requestPersonas),
    scores: request.scores,
    ...(request.eventId ? { eventId: request.eventId } : {}),
    ...(request.regionIds?.[0] ? { regionId: request.regionIds[0] } : {}),
  };
}

/** A record ready for the store. Applies no validation: drafts need none. */
export function requestFromForm(
  form: IntakeForm,
  status: 'Draft' | 'Submitted',
  requesterStakeholderId: string,
): Omit<PlanRequest, 'id'> {
  const { id: _id, regionId, ...fields } = form;
  return { ...fields, ...(regionId ? { regionIds: [regionId] } : {}), status, locked: false, requesterStakeholderId, savedAt: DEMO_NOW_ISO };
}

export function requesterOf(request: Pick<PlanRequest, 'requesterStakeholderId' | 'ownerStakeholderId'>): string {
  return request.requesterStakeholderId ?? request.ownerStakeholderId;
}

/**
 * Who may open a request for editing. A locked one stays open to anyone who can
 * raise a change request: their save is refused by `guardPlanEdit`, and the
 * refusal is what offers the change request.
 */
export function canEditRequest(
  request: PlanRequest | undefined,
  rights: PlanningRights,
  actorStakeholderId: string,
): boolean {
  if (!request) return rights.canSubmit;
  if (request.status === 'Declined') return false;
  if (request.locked) return rights.canSubmit;
  if (request.status === 'Approved') return rights.canEditPlan;
  const own =
    requesterOf(request) === actorStakeholderId ||
    request.ownerStakeholderId === actorStakeholderId;
  /* PLAN-004: an open request is changed by its requester and the CMO only; anyone else reads it. */
  return rights.canApprovePlan || (rights.canSubmit && own);
}

/** The draft list for one person, most recently saved first. */
export function draftsFor(requests: PlanRequest[], stakeholderId: string): PlanRequest[] {
  return requests
    .filter((r) => r.status === 'Draft' && requesterOf(r) === stakeholderId)
    .sort(
      (a, b) =>
        (b.savedAt ?? '').localeCompare(a.savedAt ?? '', DEFAULT_LOCALE) ||
        a.id.localeCompare(b.id, DEFAULT_LOCALE),
    );
}

export interface IntakeContext {
  /** Live goals, retired ones included; this function filters them. */
  goals: Goal[];
  focusAreas: FocusArea[];
  modelOf: (brandId: string) => BusinessModel;
  channelKindsOf: (brandId: string) => string[];
  today?: string;
  /**
   * The goal a request already submitted is linked to. Retiring a goal stops
   * new links (FR-1.1.05), so an existing one must not block later edits.
   */
  linkedGoalId?: string;
  /** PLAN-003: the personas, with the brands each serves, to refuse another brand's. */
  personas?: readonly Pick<CustomerPersona, 'id' | 'name' | 'servesBrandIds'>[];
  /** PLAN-003: a brand's name as the reader may see it, for the refusal. */
  brandName?: (brandId: string) => string;
}

/** PLAN-003: the brand a focus area plans for, or undefined where its strategy names none. */
export function focusAreaBrandOf(focusAreaId: string, focusAreas: readonly Pick<FocusArea, 'id' | 'planBrandId'>[]): string | undefined {
  return focusAreas.find((f) => f.id === focusAreaId)?.planBrandId;
}

/**
 * PLAN-003. The focus areas a request on these brands may link to: each brand's own, and
 * any that names no brand. `keep` stays listed, so a stored link still reads (and fails).
 */
export function focusAreasForBrands<T extends Pick<FocusArea, 'id' | 'planBrandId' | 'strategyId'>>(
  focusAreas: readonly T[],
  brandIds: readonly string[],
  keep = '',
): T[] {
  /* STRAT-004: a company focus area (no strategy, such as Meridian's Brand health) holds
     company goals, not brand requests. */
  const open = (f: T) => !f.planBrandId && f.strategyId !== undefined;
  return focusAreas.filter((f) => open(f) || (f.planBrandId !== undefined && brandIds.includes(f.planBrandId)) || f.id === keep);
}

/** PLAN-003. The personas a request on these brands may target: theirs, and any that names no brand. */
export function personasForBrands<T extends Pick<CustomerPersona, 'id' | 'servesBrandIds'>>(
  personas: readonly T[],
  brandIds: readonly string[],
  keep: readonly string[] = [],
): T[] {
  return personas.filter((p) => !p.servesBrandIds || p.servesBrandIds.some((b) => brandIds.includes(b)) || keep.includes(p.id));
}

/** Field errors that stop a submission. An empty object means it can go. */
export function validateIntakeSubmission(form: IntakeForm, context: IntakeContext): IntakeErrors {
  const errors: IntakeErrors = {};
  const today = context.today ?? TODAY;
  if (!form.name.trim()) errors.name = 'Name the request.';
  if (!form.brandId) errors.brandId = 'Choose a brand.';

  const brandName = context.brandName ?? ((id: string) => id);
  /* PLAN-003: a focus area, goal or persona that names a brand takes requests on that brand only. */
  const otherBrand = (brandId: string | undefined): brandId is string => Boolean(form.brandId && brandId && brandId !== form.brandId);

  if (!form.focusAreaId) {
    errors.focusAreaId = 'A request cannot pass intake without a focus area.';
  } else if (!context.focusAreas.some((f) => f.id === form.focusAreaId)) {
    errors.focusAreaId = 'This focus area no longer exists. Choose another.';
  } else {
    const owner = focusAreaBrandOf(form.focusAreaId, context.focusAreas);
    if (otherBrand(owner)) errors.focusAreaId = `This focus area belongs to ${brandName(owner)}. Choose a ${brandName(form.brandId)} focus area.`;
  }

  const offered = linkableGoals(context.goals);
  const goal =
    offered.find((g) => g.id === form.goalId) ??
    context.goals.find((g) => g.id === form.goalId && g.id === context.linkedGoalId);
  if (!form.goalId) {
    errors.goalId = 'Choose a goal.';
  } else if (!goal) {
    errors.goalId = 'This goal is retired and cannot take new requests.';
  } else if (otherBrand(focusAreaBrandOf(goal.focusAreaId, context.focusAreas))) {
    errors.goalId = `This goal belongs to ${brandName(focusAreaBrandOf(goal.focusAreaId, context.focusAreas) as string)}. Choose a ${brandName(form.brandId)} goal.`;
  } else if (form.focusAreaId && goal.focusAreaId !== form.focusAreaId) {
    errors.goalId = 'This goal belongs to a different focus area.';
  }

  if (!form.outputType) {
    errors.outputType = 'Choose an output type.';
  } else if (form.brandId && !outputTypesFor(context.modelOf(form.brandId)).includes(form.outputType)) {
    errors.outputType = 'This output type does not apply to the brand.';
  }

  if (!form.channelKind) {
    errors.channelKind = 'Choose a channel.';
  } else if (form.brandId && !context.channelKindsOf(form.brandId).includes(form.channelKind)) {
    errors.channelKind = 'This channel does not apply to the brand.';
  }

  /* Report R25: a request is a finite amount above zero, within the single-amount ceiling. */
  if (!(form.requestedBudget > 0)) errors.requestedBudget = 'Enter a budget above zero.';
  else {
    const tooMuch = amountProblem(form.requestedBudget);
    if (tooMuch) errors.requestedBudget = tooMuch;
  }
  if (!form.ownerStakeholderId) errors.ownerStakeholderId = 'A request needs an owner.';
  if (!form.requiredBy) {
    errors.requiredBy = 'Choose a required-by date.';
  } else if (!isRealIsoDate(form.requiredBy)) {
    errors.requiredBy = 'Choose a date that exists.';
  } else if (form.requiredBy < today) {
    errors.requiredBy = 'The required-by date is in the past.';
  }
  if (form.personaIds.length === 0) {
    errors.personaIds = 'State at least one target persona.';
  } else if (form.brandId && context.personas) {
    const fits = new Set(personasForBrands(context.personas, [form.brandId]).map((p) => p.id));
    const stray = context.personas.find((p) => form.personaIds.includes(p.id) && !fits.has(p.id));
    if (stray) errors.personaIds = `${stray.name} is not a ${brandName(form.brandId)} persona. Choose a ${brandName(form.brandId)} persona.`;
  }
  return errors;
}

/** The fields an edit really changes, as a store patch. */
export function changedRequestFields(before: IntakeForm, after: IntakeForm): PlanPatch {
  const patch: PlanPatch = {};
  for (const key of Object.keys(after) as (keyof IntakeForm)[]) {
    if (key === 'id') continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) patch[key] = after[key];
  }
  return patch;
}

/* ------------------------------------------------------------------ */
/* FR-1.2.02 scoring                                                   */
/* ------------------------------------------------------------------ */

export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = {
  goalFit: 35,
  reach: 25,
  cost: 15,
  risk: 15,
  dependency: 10,
};

export const SCORE_CRITERION_LABELS: Record<ScoreCriterion, string> = {
  goalFit: 'Goal fit',
  reach: 'Reach',
  cost: 'Cost',
  risk: 'Risk',
  dependency: 'Dependency',
};

export function weightsTotal(weights: ScoreWeights): number {
  return SCORE_CRITERIA.reduce((total, c) => total + weights[c], 0);
}

/** Weighted score from 0 to 100, to one decimal place. */
export function scoreRequest(scores: ScoreWeights, weights: ScoreWeights): number {
  const total = weightsTotal(weights);
  if (total <= 0) return 0;
  const weighted = SCORE_CRITERIA.reduce((sum, c) => sum + scores[c] * weights[c], 0);
  return Math.round((weighted / total) * 100) / 10;
}

/** Field errors for a weight set; `total` is the form-level error. */
export function validateWeights(
  weights: ScoreWeights,
): Partial<Record<ScoreCriterion | 'total', string>> {
  const errors: Partial<Record<ScoreCriterion | 'total', string>> = {};
  for (const criterion of SCORE_CRITERIA) {
    const value = weights[criterion];
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      errors[criterion] = 'Enter a whole number from 0 to 100.';
    }
  }
  const total = weightsTotal(weights);
  if (total !== 100) errors.total = `The weights add up to ${total}. They must add up to 100.`;
  return errors;
}

/** Not yet decided, so a weight change still moves it. */
export function isOpenRequest(request: Pick<IntakeRequest, 'status'>): boolean {
  return request.status === 'Draft' || request.status === 'Submitted';
}

/** Open requests score live; a decided one keeps the score it was decided on. */
export function requestScore(request: PlanRequest, weights: ScoreWeights): number {
  if (isOpenRequest(request)) return scoreRequest(request.scores, weights);
  return request.scoreAtDecision ?? scoreRequest(request.scores, DEFAULT_SCORE_WEIGHTS);
}

/**
 * The log entry for a weight change, or null when nothing changed. Pass every
 * request, not a scoped list: a change re-scores all open requests.
 */
export function applyWeightChange(
  requests: PlanRequest[],
  before: ScoreWeights,
  after: ScoreWeights,
  actorStakeholderId: string,
  id: string,
): WeightChange | null {
  if (SCORE_CRITERIA.every((c) => before[c] === after[c])) return null;
  return {
    id,
    at: DEMO_NOW_ISO,
    actorStakeholderId,
    before,
    after,
    rescored: requests.filter(isOpenRequest).map((r) => ({
      requestId: r.id,
      name: r.name,
      before: scoreRequest(r.scores, before),
      after: scoreRequest(r.scores, after),
    })),
  };
}

/* ------------------------------------------------------------------ */
/* FR-1.2.03 capacity                                                  */
/* ------------------------------------------------------------------ */

export const PLANNING_WEEKS = 12;
export const MAX_TASK_HOURS = 60;

const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

export function mondayOf(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return toIsoDate(date);
}

export function addWeeks(iso: string, weeks: number): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + weeks * 7);
  return toIsoDate(date);
}

function weeksBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / (7 * 86_400_000));
}

/** The Mondays the planner shows, starting with the demo clock's week. */
export function planningWeeks(count = PLANNING_WEEKS, from = TODAY): string[] {
  const first = mondayOf(from);
  return Array.from({ length: count }, (_, index) => addWeeks(first, index));
}

export function weeksOfTask(task: Pick<CapacityTask, 'startWeek' | 'weeks'>): string[] {
  return Array.from({ length: task.weeks }, (_, index) => addWeeks(task.startWeek, index));
}

/** Hours a person is allocated in a week, across every brand. */
export function weekLoad(tasks: CapacityTask[], personId: string, week: string): number {
  return tasks
    .filter((t) => t.personId === personId && weeksOfTask(t).includes(week))
    .reduce((sum, t) => sum + t.hoursPerWeek, 0);
}

function byBrandPriority(priorities: BrandPriority[]) {
  const rank = (brandId: string): number =>
    priorities.find((p) => p.id === brandId)?.rank ?? Number.MAX_SAFE_INTEGER;
  return (a: CapacityTask, b: CapacityTask): number =>
    rank(a.brandId) - rank(b.brandId) || a.id.localeCompare(b.id, DEFAULT_LOCALE);
}

/**
 * Everyone over capacity in any week a task touches. Pass the whole team and
 * every task: this feeds the save warning, which must name people the active
 * scope hides and weeks the planner has scrolled past.
 */
export function overAllocations(
  people: CapacityPerson[],
  tasks: CapacityTask[],
  priorities: BrandPriority[] = [],
): OverAllocatedPerson[] {
  const order = byBrandPriority(priorities);
  return people.flatMap((person) => {
    const byWeek = new Map<string, CapacityTask[]>();
    for (const task of tasks) {
      if (task.personId !== person.id) continue;
      for (const week of weeksOfTask(task)) byWeek.set(week, [...(byWeek.get(week) ?? []), task]);
    }
    const weeks = [...byWeek.entries()]
      .map(([week, items]) => {
        const hours = items.reduce((sum, t) => sum + t.hoursPerWeek, 0);
        return {
          week,
          hours,
          capacity: person.weeklyCapacityHours,
          overBy: hours - person.weeklyCapacityHours,
          items: [...items].sort(order).map((t) => t.name),
        };
      })
      .filter((w) => w.overBy > 0)
      .sort((a, b) => a.week.localeCompare(b.week, DEFAULT_LOCALE));
    return weeks.length > 0
      ? [{ personId: person.id, name: person.name, team: person.team, weeks }]
      : [];
  });
}

/** A drag: shift a task along the timeline, keeping its start in the window. */
export function moveTask(
  tasks: CapacityTask[],
  taskId: string,
  weekDelta: number,
  window: string[],
): CapacityTask[] {
  return tasks.map((task) => {
    if (task.id !== taskId) return task;
    const from = Math.max(0, window.indexOf(task.startWeek));
    const to = Math.min(window.length - 1, Math.max(0, from + weekDelta));
    return { ...task, startWeek: window[to] };
  });
}

export function setTaskHours(tasks: CapacityTask[], taskId: string, hours: number): CapacityTask[] {
  const hoursPerWeek = Math.min(MAX_TASK_HOURS, Math.max(1, Math.round(hours)));
  return tasks.map((t) => (t.id === taskId ? { ...t, hoursPerWeek } : t));
}

export function reassignTask(
  tasks: CapacityTask[],
  taskId: string,
  personId: string,
): CapacityTask[] {
  return tasks.map((t) => (t.id === taskId ? { ...t, personId } : t));
}

/** The tasks a staged plan changes, for writing back to the store. */
export function changedTasks(before: CapacityTask[], after: CapacityTask[]): CapacityTask[] {
  return after.filter((task) => {
    const previous = before.find((t) => t.id === task.id);
    return JSON.stringify(previous) !== JSON.stringify(task);
  });
}

/** Swap a brand with its neighbour in the priority order. */
export function shiftBrandPriority(
  priorities: BrandPriority[],
  brandId: string,
  direction: -1 | 1,
): BrandPriority[] {
  const ordered = [...priorities].sort((a, b) => a.rank - b.rank);
  const index = ordered.findIndex((p) => p.id === brandId);
  const other = ordered[index + direction];
  if (index < 0 || !other) return ordered;
  const own = ordered[index];
  return ordered
    .map((p) => {
      if (p.id === own.id) return { ...p, rank: other.rank };
      if (p.id === other.id) return { ...p, rank: own.rank };
      return p;
    })
    .sort((a, b) => a.rank - b.rank);
}

/* ------------------------------------------------------------------ */
/* FR-1.2.04 approval and plan lock                                    */
/* ------------------------------------------------------------------ */

export function quarterOf(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  return `Q${Math.floor((month - 1) / 3) + 1} ${year}`;
}

export function nextQuarterStart(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  const nextMonth = (Math.floor((month - 1) / 3) + 1) * 3 + 1;
  return nextMonth > 12
    ? `${year + 1}-01-01`
    : `${year}-${String(nextMonth).padStart(2, '0')}-01`;
}

export function lineFromRequest(request: PlanRequest, businessUnitId?: string): PlanLine {
  return {
    id: `PLN-${request.id}`,
    name: request.name,
    source: 'request',
    requestId: request.id,
    ...(request.campaignId ? { campaignId: request.campaignId } : {}),
    brandId: request.brandId,
    businessUnitId,
    regionIds: request.regionIds ? [...request.regionIds] : [],
    ...(request.storeId ? { storeId: request.storeId } : {}),
    fiscalYear: `FY${request.requiredBy.slice(0, 4)}`,
    planned: request.requestedBudget,
    forecast: request.requestedBudget,
    actuals: {},
    locked: false,
    budgetApproved: false,
  };
}

export type DecisionResult =
  | { ok: false; error: string }
  | { ok: true; patch: Partial<PlanRequest>; planLine?: PlanLine; event: DecisionEvent };

/**
 * WF-001 (XC-015). The CMO's three outcomes on a request: Approve enters the annual plan,
 * Request changes reopens it as a draft for its requester to edit and resubmit, Reject
 * ("Declined" on the record) ends it. Both of the last two need a reason.
 */
export type RequestDecision = 'Approved' | 'Changes requested' | 'Declined';

/** XC-004: the shortest reason a rejection or a send-back is given with. */
const MIN_DECISION_NOTE = 10;

/** Report R25. What an approval of a request is checked against, held. */
export interface RequestLimits {
  /** What the brand can still approve: its allocation less its approved lines. */
  headroom?: number;
  /** The brand's name, for the refusal. */
  brandName?: string;
}

/**
 * Report R25. Why a request cannot be approved into the plan at its amount, or null: above
 * the single-amount ceiling, or more than the brand has left to approve.
 */
export function requestApprovalLimit(request: Pick<PlanRequest, 'requestedBudget'>, limits: RequestLimits = {}): string | null {
  const problem = amountProblem(request.requestedBudget);
  if (problem) return problem;
  if (limits.headroom !== undefined && request.requestedBudget > limits.headroom) {
    const left = Math.max(0, limits.headroom);
    return `${limits.brandName ?? 'This brand'} has ${heldText(left)} left to approve, so ${heldText(request.requestedBudget)} cannot be approved. Move budget to it or reduce the request first.`;
  }
  return null;
}

/**
 * Approve, send back or reject a submitted request. An approved one enters the annual
 * plan, so the result carries the plan line to create.
 */
export function decideRequest(
  request: PlanRequest,
  decision: RequestDecision,
  weights: ScoreWeights,
  actorStakeholderId: string,
  businessUnitId?: string,
  note = '',
  limits: RequestLimits = {},
): DecisionResult {
  if (request.status !== 'Submitted') {
    return { ok: false, error: 'Only a submitted request can be decided.' };
  }
  if (isOwnDecision(actorStakeholderId, request.requesterStakeholderId)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (request.leadReview && request.leadReview.state !== 'Approved') {
    return { ok: false, error: `This request is with the ${request.leadReview.leadRole}, who reviews it first.` };
  }
  const reason = note.trim();
  if (decision !== 'Approved' && reason.length < MIN_DECISION_NOTE) {
    return {
      ok: false,
      error: decision === 'Declined' ? 'Give the reason for rejecting this request.' : 'Say what needs to change.',
    };
  }
  if (decision === 'Changes requested') {
    return {
      ok: true,
      patch: { status: 'Draft', changesRequested: { note: reason, by: actorStakeholderId, at: DEMO_NOW_ISO }, savedAt: DEMO_NOW_ISO },
      event: { notice: REQUEST_DECIDED_PREFIX, kind: 'decided', subjectId: request.id, actorId: actorStakeholderId, outcome: decision },
    };
  }
  if (decision === 'Approved') {
    const refused = requestApprovalLimit(request, limits);
    if (refused) return { ok: false, error: refused };
  }
  const patch: Partial<PlanRequest> = {
    status: decision,
    scoreAtDecision: scoreRequest(request.scores, weights),
    decidedBy: actorStakeholderId,
    decidedAt: DEMO_NOW_ISO,
    ...(decision === 'Declined' ? { decisionNote: reason } : {}),
  };
  /* XC-001: the requester is told (REQUEST_DECIDED_PREFIX's row); an approval also asks finance. */
  const event: DecisionEvent = { notice: REQUEST_DECIDED_PREFIX, kind: 'decided', subjectId: request.id, actorId: actorStakeholderId, outcome: decision };
  return decision === 'Approved'
    ? { ok: true, patch, planLine: lineFromRequest(request, businessUnitId), event }
    : { ok: true, patch, event };
}

/* ------------------------------------------------------------------ */
/* WF-001 hand-offs: who is told at each step                          */
/* ------------------------------------------------------------------ */

type Person = Pick<Stakeholder, 'id' | 'role' | 'name' | 'brandIds'>;

/** The one person a role's work reaches: the holder of the role with the narrowest brand list. */
export function holderOfRole<T extends Pick<Stakeholder, 'role' | 'brandIds'>>(people: readonly T[], role: AppRole, brandId?: string): T | undefined {
  const holders = people.filter((p) => p.role === role && (!brandId || p.brandIds.includes(brandId)));
  return holders.reduce<T | undefined>((best, p) => (!best || p.brandIds.length < best.brandIds.length ? p : best), undefined);
}

/** A notice id that no stored notice already uses: a request sent back and resubmitted is told again. */
export function freshNoticeId(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  let n = 2;
  while (existing.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function notice(id: string, recipientStakeholderId: string, subjectEntity: Notification['subjectEntity'], subjectId: string, message: string, at: string, kind: Notification['notifKind'] = 'approval-due'): Notification {
  return { id, recipientStakeholderId, notifKind: kind, subjectEntity, subjectId, message, read: false, at, createdAt: at, updatedAt: at };
}

/** Prefixes the bell routes on: a request waiting on the CMO opens Approvals, a decided one opens Planning. */
export const REQUEST_ASK_PREFIX = 'NTF-PRQ-ASK-';
export const REQUEST_DECIDED_PREFIX = 'NTF-PRQ-DEC-';
/** A plan line waiting on the Finance Analyst or the CFO opens Approvals. */
export const PLAN_LINE_ASK_PREFIX = 'NTF-PLN-ASK-';
/** FIN-007: a plan line finance returned reaches its requester, on Planning > Intake. */
export const PLAN_LINE_RETURNED_PREFIX = 'NTF-PLN-RET-';

export interface NoticeContext {
  people: readonly Person[];
  brandName: (brandId: string) => string;
  /** Held money as the company reads it. */
  money: (held: number) => string;
  existingIds: ReadonlySet<string>;
  at?: string;
}

/**
 * WF-001 step 1. A submitted request reaches the CMO, unless a lead reviews it first:
 * "REQ-011 G4 Hearth Tea iced launch request from Head of Brand, Meridian is waiting on
 * your decision (€42,017, Hearth Tea), required by Jan 15."
 */
export function requestSubmittedNotices(request: PlanRequest, ctx: NoticeContext): Notification[] {
  if (request.status !== 'Submitted') return [];
  if (request.leadReview && request.leadReview.state !== 'Approved') return [];
  const at = ctx.at ?? DEMO_NOW_ISO;
  const cmo = holderOfRole(ctx.people, PLAN_APPROVER_ROLE);
  const requester = ctx.people.find((p) => p.id === requesterOf(request));
  if (!cmo || cmo.id === requester?.id) return [];
  const due = request.requiredBy ? `, required by ${fmtDateShort(request.requiredBy)}` : '';
  const message = `${request.id} ${request.name} from ${requester?.name ?? 'a requester'} is waiting on your decision (${ctx.money(request.requestedBudget)}, ${ctx.brandName(request.brandId)})${due}.`;
  return [notice(freshNoticeId(`${REQUEST_ASK_PREFIX}${request.id}-${cmo.id}`, ctx.existingIds), cmo.id, 'Budget', request.id, message, at)];
}

/**
 * WF-001 step 2. The requester hears the CMO's decision; on an approval the Finance Analyst
 * hears the line is waiting on finance. Nobody is told of their own decision.
 */
export function requestDecidedNotices(
  request: PlanRequest,
  decision: RequestDecision,
  note: string,
  actorId: string,
  ctx: NoticeContext,
): Notification[] {
  const at = ctx.at ?? DEMO_NOW_ISO;
  const requesterId = requesterOf(request);
  const on = fmtDate(at);
  const toRequester =
    decision === 'Approved'
      ? `${request.id} was approved by the CMO on ${on} and entered the annual plan. It is waiting on finance.`
      : decision === 'Changes requested'
        ? `${request.id} needs changes: ${note.trim()}`
        : `${request.id} was rejected by the CMO on ${on}: ${note.trim()}`;
  const out: Notification[] = [];
  if (requesterId && requesterId !== actorId) {
    out.push(notice(freshNoticeId(`${REQUEST_DECIDED_PREFIX}${request.id}-${requesterId}`, ctx.existingIds), requesterId, 'Budget', request.id, toRequester, at, 'assignment'));
  }
  if (decision === 'Approved') out.push(...financeAskNotices(request, actorId, ctx));
  return out;
}

/**
 * WF-001 step 2 to 3 (FIN-007). A request that entered the annual plan reaches the Finance
 * Analyst: "REQ-011 G4 Hearth Tea iced launch request (€42,017, Hearth Tea) entered the annual
 * plan and is waiting on your finance approval." Every path into the plan tells finance the
 * same way: Planning > Intake, Approvals, the cleared-requests card and a promoted idea.
 */
export function financeAskNotices(request: PlanRequest, actorId: string, ctx: NoticeContext): Notification[] {
  const analyst = holderOfRole(ctx.people, FINANCE_ANALYST_ROLE);
  if (!analyst || analyst.id === actorId) return [];
  const lineId = `PLN-${request.id}`;
  return [notice(
    freshNoticeId(`${PLAN_LINE_ASK_PREFIX}${lineId}-${analyst.id}`, ctx.existingIds),
    analyst.id, 'Budget', lineId,
    `${request.id} ${request.name} (${ctx.money(request.requestedBudget)}, ${ctx.brandName(request.brandId)}) entered the annual plan and is waiting on your finance approval.`,
    ctx.at ?? DEMO_NOW_ISO,
  )];
}

/** What a row that waits on the CMO reads for everyone else: "Waiting on CMO (Chief Marketing Officer, Meridian)". */
export function requestWaitingOn(request: PlanRequest, people: readonly Person[]): string | null {
  if (request.status !== 'Submitted') return null;
  if (request.leadReview && request.leadReview.state !== 'Approved') return null;
  const cmo = holderOfRole(people, PLAN_APPROVER_ROLE);
  return `Waiting on ${PLAN_APPROVER_ROLE}${cmo ? ` (${cmo.name})` : ''}`;
}

/** Plan lines with a request-backed line mirroring its live request. */
export function annualPlan(lines: PlanLine[], requests: PlanRequest[]): PlanLine[] {
  return lines.flatMap((line) => {
    if (!line.requestId) return [line];
    const request = requests.find((r) => r.id === line.requestId);
    if (request?.status !== 'Approved') return [];
    return [
      {
        ...line,
        name: request.name,
        planned: request.requestedBudget,
        locked: request.locked,
        brandId: request.brandId,
      },
    ];
  });
}

export interface QuarterLockState {
  allowed: boolean;
  quarter: string;
  reason?: string;
}

/** One lock per quarter, taken once the quarter has started. */
export function quarterLockState(locks: PlanLock[], today = TODAY): QuarterLockState {
  const quarter = quarterOf(today);
  return locks.some((l) => l.quarter === quarter)
    ? {
        allowed: false,
        quarter,
        reason: `${quarter} is locked. The next lock opens on ${nextQuarterStart(today)}.`,
      }
    : { allowed: true, quarter };
}

export type LockResult =
  | { ok: false; error: string }
  | { ok: true; lock: PlanLock; requestIds: string[]; lineIds: string[] };

/** What a quarter lock covers: everything in the plan, whatever the scope. */
export function lockPlan(
  requests: PlanRequest[],
  lines: PlanLine[],
  locks: PlanLock[],
  actorStakeholderId: string,
  today = TODAY,
): LockResult {
  const state = quarterLockState(locks, today);
  if (!state.allowed) return { ok: false, error: state.reason ?? 'The plan cannot be locked.' };
  const requestIds = requests.filter((r) => r.status === 'Approved' && !r.locked).map((r) => r.id);
  const lineIds = lines.filter((l) => !l.requestId && !l.locked).map((l) => l.id);
  return {
    ok: true,
    requestIds,
    lineIds,
    lock: {
      id: `LCK-${state.quarter.replace(' ', '-')}`,
      quarter: state.quarter,
      lockedAt: DEMO_NOW_ISO,
      lockedBy: actorStakeholderId,
      itemIds: [...requestIds, ...lineIds],
    },
  };
}

function samePatch(a: PlanPatch, b: PlanPatch): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && JSON.stringify(a[key]) === JSON.stringify(b[key]))
  );
}

export type EditVerdict = { ok: true; changeRequestId?: string } | { ok: false; error: string };

/**
 * Report R01. The fields whose change on an approved request or a funded plan line goes back
 * for approval: its money, its date and what it is for. A name, an attachment or a persona
 * saves as before.
 */
export const REAPPROVAL_FIELDS: readonly string[] = [
  'requestedBudget', 'planned', 'requiredBy', 'brandId', 'regionId', 'regionIds', 'goalId', 'focusAreaId', 'outputType', 'channelKind',
];

/** Report R01. Whether a patch changes anything an approval was given on. */
export const touchesApproval = (patch: PlanPatch): boolean => Object.keys(patch).some((key) => REAPPROVAL_FIELDS.includes(key));

export const REAPPROVAL_REFUSAL =
  'This item is approved, so a change to its budget, date or scope goes back for approval. Raise a change request: the approved figure stands until the change is approved.';

/**
 * FR-1.2.04. Every edit to a plan item passes through here. A locked item takes
 * an edit only under an approved, unspent change request for those exact values.
 * Report R01: so does an approved request or a funded line, for its budget, date or scope.
 */
export function guardPlanEdit(
  target: { id: string; locked: boolean; approved?: boolean },
  patch: PlanPatch,
  changeRequests: ChangeRequest[],
): EditVerdict {
  if (Object.keys(patch).length === 0) return { ok: true };
  const reapproval = Boolean(target.approved) && touchesApproval(patch);
  if (!target.locked && !reapproval) return { ok: true };
  const forTarget = changeRequests.filter((c) => c.targetId === target.id);
  const approved = forTarget.filter((c) => c.status === 'Approved');
  const match = approved.find((c) => samePatch(c.patch, patch));
  if (match) return { ok: true, changeRequestId: match.id };
  return {
    ok: false,
    error:
      approved.length > 0
        ? `This item is ${target.locked ? 'locked' : 'approved'}, and its approved change request covers different values.`
        : target.locked
          ? 'This item is locked. The edit needs an approved change request.'
          : REAPPROVAL_REFUSAL,
  };
}

/** Report R01. Whether a request has been approved into the plan, so its money is re-approved on change. */
export const isApprovedRequest = (request: Pick<PlanRequest, 'status'> | undefined): boolean => request?.status === 'Approved';

/**
 * Report R01. "Re-approval needed" while a change to this item waits for its decision or to be
 * applied; null otherwise. The item keeps its approved figure meanwhile.
 */
export function reapprovalOf(targetId: string, changeRequests: readonly Pick<ChangeRequest, 'targetId' | 'status' | 'patch'>[]): string | null {
  return changeRequests.some((c) => c.targetId === targetId && (c.status === 'Requested' || c.status === 'Approved') && touchesApproval(c.patch))
    ? REAPPROVAL_STATUS
    : null;
}

/** A request-backed line is edited on its request, so there is one source. */
export function planEditTarget(line: PlanLine): {
  kind: ChangeRequest['targetKind'];
  id: string;
  locked: boolean;
  approved: boolean;
} {
  /* Report R01: a request-backed line is in the plan only once its request is approved. */
  return line.requestId
    ? { kind: 'request', id: line.requestId, locked: line.locked, approved: true }
    : { kind: 'line', id: line.id, locked: line.locked, approved: line.budgetApproved };
}

/** Report R01. What a line cannot be cut below: money already spent on it or promised to a supplier. */
export function spentOnLine(line: Pick<PlanLine, 'id' | 'actuals'>, commitments: readonly Pick<Commitment, 'planLineId' | 'amount'>[]): number {
  const committed = sum(commitments.filter((c) => c.planLineId === line.id).map((c) => c.amount));
  return Math.max(actualForPeriod(line, YEAR_TO_DATE), committed);
}

/** Report R01 and R25. Why a new planned amount cannot be taken, or null: bounds, and never below spend. */
export function plannedAmountProblem(held: number, spent = 0): string | null {
  return amountProblem(held, { floor: spent, floorWhat: 'already spent or committed on this line' });
}

/** The fields a plan line edit really changes, keyed for its edit target. */
export function linePatch(line: PlanLine, values: { name: string; planned: number }): PlanPatch {
  const patch: PlanPatch = {};
  if (values.name !== line.name) patch.name = values.name;
  if (values.planned !== line.planned) {
    patch[line.requestId ? 'requestedBudget' : 'planned'] = values.planned;
  }
  return patch;
}

const PATCH_LABELS: Record<string, string> = {
  name: 'Name',
  planned: 'Planned',
  requestedBudget: 'Requested budget',
  requiredBy: 'Required by',
  goalId: 'Goal',
  focusAreaId: 'Focus area',
  brandId: 'Brand',
  outputType: 'Output type',
  channelKind: 'Channel',
  ownerStakeholderId: 'Owner',
  attachments: 'Attachments',
  lessonIds: 'Attached reviews',
  personaIds: 'Personas',
  scores: 'Scoring inputs',
};
const MONEY_FIELDS = ['planned', 'requestedBudget'];

/** One line per changed field. `money` lets the page mask amounts by role. */
export function describePatch(
  change: Pick<ChangeRequest, 'before' | 'patch'>,
  money: (amount: number) => string,
): string[] {
  return Object.keys(change.patch).map((key) => {
    const show = (value: unknown): string => {
      if (MONEY_FIELDS.includes(key)) return money(Number(value));
      if (Array.isArray(value)) return `${value.length} selected`;
      return typeof value === 'object' ? 'revised values' : String(value ?? 'none');
    };
    return `${PATCH_LABELS[key] ?? key}: ${show(change.before[key])} to ${show(change.patch[key])}`;
  });
}

const PLAN_CHANGE_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([PLAN_APPROVER_ROLE, FINANCE_ROLE], 'planning', 'A');

/** Report R01. The amount a change brings an item to, held, or null when it changes no money. */
export function changeAmount(change: Pick<ChangeRequest, 'patch'>): number | null {
  const value = change.patch.requestedBudget ?? change.patch.planned;
  return typeof value === 'number' ? value : null;
}

export const cmoChangeRefusal = (): string =>
  `Above ${heldText(CMO_APPROVAL_THRESHOLD_USD)} a change to an approved budget is the ${PLAN_APPROVER_ROLE}'s to approve.`;

/**
 * Which roles may approve a change of this amount. Report R01: a change that brings a budget
 * above the CMO threshold is the CMO's alone (FR-PP-10), and the CMO's own such change goes
 * to the Chief Executive.
 */
function changeApproverRoles(requesterIsCmo: boolean, amount: number | null): readonly AppRole[] {
  if (amount !== null && needsCmoApproval(amount)) return requesterIsCmo ? [FINANCE_ROLE] : [PLAN_APPROVER_ROLE];
  return PLAN_CHANGE_APPROVER_ROLES;
}

/**
 * Report R29. Who approves a change to a plan item, set by the rules and never picked by
 * the person asking: of the people who approve plan changes (Report R01: only the CMO above
 * the threshold), the narrowest holder of the item's brand who works its market. The India
 * Regional Retail Manager never approves a Brazil line, and nobody approves their own change.
 */
export function changeApproverFor<T extends Pick<Stakeholder, 'id' | 'role' | 'brandIds'>>(
  target: { brandId: string; regionIds: readonly string[] },
  requesterStakeholderId: string,
  people: readonly T[],
  marketsOf: (person: T) => readonly string[] | null,
  amount: number | null = null,
): T | undefined {
  const requesterIsCmo = people.some((p) => p.id === requesterStakeholderId && p.role === PLAN_APPROVER_ROLE);
  return scopedApproverFor(people, changeApproverRoles(requesterIsCmo, amount), target, marketsOf, requesterStakeholderId);
}

/** The people who may approve a change: never the person asking for it (Report R01 roles by amount). */
export function approverCandidates(
  stakeholders: Stakeholder[],
  requesterStakeholderId: string,
  amount: number | null = null,
): Stakeholder[] {
  const requesterIsCmo = stakeholders.some((s) => s.id === requesterStakeholderId && s.role === PLAN_APPROVER_ROLE);
  /* The CMO never approves their own change: above the threshold theirs goes to the Chief Executive. */
  const roles = changeApproverRoles(requesterIsCmo, amount);
  return stakeholders.filter((s) => roles.includes(s.role) && s.id !== requesterStakeholderId);
}

/** What the launch behind a request is waiting on, read from the live records. */
export interface LaunchContext {
  campaigns: readonly Pick<Campaign, 'id' | 'ideaId' | 'brandId'>[];
  contents: readonly Pick<Content, 'id' | 'campaignId' | 'status'>[];
  approvals: readonly Pick<Approval, 'subjectEntity' | 'subjectId' | 'status' | 'approverStakeholderId'>[];
  stakeholders: readonly Pick<Stakeholder, 'id' | 'role'>[];
  claims: readonly Pick<Claim, 'brandId' | 'status'>[];
}

const OPEN_APPROVAL: readonly ApprovalStatus[] = ['Requested', 'In Review', 'Changes Requested', 'Escalated'];
const LEGAL_ROLE: AppRole = 'Legal/Compliance Reviewer';

/**
 * PLAN-001. Why the launch a request feeds cannot take money yet, or null: its content is
 * in Rework, or an approval on it waits on Legal. A brand claim still in review (not yet
 * substantiated) is named beside either, as "Blocked: launch in Rework, claim not
 * substantiated". A request with no launch behind it is never blocked here.
 */
export function launchBlockOf(
  request: Pick<PlanRequest, 'ideaId' | 'brandId'> | undefined,
  context: LaunchContext,
): string | null {
  if (!request?.ideaId) return null;
  const campaigns = context.campaigns.filter((c) => c.ideaId === request.ideaId);
  if (campaigns.length === 0) return null;
  const ids = new Set(campaigns.map((c) => c.id));
  const launchContent = context.contents.filter((c) => c.campaignId !== undefined && ids.has(c.campaignId));
  const contentIds = new Set(launchContent.map((c) => c.id));
  const rework = launchContent.some((c) => c.status === 'Rework');
  const legal = new Set(context.stakeholders.filter((s) => s.role === LEGAL_ROLE).map((s) => s.id));
  const awaitingLegal = context.approvals.some(
    (a) =>
      OPEN_APPROVAL.includes(a.status) &&
      legal.has(a.approverStakeholderId) &&
      ((a.subjectEntity === 'Campaign' && ids.has(a.subjectId)) || (a.subjectEntity === 'Content' && contentIds.has(a.subjectId))),
  );
  if (!rework && !awaitingLegal) return null;
  const brands = new Set(campaigns.map((c) => c.brandId).concat(request.brandId));
  const unproven = context.claims.some((c) => brands.has(c.brandId) && c.status === 'In review');
  const parts = [rework ? 'launch in Rework' : 'launch awaiting Legal', ...(unproven ? ['claim not substantiated'] : [])];
  return `Blocked: ${parts.join(', ')}`;
}

/**
 * Why this person cannot approve this plan line, or null. A line a request raised keeps its
 * requester. `launchBlock` is `launchBlockOf` for the line's request (PLAN-001).
 */
export function lineApprovalBlock(
  line: Pick<PlanLine, 'requestId' | 'budgetApproved'> & Partial<Pick<PlanLine, 'planned' | 'financeApprovedBy' | 'financeReturn'>>,
  requests: readonly Pick<PlanRequest, 'id' | 'requesterStakeholderId'>[],
  rights: Pick<PlanningRights, 'canApproveBudget'>,
  actorStakeholderId: string,
  launchBlock: string | null = null,
  route?: PlanLineRoute,
): string | null {
  if (line.budgetApproved) return 'This line is already approved.';
  if (!rights.canApproveBudget) return `Finance approves this line: the ${FINANCE_ANALYST_ROLE} or the CFO.`;
  if (route) {
    const turn = planLineTurnBlock(line, route);
    if (turn) return turn;
  }
  if (launchBlock) return launchBlock;
  if (route?.financeBlock) return route.financeBlock;
  const requester = requests.find((r) => r.id === line.requestId)?.requesterStakeholderId;
  return isOwnDecision(actorStakeholderId, requester) ? OWN_DECISION_REFUSAL : null;
}

/* ------------------------------------------------------------------ */
/* WF-001 step 3: the plan line's route through finance                */
/* ------------------------------------------------------------------ */

/**
 * WF-001, PLAN-001 and FIN-007. Finance funds a plan line, on /planning and on /finance
 * alike: the Marketing Finance Analyst approves it, and above the approval limit (€51,354
 * on Meridian, the limit moves use) the Chief Executive, acting as CFO, funds it after the
 * analyst. Each step reaches one person.
 */
export type PlanLineStage = 'finance' | 'cfo' | 'funded' | 'returned';

type LineStep = Partial<Pick<PlanLine, 'budgetApproved' | 'financeApprovedBy' | 'planned' | 'financeReturn'>>;

export interface PlanLineRoute {
  /** The signed-in person's role: the step decides whose turn it is. */
  role: AppRole;
  /** Held money: above it the CFO funds the line after the Finance Analyst. */
  limit: number;
  people: readonly Person[];
  /** Finance's own reason a line cannot take money yet (no category), from the finance line. */
  financeBlock?: string | null;
}

export function planLineStage(line: LineStep, limit: number): PlanLineStage {
  if (line.budgetApproved) return 'funded';
  /* FIN-007: a returned line waits on its requester, not on finance, until resubmitted. */
  if (line.financeReturn) return 'returned';
  return line.financeApprovedBy && (line.planned ?? 0) > limit ? 'cfo' : 'finance';
}

/** Whose step it is now: the Finance Analyst, then the CFO above the limit. */
export const planLineStepRole = (stage: PlanLineStage): AppRole | null =>
  stage === 'finance' ? FINANCE_ANALYST_ROLE : stage === 'cfo' ? FINANCE_ROLE : null;

/** Why it is not this person's turn, naming whose it is. Null when it is theirs. */
function planLineTurnBlock(line: LineStep, route: PlanLineRoute): string | null {
  const stage = planLineStage(line, route.limit);
  if (stage === 'returned') return `Returned to the requester: ${line.financeReturn?.reason ?? ''}`.trim();
  const stepRole = planLineStepRole(stage);
  if (!stepRole || stepRole === route.role) return null;
  return `Waiting on ${planLineWaitingOn(line, route)}`;
}

/** "Marketing Finance Analyst, Meridian" or "CFO (Chief Executive, Meridian Consumer Group)". */
function planLineWaitingOn(line: LineStep, route: Pick<PlanLineRoute, 'limit' | 'people'>): string {
  const stage = planLineStage(line, route.limit);
  const role = planLineStepRole(stage);
  const holder = role ? holderOfRole(route.people, role) : undefined;
  if (stage === 'cfo') return `CFO${holder ? ` (${holder.name})` : ''}`;
  return holder?.name ?? `the ${FINANCE_ANALYST_ROLE}`;
}

/** What a reader who does not hold the step sees in place of "Approve line". */
export function planLineStatusText(line: LineStep, limit: number): string {
  const stage = planLineStage(line, limit);
  if (stage === 'returned') return 'Returned to requester';
  return stage === 'funded' ? 'Approved' : stage === 'cfo' ? 'Awaiting CFO' : 'Awaiting finance';
}

/** Deterministic, so approving a line twice can never write the same notice twice. */
export const planLineNoticeId = (lineId: string, recipientId: string): string => `NTF-PLN-${lineId}-${recipientId}`;

export type PlanLineApproval =
  | { ok: false; error: string }
  | {
      ok: true;
      patch: Partial<Pick<PlanLine, 'budgetApproved' | 'budgetApprovedBy' | 'budgetApprovedAt' | 'financeApprovedBy' | 'financeApprovedAt'>>;
      notices: Notification[];
      /** The sentence the notices carry. */
      message: string;
      /** The toast: "PLN-REQ-011 funded", or the line waiting on the CFO. */
      toast: string;
      funded: boolean;
    };

/**
 * PLAN-001 and WF-001. One finance step on one plan line. Refused for anyone whose step it
 * is not, for the requester, and while the launch is blocked. At or below the limit the
 * Finance Analyst funds it; above, the analyst's approval sends it to the CFO, who funds it.
 * Funding records who and when, and tells the requester ("Your plan line <name> is funded
 * (€42,017), approved by <name> on Oct 31, 2026.") and the CMO ("Plan line <name> (€42,017)
 * approved by <name> on Oct 31, 2026.").
 */
export function approvePlanLine(
  line: Pick<PlanLine, 'id' | 'name' | 'planned' | 'requestId' | 'budgetApproved'> & Partial<Pick<PlanLine, 'financeApprovedBy' | 'financeReturn'>>,
  context: {
    requests: readonly Pick<PlanRequest, 'id' | 'requesterStakeholderId' | 'ownerStakeholderId'>[];
    rights: Pick<PlanningRights, 'canApproveBudget'>;
    actorId: string;
    actorName: string;
    /** The signed-in role, whose step it must be. */
    actorRole: AppRole;
    limit: number;
    launchBlock: string | null;
    financeBlock?: string | null;
    people: readonly Person[];
    existingIds?: ReadonlySet<string>;
    at?: string;
  },
): PlanLineApproval {
  const { requests, rights, actorId, actorName, actorRole, limit, launchBlock, financeBlock, people, at = DEMO_NOW_ISO } = context;
  const existing = context.existingIds ?? new Set<string>();
  const blocked = lineApprovalBlock(line, requests, rights, actorId, launchBlock, { role: actorRole, limit, people, financeBlock });
  if (blocked) return { ok: false, error: blocked };
  const amount = fmtMoneyIn(line.planned, HELD_CURRENCY);
  const on = fmtDate(at);
  const stage = planLineStage(line, limit);

  /* Above the limit the analyst's approval is the first of two: the CFO funds it. */
  if (stage === 'finance' && line.planned > limit) {
    const cfo = holderOfRole(people, FINANCE_ROLE);
    const message = `Plan line ${line.name} (${amount}) was approved by ${actorName} on ${on} and is waiting on your approval as CFO (above ${fmtMoneyIn(limit, HELD_CURRENCY)}).`;
    return {
      ok: true,
      funded: false,
      patch: { financeApprovedBy: actorId, financeApprovedAt: at },
      message,
      toast: `${line.id} approved by finance; above ${fmtMoneyIn(limit, HELD_CURRENCY)} it waits on the CFO`,
      notices: cfo && cfo.id !== actorId
        ? [notice(freshNoticeId(`${PLAN_LINE_ASK_PREFIX}${line.id}-${cfo.id}`, existing), cfo.id, 'Budget', line.id, message, at)]
        : [],
    };
  }

  const request = requests.find((r) => r.id === line.requestId);
  const message = `Plan line ${line.name} (${amount}) approved by ${actorName} on ${on}.`;
  const toRequester = `Your plan line ${line.name} is funded (${amount}), approved by ${actorName} on ${on}.`;
  const askers = [...new Set([request ? requesterOf(request) : undefined, request?.ownerStakeholderId])]
    .filter((id): id is string => Boolean(id) && id !== actorId);
  const cmo = holderOfRole(people, PLAN_APPROVER_ROLE)?.id;
  const notices = [
    ...askers.map((id) => notice(planLineNoticeId(line.id, id), id, 'Budget', line.id, toRequester, at)),
    ...(cmo && cmo !== actorId && !askers.includes(cmo) ? [notice(planLineNoticeId(line.id, cmo), cmo, 'Budget', line.id, message, at)] : []),
  ];
  return {
    ok: true,
    funded: true,
    patch: {
      budgetApproved: true,
      budgetApprovedBy: actorId,
      budgetApprovedAt: at,
      ...(stage === 'finance' ? { financeApprovedBy: actorId, financeApprovedAt: at } : {}),
    },
    message,
    toast: `${line.id} funded`,
    notices,
  };
}

export type PlanLineReturn =
  | { ok: false; error: string }
  | { ok: true; patch: Pick<PlanLine, 'financeReturn' | 'financeApprovedBy' | 'financeApprovedAt'>; notices: Notification[]; toast: string };

/**
 * FIN-007 and FIN-008. Finance returns a plan line to its requester with a reason, from the
 * same step that approves it (the Finance Analyst, or the CFO above the limit). The line
 * leaves finance's queue, reads "Returned to requester", and the requester and the request's
 * owner are told: "Finance returned plan line <name> (€42,017): <reason>. Edit the request
 * and resubmit it to finance." The line comes back to finance when the requester resubmits.
 */
export function returnPlanLine(
  line: Pick<PlanLine, 'id' | 'name' | 'planned' | 'requestId' | 'budgetApproved'> & Partial<Pick<PlanLine, 'financeApprovedBy' | 'financeReturn'>>,
  reason: string,
  context: {
    requests: readonly Pick<PlanRequest, 'id' | 'requesterStakeholderId' | 'ownerStakeholderId'>[];
    rights: Pick<PlanningRights, 'canApproveBudget'>;
    actorId: string;
    actorName: string;
    actorRole: AppRole;
    limit: number;
    people: readonly Person[];
    existingIds?: ReadonlySet<string>;
    at?: string;
  },
): PlanLineReturn {
  const { requests, rights, actorId, actorName, actorRole, limit, people, at = DEMO_NOW_ISO } = context;
  const problem = reasonProblem(reason, true);
  if (problem) return { ok: false, error: problem };
  /* The step's own checks, without the launch or category blocks: those are reasons to return it. */
  const blocked = lineApprovalBlock(line, requests, rights, actorId, null, { role: actorRole, limit, people });
  if (blocked) return { ok: false, error: blocked };
  const request = requests.find((r) => r.id === line.requestId);
  const existing = new Set(context.existingIds ?? []);
  const text = reason.trim();
  const message = `Finance returned plan line ${line.name} (${fmtMoneyIn(line.planned, HELD_CURRENCY)}): ${text} Edit the request and resubmit it to finance. Returned by ${actorName} on ${fmtDate(at)}.`;
  const recipients = [...new Set([request ? requesterOf(request) : undefined, request?.ownerStakeholderId])]
    .filter((id): id is string => Boolean(id) && id !== actorId);
  const notices = recipients.map((id) => {
    const n = notice(freshNoticeId(`${PLAN_LINE_RETURNED_PREFIX}${line.id}-${id}`, existing), id, 'Budget', line.requestId ?? line.id, message, at, 'assignment');
    existing.add(n.id);
    return n;
  });
  return {
    ok: true,
    patch: { financeReturn: { by: actorId, at, reason: text }, financeApprovedBy: undefined, financeApprovedAt: undefined },
    notices,
    toast: `${line.id} returned to the requester`,
  };
}

/** FIN-007: the requester (or the request's owner) resubmits a returned line; anyone else cannot. */
export function resubmitRefusal(
  line: Pick<PlanLine, 'financeReturn'> | undefined,
  request: Pick<PlanRequest, 'requesterStakeholderId' | 'ownerStakeholderId'> | undefined,
  actorId: string,
): string | null {
  if (!line?.financeReturn) return 'This plan line is not returned.';
  if (!request || (requesterOf(request) !== actorId && request.ownerStakeholderId !== actorId)) return 'Only the requester resubmits a returned plan line.';
  return null;
}

/**
 * FIN-007. A returned line, edited on its request and resubmitted, is back with finance:
 * "Awaiting finance", and the Finance Analyst is told it came back.
 */
export function resubmitPlanLine(
  line: Pick<PlanLine, 'id' | 'name' | 'planned' | 'financeReturn'>,
  request: Pick<PlanRequest, 'id' | 'name' | 'requesterStakeholderId' | 'ownerStakeholderId'> | undefined,
  actorId: string,
  actorName: string,
  ctx: Pick<NoticeContext, 'people' | 'money' | 'existingIds' | 'at'>,
): { ok: false; error: string } | { ok: true; patch: Pick<PlanLine, 'financeReturn'>; notices: Notification[]; toast: string } {
  const refused = resubmitRefusal(line, request, actorId);
  if (refused) return { ok: false, error: refused };
  const analyst = holderOfRole(ctx.people, FINANCE_ANALYST_ROLE);
  const at = ctx.at ?? DEMO_NOW_ISO;
  const notices = analyst && analyst.id !== actorId
    ? [notice(
      freshNoticeId(`${PLAN_LINE_ASK_PREFIX}${line.id}-${analyst.id}`, ctx.existingIds), analyst.id, 'Budget', line.id,
      `${actorName} edited and resubmitted plan line ${line.name} (${ctx.money(line.planned)}) after finance returned it. It is waiting on your finance approval.`,
      at,
    )]
    : [];
  return { ok: true, patch: { financeReturn: undefined }, notices, toast: `${line.id} resubmitted to finance` };
}

/* ------------------------------------------------------------------ */
/* WF-001 step 4: a campaign from a funded line                        */
/* ------------------------------------------------------------------ */

/** The query a plan line's "Create campaign" opens New campaign with. */
export const PLAN_LINE_PARAM = 'planLine';

/** Why a line cannot open a campaign yet, or null: it must be funded and have none. */
export function campaignFromLineBlock(line: Pick<PlanLine, 'budgetApproved' | 'campaignId'> | undefined): string | null {
  if (!line) return 'This plan line no longer exists.';
  if (line.campaignId) return 'This plan line already has its campaign.';
  if (!line.budgetApproved) return 'Finance funds this line before a campaign is created from it.';
  return null;
}

/** What New campaign is filled with from a funded line (PLAN-012, CAMP-003). */
export interface LineCampaignSeed {
  name: string;
  brandId: string;
  businessUnitId: string;
  regionIds: string[];
  /** Held: fixed at the funded amount. */
  budget: number;
  ownerStakeholderId: string;
  goalId: string;
  focusAreaId: string;
  personaIds: string[];
  kpiIds: string[];
  strategyId?: string;
}

/**
 * WF-001 step 4. A funded line opens New campaign with its brand, business unit and market,
 * the request's goal, focus area and personas, the KPI that goal is measured on, and the
 * budget fixed at the funded amount. The owner defaults to the brand's Brand Manager.
 */
export function campaignSeedFromLine(
  line: Pick<PlanLine, 'name' | 'brandId' | 'businessUnitId' | 'regionIds' | 'planned' | 'requestId'>,
  request: PlanRequest | undefined,
  ctx: {
    focusAreas: readonly Pick<FocusArea, 'id' | 'strategyId' | 'planRegionId'>[];
    goals: readonly Pick<Goal, 'id' | 'kpiId' | 'focusAreaId'>[];
    strategies: readonly Pick<SeedDB['strategies'][number], 'id' | 'businessUnitId' | 'kpiIds'>[];
    kpis: readonly { id: string }[];
    people: readonly Person[];
    requestPersonas: Record<string, string[]>;
    /** Seed KPI id to dictionary KPI id, so a goal's measure finds the campaign KPI it reads. */
    seedMeasures?: Readonly<Record<string, string>>;
  },
): LineCampaignSeed {
  const focus = ctx.focusAreas.find((f) => f.id === request?.focusAreaId);
  const strategy = ctx.strategies.find((s) => s.id === focus?.strategyId);
  const goal = ctx.goals.find((g) => g.id === request?.goalId);
  const strategyKpis = (strategy?.kpiIds ?? []).filter((id) => ctx.kpis.some((k) => k.id === id));
  const measured = strategyKpis.filter((id) => goal && ctx.seedMeasures?.[id] === goal.kpiId);
  const owner = holderOfRole(ctx.people, 'Brand Manager', line.brandId);
  return {
    name: line.name,
    brandId: line.brandId,
    businessUnitId: line.businessUnitId ?? strategy?.businessUnitId ?? '',
    regionIds: line.regionIds.length > 0 ? [...line.regionIds] : focus?.planRegionId ? [focus.planRegionId] : [],
    budget: line.planned,
    ownerStakeholderId: owner?.id ?? request?.ownerStakeholderId ?? '',
    goalId: request?.goalId ?? '',
    focusAreaId: request?.focusAreaId ?? '',
    personaIds: request ? personasOf(request, ctx.requestPersonas) : [],
    kpiIds: (measured.length > 0 ? measured : strategyKpis).slice(0, 1),
    ...(strategy ? { strategyId: strategy.id } : {}),
  };
}

/**
 * WF-001 step 4. The campaign's owner (the brand's Brand Manager by default) is told:
 * "<campaign> was created from plan line <line> by <creator>. It is a draft owned by you,
 * budget €42,017." Nobody is told of their own campaign.
 */
export function planLineCampaignNotice(input: {
  campaignId: string;
  campaignName: string;
  lineName: string;
  creatorId: string;
  creatorName: string;
  ownerId: string;
  /** Held. */
  budget: number;
  at?: string;
}): Notification | null {
  const { campaignId, campaignName, lineName, creatorId, creatorName, ownerId, budget, at = DEMO_NOW_ISO } = input;
  if (!ownerId || ownerId === creatorId) return null;
  return notice(
    `NTF-CMP-PLN-${campaignId}-${ownerId}`, ownerId, 'Campaign', campaignId,
    `${campaignName} was created from plan line ${lineName} by ${creatorName}. It is a draft owned by you, budget ${fmtMoneyIn(budget, HELD_CURRENCY)}.`,
    at, 'assignment',
  );
}

/** Report R29. What the change dialog says when the rules find nobody to approve it. */
export const NO_CHANGE_APPROVER = 'No one who approves plan changes holds this brand and market, so the change cannot be routed.';

export function validateChangeRequest(
  draft: Pick<ChangeRequest, 'reason' | 'approverStakeholderId' | 'requesterStakeholderId' | 'patch'>,
  candidates: Stakeholder[],
): { reason?: string; approverStakeholderId?: string; patch?: string } {
  const errors: { reason?: string; approverStakeholderId?: string; patch?: string } = {};
  if (!draft.reason.trim()) errors.reason = 'Give a reason for the change.';
  if (!draft.approverStakeholderId) {
    errors.approverStakeholderId = candidates.length === 0 ? NO_CHANGE_APPROVER : 'Name an approver.';
  } else if (draft.approverStakeholderId === draft.requesterStakeholderId) {
    errors.approverStakeholderId = 'You cannot approve your own change request.';
  } else if (!candidates.some((s) => s.id === draft.approverStakeholderId)) {
    errors.approverStakeholderId = 'This person cannot approve plan changes.';
  }
  if (Object.keys(draft.patch).length === 0) errors.patch = 'There is no change to request.';
  return errors;
}

export type ChangeDecision =
  | { ok: false; error: string }
  | { ok: true; patch: Partial<Pick<ChangeRequest, 'status' | 'decidedAt' | 'decisionNote' | 'reviewedAt' | 'reviewNote'>>; event?: DecisionEvent };

/** Only the named approver decides, and only while the request is open. */
export function decideChangeRequest(
  change: ChangeRequest,
  decision: 'Approved' | 'Rejected',
  actorStakeholderId: string,
  note = '',
  actorRole?: AppRole,
): ChangeDecision {
  if (change.status !== 'Requested') {
    return { ok: false, error: 'This change request has already been decided.' };
  }
  if (actorStakeholderId !== change.approverStakeholderId) {
    return { ok: false, error: 'Only the named approver can decide this change request.' };
  }
  if (actorStakeholderId === change.requesterStakeholderId) {
    return { ok: false, error: 'You cannot approve your own change request.' };
  }
  if (changeAwaitsReview(change)) {
    return { ok: false, error: 'Waiting on the media review first.' };
  }
  /* Report R01: above the CMO threshold only the CMO approves, whoever was named. */
  const amount = changeAmount(change);
  if (decision === 'Approved' && actorRole && amount !== null && needsCmoApproval(amount) && actorRole !== PLAN_APPROVER_ROLE && actorRole !== FINANCE_ROLE) {
    return { ok: false, error: cmoChangeRefusal() };
  }
  if (decision === 'Approved' && amount !== null) {
    const problem = amountProblem(amount);
    if (problem) return { ok: false, error: problem };
  }
  return {
    ok: true,
    patch: { status: decision, decidedAt: DEMO_NOW_ISO, decisionNote: note },
    event: { notice: CHANGE_NOTICE_PREFIX, kind: 'decided', subjectId: change.id, actorId: actorStakeholderId, outcome: decision },
  };
}

/* ------------------------------------------------------------------ */
/* PLAN-011 and PLAN-013: the media review and the told decision       */
/* ------------------------------------------------------------------ */

/** PLAN-011. Who books the media, and so reviews a change to a line that books it. */
export const MEDIA_REVIEWER_ROLE = 'Paid Media Manager' as AppRole;

/** PLAN-011. A change to a plan line with media booked on it changes media weight. */
export function changesMediaWeight(
  target: Pick<ChangeRequest, 'targetKind' | 'targetId'>,
  commitments: readonly Pick<Commitment, 'planLineId' | 'kind' | 'amount'>[],
): boolean {
  return target.targetKind === 'line' && commitments.some((c) => c.planLineId === target.targetId && c.kind === 'Media booking' && c.amount > 0);
}

/** PLAN-011. The Paid Media Manager holding the line's brand reviews it; null when it books no media. */
export function mediaReviewerFor<T extends Pick<Stakeholder, 'id' | 'role' | 'brandIds'>>(
  target: Pick<ChangeRequest, 'targetKind' | 'targetId'>,
  brandId: string | undefined,
  commitments: readonly Pick<Commitment, 'planLineId' | 'kind' | 'amount'>[],
  people: readonly T[],
  requesterStakeholderId?: string,
): T | null {
  if (!changesMediaWeight(target, commitments)) return null;
  const reviewer = holderOfRole(people.filter((p) => p.id !== requesterStakeholderId), MEDIA_REVIEWER_ROLE, brandId)
    ?? holderOfRole(people.filter((p) => p.id !== requesterStakeholderId), MEDIA_REVIEWER_ROLE);
  return reviewer ?? null;
}

/** PLAN-011. The review comes first: the approver waits until the reviewer has passed it. */
export const changeAwaitsReview = (change: Pick<ChangeRequest, 'status' | 'reviewerStakeholderId' | 'reviewedAt'>): boolean =>
  change.status === 'Requested' && Boolean(change.reviewerStakeholderId) && !change.reviewedAt;

/** The person a change request waits on now: the reviewer first, then the approver. */
export const changeWaitsOn = (change: ChangeRequest): string =>
  changeAwaitsReview(change) ? (change.reviewerStakeholderId as string) : change.approverStakeholderId;

/** PLAN-011. The Paid Media Manager passes the change to its approver, or rejects it with a reason. */
export function reviewChangeRequest(
  change: ChangeRequest,
  decision: 'Approved' | 'Rejected',
  actorStakeholderId: string,
  note = '',
): ChangeDecision {
  if (!changeAwaitsReview(change)) return { ok: false, error: 'This change request is not waiting on a review.' };
  if (actorStakeholderId !== change.reviewerStakeholderId) return { ok: false, error: 'Only the named reviewer can review this change request.' };
  if (actorStakeholderId === change.requesterStakeholderId) return { ok: false, error: 'You cannot review your own change request.' };
  if (decision === 'Rejected' && !note.trim()) return { ok: false, error: 'Give the reason for rejecting.' };
  return {
    ok: true,
    patch: decision === 'Approved'
      ? { reviewedAt: DEMO_NOW_ISO, reviewNote: note.trim() }
      : { reviewedAt: DEMO_NOW_ISO, reviewNote: note.trim(), status: 'Rejected', decidedAt: DEMO_NOW_ISO, decisionNote: note.trim() },
  };
}

/** Change notices open the annual plan. */
export const CHANGE_NOTICE_PREFIX = 'NTF-CHG-';

/** "Sparkle Dish Multi-buy Season — India planned €485,528 → €509,804", or the fields that change. */
function changeSummary(change: ChangeRequest): string {
  const before = change.before.planned;
  const after = change.patch.planned;
  return typeof before === 'number' && typeof after === 'number'
    ? `${change.targetName} planned ${fmtMoneyIn(before, HELD_CURRENCY)} → ${fmtMoneyIn(after, HELD_CURRENCY)}`
    : change.targetName;
}

/**
 * PLAN-013. What a decision tells, and the toast. Approved: the requester is asked to apply it.
 * Rejected: the requester reads the reason. A review that passes tells the approver it is theirs.
 */
export function changeDecisionNotices(
  change: ChangeRequest,
  decision: 'Approved' | 'Rejected',
  ctx: { actorId: string; actorName: string; requesterName: string; approverName: string; note: string; reviewing: boolean; existingIds?: ReadonlySet<string>; at?: string },
): { toast: string; notices: Notification[] } {
  const at = ctx.at ?? DEMO_NOW_ISO;
  const on = fmtDate(at);
  const existing = ctx.existingIds ?? new Set<string>();
  const after = change.patch.planned;
  const to = (recipient: string, message: string): Notification =>
    notice(freshNoticeId(`${CHANGE_NOTICE_PREFIX}${change.id}-${recipient}`, existing), recipient, 'Budget', change.targetId, message, at, ctx.reviewing ? 'approval-due' : 'assignment');
  const reason = ctx.note.trim();
  if (decision === 'Rejected') {
    return {
      toast: `${change.id} rejected`,
      notices: change.requesterStakeholderId !== ctx.actorId
        ? [to(change.requesterStakeholderId, `${change.id} was rejected by ${ctx.actorName} on ${on}: ${reason}`)]
        : [],
    };
  }
  if (ctx.reviewing) {
    return {
      toast: `${change.id} reviewed: waiting for ${ctx.approverName}`,
      notices: [to(change.approverStakeholderId, `${change.id} was reviewed by ${ctx.actorName} on ${on} and waits on your decision: ${changeSummary(change)}.`)],
    };
  }
  const move = typeof after === 'number' ? ` to move ${change.targetName} to ${fmtMoneyIn(after, HELD_CURRENCY)}` : '';
  return {
    toast: `${change.id} approved: waiting for ${ctx.requesterName} to apply`,
    notices: change.requesterStakeholderId !== ctx.actorId
      ? [to(change.requesterStakeholderId, `${change.id} was approved by ${ctx.actorName} on ${on}. Apply it${move}.`)]
      : [],
  };
}

/** PLAN-013. Applying a change tells the Marketing Finance Analyst. */
export function changeAppliedNotices(
  change: ChangeRequest,
  ctx: { actorId: string; people: readonly Person[]; existingIds?: ReadonlySet<string>; at?: string },
): Notification[] {
  const at = ctx.at ?? DEMO_NOW_ISO;
  const analyst = holderOfRole(ctx.people, FINANCE_ANALYST_ROLE);
  if (!analyst || analyst.id === ctx.actorId) return [];
  const id = freshNoticeId(`${CHANGE_NOTICE_PREFIX}APL-${change.id}-${analyst.id}`, ctx.existingIds ?? new Set<string>());
  return [notice(id, analyst.id, 'Budget', change.targetId, `${change.id} applied: ${changeSummary(change)}.`, at, 'assignment')];
}

/* ------------------------------------------------------------------ */
/* FR-1.2.05 budget tracking                                           */
/* ------------------------------------------------------------------ */

/** Lines above this share of planned show the amber warning. */
export const COMMITTED_WARNING_PCT = 90;
export const DEFAULT_TOLERANCE_PCT = 1;
export const YEAR_TO_DATE = 'YTD';

/** The closed months of the demo year, oldest first. */
export function closedPeriods(today = TODAY): string[] {
  const [year, month] = today.split('-').map(Number);
  return Array.from(
    { length: month - 1 },
    (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`,
  );
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/** Strictly above the threshold; exactly 90 percent does not warn. */
export function isCommitmentWarning(planned: number, committed: number): boolean {
  return planned > 0 && committed * 100 > planned * COMMITTED_WARNING_PCT;
}

/** Positive means the forecast is over plan. `pct` is null without a plan. */
export function varianceOf(planned: number, forecast: number): { amount: number; pct: number | null } {
  const amount = forecast - planned;
  return { amount, pct: planned > 0 ? (amount / planned) * 100 : null };
}

export function validateTolerance(value: number): string | undefined {
  return Number.isFinite(value) && value >= 0 && value <= 25
    ? undefined
    : 'Enter a percentage from 0 to 25.';
}

/* ------------------------------------------------------------------ */
/* Report R27: a tolerance change is proposed, decided, and not applied */
/* backwards                                                           */
/* ------------------------------------------------------------------ */

export type ToleranceResult = { ok: false; error: string } | { ok: true; patch: Partial<PlanningSettings>; toast: string };

const changesOf = (settings: Pick<PlanningSettings, 'toleranceChanges'>): ToleranceChange[] => settings.toleranceChanges ?? [];

/** The change to the tolerance waiting for its second person, if any. */
export const pendingToleranceChange = (settings: Pick<PlanningSettings, 'toleranceChanges'>): ToleranceChange | undefined =>
  changesOf(settings).find((c) => c.status === 'Pending');

/**
 * Report R27. One finance person proposes a tolerance with a reason; nothing changes until a
 * second one approves it, and then only from the open month on.
 */
export function proposeToleranceChange(
  settings: PlanningSettings,
  value: number,
  reason: string,
  actorId: string,
  today: string = TODAY,
): ToleranceResult {
  const invalid = validateTolerance(value);
  if (invalid) return { ok: false, error: invalid };
  if (value === settings.tolerancePct) return { ok: false, error: `The tolerance is ${value.toFixed(1)}% already.` };
  if (pendingToleranceChange(settings)) return { ok: false, error: 'A tolerance change is already waiting for approval.' };
  const why = reasonProblem(reason, true);
  if (why) return { ok: false, error: why };
  const change: ToleranceChange = {
    id: `TOL-${String(changesOf(settings).length + 1).padStart(3, '0')}`,
    pct: value,
    previousPct: settings.tolerancePct,
    reason: reason.trim(),
    requestedBy: actorId,
    requestedAt: DEMO_NOW_ISO,
    effectiveFrom: today.slice(0, 7),
    status: 'Pending',
  };
  return {
    ok: true,
    patch: { toleranceChanges: [...changesOf(settings), change] },
    toast: `Tolerance ${value.toFixed(1)}% sent for approval. ${settings.tolerancePct.toFixed(1)}% stands until a second finance approver decides.`,
  };
}

/** Report R27. The second person decides; never the one who proposed it. */
export function decideToleranceChange(
  settings: PlanningSettings,
  decision: 'Approved' | 'Rejected',
  actorId: string,
  note = '',
  today: string = TODAY,
): ToleranceResult {
  const pending = pendingToleranceChange(settings);
  if (!pending) return { ok: false, error: 'No tolerance change is waiting.' };
  if (isOwnDecision(actorId, pending.requestedBy)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (decision === 'Rejected') {
    const why = reasonProblem(note, true);
    if (why) return { ok: false, error: why };
  }
  const decided: ToleranceChange = {
    ...pending,
    status: decision,
    decidedBy: actorId,
    decidedAt: DEMO_NOW_ISO,
    ...(note.trim() ? { note: note.trim() } : {}),
    /* In force from the month it is approved in, so a closed month keeps the tolerance it closed on. */
    ...(decision === 'Approved' ? { effectiveFrom: today.slice(0, 7) } : {}),
  };
  return {
    ok: true,
    patch: {
      toleranceChanges: changesOf(settings).map((c) => (c.id === pending.id ? decided : c)),
      ...(decision === 'Approved' ? { tolerancePct: pending.pct } : {}),
    },
    toast: decision === 'Approved'
      ? `Tolerance ${pending.pct.toFixed(1)}% approved, in force from ${decided.effectiveFrom}. Closed months keep ${pending.previousPct.toFixed(1)}%.`
      : `Tolerance change rejected: ${pending.previousPct.toFixed(1)}% stands.`,
  };
}

/**
 * Report R27. The tolerance a period is reconciled at. A closed month reads the tolerance in
 * force when it closed; the year to date reads the strictest of its closed months, so a
 * tolerance widened today never clears a gap already on the books.
 */
export function toleranceFor(settings: Pick<PlanningSettings, 'tolerancePct' | 'toleranceChanges'> | undefined, period: string, today: string = TODAY): number {
  if (!settings) return DEFAULT_TOLERANCE_PCT;
  const approved = changesOf(settings)
    .filter((c) => c.status === 'Approved')
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom, DEFAULT_LOCALE) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
  const base = approved[0]?.previousPct ?? settings.tolerancePct;
  const inForce = (month: string): number => {
    const applying = approved.filter((c) => c.effectiveFrom <= month);
    return applying[applying.length - 1]?.pct ?? base;
  };
  if (period === YEAR_TO_DATE) {
    const closed = closedPeriods(today);
    return closed.length === 0 ? settings.tolerancePct : Math.min(...closed.map(inForce));
  }
  return inForce(period);
}

/** Actuals loaded on the line for a month, or for the closed year to date. */
export function actualForPeriod(line: Pick<PlanLine, 'actuals'>, period: string): number {
  if (period === YEAR_TO_DATE) return sum(Object.values(line.actuals));
  return line.actuals[period] ?? 0;
}

/** What the extract holds for the same line and the same period. */
export function sapForPeriod(rows: SapExtractRow[], planLineId: string, period: string): number {
  return sum(
    rows
      .filter((r) => r.planLineId === planLineId && (period === YEAR_TO_DATE || r.period === period))
      .map((r) => r.amount),
  );
}

export interface Reconciliation {
  actual: number;
  sap: number;
  difference: number;
  differencePct: number | null;
  withinTolerance: boolean;
}

/** FR-1.2.05's acceptance check, as a percentage of the extract. */
export function reconcile(actual: number, sap: number, tolerancePct: number): Reconciliation {
  const difference = actual - sap;
  return {
    actual,
    sap,
    difference,
    differencePct: sap !== 0 ? (difference / sap) * 100 : null,
    withinTolerance: Math.abs(difference) * 100 <= Math.abs(sap) * tolerancePct,
  };
}

export interface BudgetRow {
  id: string;
  line: PlanLine;
  planned: number;
  purchaseOrders: number;
  mediaBookings: number;
  committed: number;
  committedPct: number | null;
  warning: boolean;
  reconciliation: Reconciliation;
  forecast: number;
  variance: number;
  variancePct: number | null;
}

export function budgetRow(
  line: PlanLine,
  commitments: Commitment[],
  extract: SapExtractRow[],
  period: string,
  tolerancePct: number,
): BudgetRow {
  const own = commitments.filter((c) => c.planLineId === line.id);
  const purchaseOrders = sum(own.filter((c) => c.kind === 'Purchase order').map((c) => c.amount));
  const mediaBookings = sum(own.filter((c) => c.kind === 'Media booking').map((c) => c.amount));
  const committed = purchaseOrders + mediaBookings;
  const variance = varianceOf(line.planned, line.forecast);
  return {
    id: line.id,
    line,
    planned: line.planned,
    purchaseOrders,
    mediaBookings,
    committed,
    committedPct: line.planned > 0 ? (committed / line.planned) * 100 : null,
    warning: isCommitmentWarning(line.planned, committed),
    reconciliation: reconcile(
      actualForPeriod(line, period),
      sapForPeriod(extract, line.id, period),
      tolerancePct,
    ),
    forecast: line.forecast,
    variance: variance.amount,
    variancePct: variance.pct,
  };
}

/** Replace a line's loaded actuals with the extract's figures. */
export function actualsFromExtract(rows: SapExtractRow[], planLineId: string): Record<string, number> {
  const actuals: Record<string, number> = {};
  for (const row of rows) {
    if (row.planLineId !== planLineId) continue;
    actuals[row.period] = (actuals[row.period] ?? 0) + row.amount;
  }
  return actuals;
}

/* ------------------------------------------------------------------ */
/* FR-1.2.06 lessons                                                   */
/* ------------------------------------------------------------------ */

export const MAX_LESSON_SUGGESTIONS = 5;

/** Reviews matching both the focus area and the channel, newest first. */
export function suggestLessons(
  reviews: PostLaunchReview[],
  focusAreaId: string,
  channelKind: string,
): PostLaunchReview[] {
  if (!focusAreaId || !channelKind) return [];
  return reviews
    .filter((r) => r.focusAreaId === focusAreaId && r.channelKind === channelKind)
    .sort(
      (a, b) =>
        b.completedOn.localeCompare(a.completedOn, DEFAULT_LOCALE) ||
        a.id.localeCompare(b.id, DEFAULT_LOCALE),
    )
    .slice(0, MAX_LESSON_SUGGESTIONS);
}

/** The one action behind a suggestion: returns the review and the attached form. */
export function openAndAttachLesson(
  form: IntakeForm,
  reviewId: string,
  reviews: PostLaunchReview[],
): { form: IntakeForm; review: PostLaunchReview } | null {
  const review = reviews.find((r) => r.id === reviewId);
  if (!review) return null;
  const lessonIds = form.lessonIds.includes(reviewId)
    ? form.lessonIds
    : [...form.lessonIds, reviewId];
  return { form: { ...form, lessonIds }, review };
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

export interface PlanningScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
  /** PLAN-008. A store-scoped reader's stores; absent or null for everyone else. */
  storeIds?: readonly string[] | null;
}

/** A focus area's strategy is the only unit a request is tied to. */
export function unitOfFocusArea(
  focusAreaId: string,
  focusAreas: FocusArea[],
  strategies: SeedDB['strategies'],
): string | undefined {
  const strategyId = focusAreas.find((f) => f.id === focusAreaId)?.strategyId;
  return strategies.find((s) => s.id === strategyId)?.businessUnitId;
}

/**
 * Requests carry a brand and, through the focus area, a unit; a region when one was given
 * (PLAN-007) and a store when it is for one (PLAN-008). A store-scoped reader sees only
 * the requests for its stores.
 */
export function requestInScope(
  request: Pick<IntakeRequest, 'brandId' | 'storeId'> & { regionIds?: readonly string[] },
  businessUnitId: string | undefined,
  scope: PlanningScope,
): boolean {
  if (scope.brandId && request.brandId !== scope.brandId) return false;
  if (!storeHeld(request, scope.storeIds ?? null)) return false;
  if (scope.regionId && request.regionIds && request.regionIds.length > 0 && !request.regionIds.includes(scope.regionId)) return false;
  return !(scope.businessUnitId && businessUnitId && businessUnitId !== scope.businessUnitId);
}

export function lineInScope(line: PlanLine, scope: PlanningScope): boolean {
  if (scope.brandId && line.brandId !== scope.brandId) return false;
  if (!storeHeld(line, scope.storeIds ?? null)) return false;
  if (scope.businessUnitId && line.businessUnitId && line.businessUnitId !== scope.businessUnitId) {
    return false;
  }
  return !(scope.regionId && line.regionIds.length > 0 && !line.regionIds.includes(scope.regionId));
}

export function personInScope(person: CapacityPerson, scope: PlanningScope): boolean {
  if (scope.brandId && !person.brandIds.includes(scope.brandId)) return false;
  if (scope.businessUnitId && person.businessUnitId !== scope.businessUnitId) return false;
  return !(scope.regionId && person.regionId !== scope.regionId);
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const TEAM_BY_ROLE: Partial<Record<string, string>> = {
  'Campaign Manager': 'Campaigns and brand',
  'Brand Manager': 'Campaigns and brand',
  'Content Manager': 'Content',
  'Corporate Comms Manager': 'Communications',
  'PR Manager': 'Communications',
  'Internal Comms Manager': 'Communications',
  'Legal/Compliance Reviewer': 'Review',
};

const TASKS_PER_PERSON = 4;
const CAPACITY_CHOICES = [32, 36, 40];
/** The nightly SAP sync, last run in the small hours of yesterday. */
const LAST_SYNC_ISO = demoAt(-1, '02:00');
/** The last quarter is locked, on its first day; this one is still open to lock. */
const SEEDED_LOCK_DAY = demoQuarterStart(-1);
const SEEDED_LOCK_QUARTER = quarterLabelOf(SEEDED_LOCK_DAY);
/** The scoring weights were set with the annual plan. */
const WEIGHTS_SET_AT = `${demoYearDate(1, 5)}T09:00:00Z`;
/** Reviews seeded for every focus area, the kinds intake requests start with. */
const REVIEW_KINDS = ['email', 'social', 'web', 'event'];
/** Extra reviews on one pairing, so the five-suggestion cap has work to do. */
const EXTRA_REVIEWS = 6;

const pad = (value: number, width = 3): string => String(value).padStart(width, '0');
const roundTo = (value: number, unit: number): number => Math.round(value / unit) * unit;

function holderOf(db: SeedDB, role: AppRole): Stakeholder {
  return db.stakeholders.find((s) => s.role === role) ?? db.stakeholders[0];
}

function buildPeople(db: SeedDB): CapacityPerson[] {
  return db.stakeholders.flatMap((s) => {
    const team = TEAM_BY_ROLE[s.role];
    if (!team || s.agencyId) return [];
    const choice = Math.floor(stableFraction(`${s.id}-capacity`) * CAPACITY_CHOICES.length);
    return [
      {
        id: s.id,
        name: s.name,
        role: s.role,
        team,
        businessUnitId: s.businessUnitId,
        regionId: s.regionId,
        brandIds: s.brandIds,
        weeklyCapacityHours: CAPACITY_CHOICES[choice],
      },
    ];
  });
}

function buildTasks(
  db: SeedDB,
  requests: IntakeRequest[],
  people: CapacityPerson[],
  window: string[],
): CapacityTask[] {
  const first = window[0];
  const last = window[window.length - 1];
  const tasks: CapacityTask[] = [];
  const nextId = (): string => `CAP-${pad(tasks.length + 1)}`;

  for (const person of people) {
    const owned = db.campaignActivities
      .filter(
        (a) =>
          a.ownerStakeholderId === person.id &&
          a.endDate >= first &&
          mondayOf(a.startDate) <= last,
      )
      .sort((a, b) => b.spendAllocated - a.spendAllocated || a.id.localeCompare(b.id, DEFAULT_LOCALE))
      .slice(0, TASKS_PER_PERSON);

    for (const activity of owned) {
      const campaign = db.campaigns.find((c) => c.id === activity.campaignId);
      const startWeek = mondayOf(activity.startDate) < first ? first : mondayOf(activity.startDate);
      const endWeek = mondayOf(activity.endDate) > last ? last : mondayOf(activity.endDate);
      tasks.push({
        id: nextId(),
        personId: person.id,
        name: activity.name,
        brandId: campaign?.brandId ?? person.brandIds[0],
        campaignId: activity.campaignId,
        startWeek,
        weeks: weeksBetween(startWeek, endWeek) + 1,
        hoursPerWeek: 4 + Math.floor(stableFraction(`${activity.id}-hours`) * 7),
      });
    }

    if (owned.length === 0) {
      tasks.push({
        id: nextId(),
        personId: person.id,
        name: `${person.team} queue`,
        brandId: person.brandIds[0],
        startWeek: first,
        weeks: window.length,
        hoursPerWeek: 10 + Math.floor(stableFraction(`${person.id}-queue`) * 8),
      });
    }
  }

  /* An approved request lands on the two fullest people, so every pack opens
     with an over-allocation to read and more than one name in the warning. */
  const approved = requests.filter((r) => r.status === 'Approved');
  const peaks = people
    .map((person) => {
      const loads = window.map((week) => ({ week, hours: weekLoad(tasks, person.id, week) }));
      const peak = loads.reduce((best, load) => (load.hours > best.hours ? load : best), loads[0]);
      return { person, ...peak, room: person.weeklyCapacityHours - peak.hours };
    })
    .sort((a, b) => a.room - b.room || a.person.id.localeCompare(b.person.id, DEFAULT_LOCALE));

  peaks.slice(0, 2).forEach(({ person, week, room }, index) => {
    const request = approved[index % approved.length];
    if (!request) return;
    tasks.push({
      id: nextId(),
      personId: person.id,
      name: request.name,
      brandId: request.brandId,
      requestId: request.id,
      startWeek: week,
      weeks: 2,
      hoursPerWeek: Math.max(room, 0) + 4 + Math.floor(stableFraction(`${request.id}-surge`) * 5),
    });
  });
  return tasks;
}

function buildBrandPriority(db: SeedDB): BrandPriority[] {
  const spendOf = (brandId: string): number =>
    sum(db.campaigns.filter((c) => c.brandId === brandId).map((c) => c.budgetAllocation));
  return [...db.brands]
    .sort((a, b) => spendOf(b.id) - spendOf(a.id) || a.id.localeCompare(b.id, DEFAULT_LOCALE))
    .map((brand, index) => ({ id: brand.id, rank: index + 1 }));
}

function monthsOfCampaign(campaign: Campaign, periods: string[]): string[] {
  return periods.filter(
    (p) => campaign.startDate.slice(0, 7) <= p && p <= campaign.endDate.slice(0, 7),
  );
}

function buildMoney(
  db: SeedDB,
  edb: EnterpriseDB,
): Pick<PlanningSeed, 'planLines' | 'commitments' | 'sapExtract'> {
  const periods = closedPeriods();
  const planLines: PlanLine[] = [];
  const commitments: Commitment[] = [];
  const sapExtract: SapExtractRow[] = [];

  const addCommitment = (
    planLineId: string,
    kind: Commitment['kind'],
    supplier: string,
    amount: number,
  ): void => {
    if (amount <= 0) return;
    const serial = commitments.length + 1;
    commitments.push({
      id: `COM-${pad(serial)}`,
      planLineId,
      kind,
      reference: `${kind === 'Purchase order' ? 'PO-45' : 'MB-77'}${pad(serial, 5)}`,
      supplier,
      amount,
    });
  };

  const allocations = db.budgets.flatMap((budget) =>
    budget.allocations.map((allocation) => ({ budget, allocation })),
  );

  allocations.forEach(({ budget, allocation }, index) => {
    const campaign = db.campaigns.find((c) => c.id === allocation.campaignId);
    if (!campaign) return;
    const id = `PLN-${pad(index + 1)}`;
    const planned = allocation.amount;
    const fraction = (key: string): number => stableFraction(`${id}-${key}`);
    const closed = ['Completed', 'Archived', 'Cancelled'].includes(campaign.status);
    const supplier = db.agencies[index % db.agencies.length]?.name ?? db.org.name;

    /* Purchase orders equal the activity spend the budget page calls committed,
       so the two pages agree. Media bookings are the part only this page has,
       and every fourth line is booked close to its limit. */
    const purchaseOrders = Math.min(campaignSpend(db, campaign.id), planned);
    const hot = index % 4 === 1 && campaign.status !== 'Cancelled';
    const bookingTarget = hot
      ? roundTo(planned * (0.91 + 0.07 * fraction('hot')), 1000) - purchaseOrders
      : roundTo(planned * 0.04 * fraction('media'), 1000);
    const mediaBookings =
      campaign.status === 'Cancelled'
        ? 0
        : Math.min(Math.max(bookingTarget, 0), planned - purchaseOrders);
    addCommitment(id, 'Purchase order', supplier, purchaseOrders);
    addCommitment(id, 'Media booking', supplier, mediaBookings);

    const invoiced = closed ? 1 : 0.5 + 0.4 * fraction('invoiced');
    const started = Math.min(campaignCommittedSpend(db, campaign.id), planned);
    const yearToDate = roundTo(started * invoiced, 100);
    const months = monthsOfCampaign(campaign, periods);
    const parts =
      months.length > 0 && yearToDate > 0
        ? splitExact(
            yearToDate,
            months.map((m) => 1 + stableFraction(`${id}-${m}`)),
            100,
          )
        : [];
    const actuals: Record<string, number> = {};
    months.forEach((period, monthIndex) => {
      const amount = parts[monthIndex];
      if (!amount) return;
      actuals[period] = amount;
      sapExtract.push({
        id: `SAP-${pad(sapExtract.length + 1, 5)}`,
        planLineId: id,
        period,
        document: `51${pad(100_000 + sapExtract.length, 8)}`,
        amount,
      });
    });

    const committed = purchaseOrders + mediaBookings;
    planLines.push({
      id,
      name: campaign.name,
      source: 'campaign',
      campaignId: campaign.id,
      brandId: campaign.brandId,
      businessUnitId: budget.businessUnitId,
      regionIds: campaign.regionIds,
      ...(campaign.storeId ? { storeId: campaign.storeId } : {}),
      fiscalYear: budget.fiscalYear,
      planned,
      forecast: closed
        ? committed
        : Math.max(committed, roundTo(planned * (0.94 + 0.12 * fraction('forecast')), 1000)),
      actuals,
      locked: true,
      budgetApproved: true,
    });
  });

  for (const request of edb.intakeRequests.filter((r) => r.status === 'Approved')) {
    const unit = unitOfFocusArea(request.focusAreaId, edb.focusAreas, db.strategies);
    const line = lineFromRequest(request, unit);
    const fraction = (key: string): number => stableFraction(`${line.id}-${key}`);
    line.forecast = roundTo(line.planned * (0.96 + 0.1 * fraction('forecast')), 1000);
    /* No purchase order: a request line's budget is not approved yet, and nothing is
       committed against money that has not been granted. */
    planLines.push(line);
  }

  /* Loaded actuals drift from the extract in two seeded ways: a rounding gap
     inside the tolerance on some lines, and on the largest line a late posting
     missing from the latest month, which the reconciliation has to catch. */
  for (const line of planLines) {
    const months = Object.keys(line.actuals).sort();
    const latest = months[months.length - 1];
    if (latest && stableFraction(`${line.id}-drift`) < 0.35) {
      line.actuals[latest] -= roundTo(line.actuals[latest] * 0.002, 1);
    }
  }
  const largest = [...planLines].sort(
    (a, b) => actualForPeriod(b, YEAR_TO_DATE) - actualForPeriod(a, YEAR_TO_DATE),
  )[0];
  const latestMonth = Object.keys(largest?.actuals ?? {}).sort().pop();
  if (largest && latestMonth) {
    largest.actuals[latestMonth] = roundTo(largest.actuals[latestMonth] * 0.7, 100);
  }

  return { planLines, commitments, sapExtract };
}

const REVIEW_WORKED = [
  'Tying the message to one proof point held attention past the first touch.',
  'Local teams adapted the core assets without a second creative round.',
  'A single owner for the channel plan kept the launch on its dates.',
  'Early audience testing removed the weakest line before spend went out.',
];
const REVIEW_SLIPPED = [
  'Legal review started late and took the last week of the schedule.',
  'Asset delivery ran behind the media booking, so the first burst was thin.',
  'The audience list was refreshed after the send plan was fixed.',
  'Regional sign-off ran in sequence where it could have run in parallel.',
];
const REVIEW_CHANGE = [
  'Book the review slot when the brief is approved, not when copy is ready.',
  'Hold media until assets clear approval, or book with a later start.',
  'Freeze the audience before the plan is locked.',
  'Name one regional approver for each market in the brief.',
];

function buildReviews(db: SeedDB, edb: EnterpriseDB): PostLaunchReview[] {
  const reviews: PostLaunchReview[] = [];
  const channelName = (kind: string): string =>
    edb.channelProfiles.find((c) => c.kind === kind)?.name ?? kind;

  const add = (focus: FocusArea, kind: string): void => {
    const unit = unitOfFocusArea(focus.id, edb.focusAreas, db.strategies);
    const strategyId = focus.strategyId;
    const related = db.campaigns.filter(
      (c) => c.strategyId === strategyId || c.businessUnitId === unit,
    );
    const pool = related.length > 0 ? related : db.campaigns;
    const finished = pool.filter((c) => c.status === 'Completed' || c.status === 'Archived');
    const candidates = finished.length > 0 ? finished : pool;
    const id = `PLR-${pad(reviews.length + 1)}`;
    const pick = (key: string, size: number): number =>
      Math.floor(stableFraction(`${id}-${key}`) * size);
    const campaign = candidates[pick('campaign', candidates.length)];
    /* One to seven months before today's month. */
    const monthsBack = 7 - pick('month', 7);
    reviews.push({
      id,
      title: `${campaign.name}: ${channelName(kind)} review`,
      focusAreaId: focus.id,
      channelKind: kind,
      brandId: campaign.brandId,
      campaignId: campaign.id,
      ownerStakeholderId: campaign.ownerStakeholderId,
      completedOn: demoMonthDay(-monthsBack, 3 + pick('day', 24)),
      whatWorked: REVIEW_WORKED[pick('worked', REVIEW_WORKED.length)],
      whatSlipped: REVIEW_SLIPPED[pick('slipped', REVIEW_SLIPPED.length)],
      whatToChange: REVIEW_CHANGE[pick('change', REVIEW_CHANGE.length)],
    });
  };

  /* A review closes in an earlier month, so only a strategy that stood then has one: not a
     company focus area with no strategy (STRAT-004), nor a strategy set up this month
     (STR-006, CAMP-007). */
  const lastReviewMonth = demoMonthDay(-1, 1);
  const reviewed = edb.focusAreas.filter((focus) => {
    const strategy = db.strategies.find((s) => s.id === focus.strategyId);
    return strategy !== undefined && strategy.createdAt.slice(0, 10) < lastReviewMonth;
  });
  for (const focus of reviewed) {
    for (const kind of REVIEW_KINDS) add(focus, kind);
  }
  const busiest = edb.focusAreas[0];
  if (busiest) {
    for (let index = 0; index < EXTRA_REVIEWS; index += 1) add(busiest, REVIEW_KINDS[0]);
  }
  return reviews;
}

function buildChangeRequests(db: SeedDB, lines: PlanLine[]): ChangeRequest[] {
  const lead = holderOf(db, PLANNING_LEAD_ROLE);
  const approver = holderOf(db, PLAN_APPROVER_ROLE);
  const locked = lines.filter((l) => l.locked);
  const seeded = (
    id: string,
    line: PlanLine | undefined,
    factor: number,
    reason: string,
    status: ChangeStatus,
  ): ChangeRequest[] =>
    line
      ? [
          {
            id,
            targetKind: 'line',
            targetId: line.id,
            targetName: line.name,
            patch: { planned: roundTo(line.planned * factor, 1000) },
            before: { planned: line.planned },
            reason,
            requesterStakeholderId: lead.id,
            approverStakeholderId: approver.id,
            status,
            raisedAt: demoAt(-7, '10:00'),
            ...(status === 'Approved' ? { decidedAt: demoAt(-3, '15:00') } : {}),
          },
        ]
      : [];
  return [
    ...seeded(
      'CHG-001',
      locked[0],
      1.05,
      'Added media weight in the final month after strong early response.',
      'Requested',
    ),
    ...seeded(
      'CHG-002',
      locked[2],
      0.95,
      'Part of the activity moved into next year, so the line can give money back.',
      'Approved',
    ),
  ];
}

function build(pack: DemoPackId): PlanningSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const window = planningWeeks();
  const people = buildPeople(db);
  const money = buildMoney(db, edb);
  const lead = holderOf(db, PLANNING_LEAD_ROLE);
  const approver = holderOf(db, PLAN_APPROVER_ROLE);
  /* Requests target customers. Employee and press personas stay pickable in the
     form, but seeding them would aim a retail promotion at the newsroom. */
  const customerAudiences = new Set(
    db.audiences.filter((a) => a.audienceKind === 'customer').map((a) => a.id),
  );
  const customers = db.customerPersonas.filter((p) => customerAudiences.has(p.audienceId));
  const personaIds = (customers.length > 0 ? customers : db.customerPersonas).map((p) => p.id);

  const pool = customers.length > 0 ? customers : db.customerPersonas;
  const requestPersonas: Record<string, string[]> = {};
  for (const request of edb.intakeRequests) {
    /* PLAN-003: a request targets its own brand's personas, where the company names them. */
    const own = personasForBrands(pool, [request.brandId]).map((p) => p.id);
    const ids = own.length > 0 ? own : personaIds;
    const start = Math.floor(stableFraction(`${request.id}-persona`) * ids.length);
    requestPersonas[request.id] = [...new Set([ids[start], ids[(start + 1) % ids.length]])];
  }

  return {
    weights: [
      {
        id: 'WGT-001',
        weights: DEFAULT_SCORE_WEIGHTS,
        setBy: approver.id,
        setAt: WEIGHTS_SET_AT,
      },
    ],
    weightLog: [
      {
        id: 'WLG-001',
        at: WEIGHTS_SET_AT,
        actorStakeholderId: approver.id,
        before: { goalFit: 20, reach: 20, cost: 20, risk: 20, dependency: 20 },
        after: DEFAULT_SCORE_WEIGHTS,
        rescored: [],
      },
    ],
    people,
    tasks: buildTasks(db, edb.intakeRequests, people, window),
    brandPriority: buildBrandPriority(db),
    ...money,
    planLocks: [
      {
        id: `LCK-${SEEDED_LOCK_QUARTER.replace(' ', '-')}`,
        quarter: SEEDED_LOCK_QUARTER,
        lockedAt: `${SEEDED_LOCK_DAY}T09:00:00Z`,
        lockedBy: lead.id,
        itemIds: money.planLines.filter((l) => l.locked).map((l) => l.id),
      },
    ],
    /* PLAN-011: a change to a line that books media is reviewed by the Paid Media Manager first. */
    changeRequests: buildChangeRequests(db, money.planLines).map((c) => {
      const line = money.planLines.find((l) => l.id === c.targetId);
      const reviewer = mediaReviewerFor(c, line?.brandId, money.commitments, routablePeople(pack), c.requesterStakeholderId);
      return reviewer && c.status === 'Requested' ? { ...c, reviewerStakeholderId: reviewer.id } : c;
    }),
    sapSyncs: [
      {
        id: 'SYN-001',
        at: LAST_SYNC_ISO,
        kind: 'Scheduled',
        linesUpdated: new Set(money.sapExtract.map((r) => r.planLineId)).size,
      },
    ],
    settings: [{ id: 'PLS-001', tolerancePct: DEFAULT_TOLERANCE_PCT }],
    reviews: buildReviews(db, edb),
    requestPersonas,
  };
}

const cache = new Map<DemoPackId, PlanningSeed>();

/** M1.2's seed for a pack, defaulting to the active one. */
export function getPlanningSeed(pack: DemoPackId = activeDemoPackId()): PlanningSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}
