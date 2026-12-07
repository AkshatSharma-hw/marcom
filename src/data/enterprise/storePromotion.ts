/**
 * WF-007. The store and retail promotion chain, as pure rules: a store promotion request
 * reaches the Store Marketing Manager, is checked against the store budget (APPR-004,
 * storeBudget.ts), moves on to the Trade Events Manager when it pays for an event
 * (PLAN-006), reaches the CMO once cleared, and comes back to its requester with the
 * decision. A request sent back can be resubmitted to the same lead (PLAN-005).
 *
 * Every step says who it reached in a notice. Notice ids start with STORE_NOTICE_PREFIX
 * and are fresh per step, so a second round of the same request is told again.
 */

import type { Event, Notification, NotifKind, Stakeholder } from '@/data/types';
import { HELD_CURRENCY, fmtMoneyIn } from '@/lib/money';
import { PLAN_APPROVER_ROLE, decideRequest, type PlanLine, type PlanRequest, type ScoreWeights } from './planning';
import { isOwnDecision, narrowestHolder, OWN_DECISION_REFUSAL, type LeadReview } from './orgApproval';
import { STORE_BUDGET_ROLE, decideIntakeLeadReview, storeChargedRequests, type StoreBudget } from './storeBudget';
import { storeNameOf } from './stores';

export const STORE_NOTICE_PREFIX = 'NTF-STR-';
/** Waiting on the recipient's decision: opens Approvals. */
export const STORE_ASK_PREFIX = `${STORE_NOTICE_PREFIX}ASK-`;
/** Tells the requester or a lead where it stands: opens Planning > Intake. */
export const STORE_TOLD_PREFIX = `${STORE_NOTICE_PREFIX}TOLD-`;

/**
 * PLAN-006, **Assumption** from the fix list: the Trade Events Manager owns event budgets.
 * The org role behind that title is the Corporate Event Manager.
 */
export const EVENT_BUDGET_ROLE = 'Corporate Event Manager';

/** The role that decides a request once its leads have cleared it. */
export const PLAN_DECIDER_TITLE: string = PLAN_APPROVER_ROLE;

type Person = Pick<Stakeholder, 'id' | 'name' | 'role'> & { brandIds: readonly string[] };
type Named = Pick<Stakeholder, 'id' | 'name' | 'role'>;

/** "Store Marketing Manager" from "Store Marketing Manager, Bazaar Square account". */
export const titleOf = (person: Pick<Stakeholder, 'name' | 'role'> | undefined, fallback = ''): string =>
  person ? person.name.split(', ')[0] || person.role : fallback;

/* PLAN-008: the store dimension lives in stores.ts; these stay exported here for their callers. */
export { storeNameOf, storeOfPerson } from './stores';

/** "Nov 14-15", or "Nov 9–Dec 6" across two months. */
export function shortWindow(start: string, end: string): string {
  const fmt = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (start.slice(0, 10) === end.slice(0, 10)) return fmt(start);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${fmt(start)}-${Number(end.slice(8, 10))}`;
  return `${fmt(start)}–${fmt(end)}`;
}

const money = (held: number): string => fmtMoneyIn(held, HELD_CURRENCY);

/** The store a request is charged to: the account of the Store Marketing Manager who reviews or cleared it. */
export function storeOfRequest(
  request: Pick<PlanRequest, 'leadReview'>,
  budgets: readonly Pick<StoreBudget, 'leadStakeholderId' | 'account'>[],
): string | null {
  const review = request.leadReview;
  if (!review) return null;
  const ids = [review.clearedBy?.stakeholderId, review.escalatedFrom?.stakeholderId, review.leadStakeholderId];
  const budget = budgets.find((b) => ids.includes(b.leadStakeholderId));
  return budget ? storeNameOf(budget.account) : null;
}

/** "Silk Hair sampling days (Nov 14-15)": the request, with its event's dates when it pays for one. */
function requestLabel(request: Pick<PlanRequest, 'name' | 'eventId'>, events: readonly Pick<Event, 'id' | 'startDate' | 'endDate'>[]): string {
  const event = request.eventId ? events.find((e) => e.id === request.eventId) : undefined;
  return event ? `${request.name} (${shortWindow(event.startDate, event.endDate)})` : request.name;
}

/** One notice. The id is the base; callers make it fresh against what is stored. */
export function storeNotice(base: string, recipientId: string, subjectId: string, message: string, at: string, kind: NotifKind = 'approval-due'): Notification {
  return {
    id: `${base}-${recipientId}`,
    recipientStakeholderId: recipientId,
    notifKind: kind,
    subjectEntity: 'Budget',
    subjectId,
    message,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/** The same notice with a free id: a second round of one request is a second notice. */
export function freshNotice(notice: Notification, existing: readonly { id: string }[]): Notification {
  const taken = new Set(existing.map((n) => n.id));
  let id = notice.id;
  for (let n = 2; taken.has(id); n += 1) id = `${notice.id}-${n}`;
  return id === notice.id ? notice : { ...notice, id };
}

export interface ChainContext {
  people: readonly Named[];
  budgets: readonly Pick<StoreBudget, 'leadStakeholderId' | 'account'>[];
  events: readonly Pick<Event, 'id' | 'startDate' | 'endDate'>[];
  at: string;
}

const nameOf = (people: readonly Named[], id: string | undefined): string => people.find((p) => p.id === id)?.name ?? id ?? '';

/**
 * Step 1. A submitted request reaches its lead: "<requester> requests €12,000 for Silk
 * Hair sampling days (Nov 14-15) at Bazaar Square." No notice when the
 * request is not waiting on a lead.
 */
export function submittedNotice(request: Pick<PlanRequest, 'id' | 'name' | 'requestedBudget' | 'eventId' | 'leadReview'>, ctx: ChainContext): Notification | null {
  const review = request.leadReview;
  if (!review || review.state !== 'Waiting') return null;
  const store = storeOfRequest(request, ctx.budgets);
  const message = `${nameOf(ctx.people, review.submittedBy)} requests ${money(request.requestedBudget)} for ${requestLabel(request, ctx.events)}${store ? ` at ${store}` : ''}.`;
  return storeNotice(`${STORE_ASK_PREFIX}${request.id}`, review.leadStakeholderId, request.id, message, ctx.at);
}

/** PLAN-005. The submitter sends a sent-back request to the same lead again. */
export function resubmitLeadReview(review: LeadReview, actorId: string, at: string): { ok: true; leadReview: LeadReview } | { ok: false; error: string } {
  if (review.state !== 'Changes requested') return { ok: false, error: 'Only a request sent back for changes can be resubmitted.' };
  if (review.submittedBy !== actorId) return { ok: false, error: 'Only the person who submitted it can resubmit it.' };
  const { decidedBy: _by, decidedAt: _at, note: _note, ...rest } = review;
  return { ok: true, leadReview: { ...rest, state: 'Waiting', submittedAt: at, resubmittedAt: at } };
}

/** Whether a request is resubmittable by this person: sent back, and theirs. */
export const canResubmit = (request: Pick<PlanRequest, 'leadReview' | 'status'>, actorId: string): boolean =>
  request.status === 'Submitted' && request.leadReview?.state === 'Changes requested' && request.leadReview.submittedBy === actorId;

/**
 * PLAN-006. A request that pays for an event goes on to the Trade Events Manager once the
 * Store Marketing Manager has cleared it against the store budget, then to the CMO.
 * Null when it goes straight to the CMO.
 */
export function eventReviewAfter<T extends Person>(
  request: Pick<PlanRequest, 'eventId' | 'brandId'>,
  cleared: LeadReview,
  people: readonly T[],
): LeadReview | null {
  if (!request.eventId || cleared.state !== 'Approved' || cleared.leadRole !== STORE_BUDGET_ROLE || cleared.clearedBy) return null;
  const owner = narrowestHolder(
    people.filter((p) => p.role === EVENT_BUDGET_ROLE && p.id !== cleared.submittedBy && (p.brandIds.length === 0 || p.brandIds.includes(request.brandId))),
  );
  if (!owner) return null;
  return {
    submittedBy: cleared.submittedBy,
    submittedAt: cleared.submittedAt,
    leadRole: owner.role,
    leadStakeholderId: owner.id,
    state: 'Waiting',
    clearedBy: { stakeholderId: cleared.decidedBy ?? cleared.leadStakeholderId, role: cleared.leadRole, at: cleared.decidedAt ?? cleared.submittedAt },
  };
}

/**
 * Step 2. What a lead's decision tells, and whom. Cleared: the next decider (Trade Events
 * Manager or CMO) and the requester. Sent back: the requester, with the reason. Escalated:
 * the Regional Retail Manager.
 */
export function leadDecisionNotices(
  request: Pick<PlanRequest, 'id' | 'name' | 'requestedBudget' | 'eventId'>,
  after: LeadReview,
  outcome: 'Approved' | 'Changes requested' | 'Escalated',
  ctx: ChainContext,
): Notification[] {
  const store = storeOfRequest({ leadReview: after }, ctx.budgets);
  const head = `${request.name} (${money(request.requestedBudget)}${store ? `, ${store}` : ''})`;
  const person = (id: string | undefined) => ctx.people.find((p) => p.id === id);
  const requesterId = after.submittedBy;
  if (outcome === 'Changes requested') {
    const lead = titleOf(person(after.decidedBy ?? after.leadStakeholderId), after.leadRole);
    return [storeNotice(`${STORE_TOLD_PREFIX}${request.id}`, requesterId, request.id, `Your request ${request.name} needs changes from ${lead}: ${after.note ?? ''}`.trim(), ctx.at, 'assignment')];
  }
  if (outcome === 'Escalated') {
    const from = after.escalatedFrom;
    const by = titleOf(person(from?.stakeholderId), from?.role ?? '');
    return [storeNotice(`${STORE_ASK_PREFIX}${request.id}`, after.leadStakeholderId, request.id, `${head} was escalated by ${by}: ${from?.reason ?? ''} It is waiting on your decision.`, ctx.at)];
  }
  /* Cleared. When it moved on to a second lead, `after` is that lead's waiting review. */
  if (after.state === 'Waiting' && after.clearedBy) {
    const by = titleOf(person(after.clearedBy.stakeholderId), after.clearedBy.role);
    const next = titleOf(person(after.leadStakeholderId), after.leadRole);
    return [
      storeNotice(`${STORE_ASK_PREFIX}${request.id}`, after.leadStakeholderId, request.id, `${head} was cleared by ${by} and is waiting on your review.`, ctx.at),
      storeNotice(`${STORE_TOLD_PREFIX}${request.id}`, requesterId, request.id, `Your request ${request.name} was cleared by ${by} and is waiting on ${next}.`, ctx.at, 'assignment'),
    ];
  }
  const by = titleOf(person(after.decidedBy ?? after.leadStakeholderId), after.leadRole);
  const deciders = ctx.people.filter((p) => p.role === PLAN_DECIDER_TITLE && p.id !== requesterId);
  return [
    ...deciders.map((d) => storeNotice(`${STORE_ASK_PREFIX}${request.id}`, d.id, request.id, `${head} was cleared by ${by} and is waiting on your decision.`, ctx.at)),
    storeNotice(`${STORE_TOLD_PREFIX}${request.id}`, requesterId, request.id, `Your request ${request.name} was cleared by ${by} and is waiting on ${PLAN_DECIDER_TITLE}.`, ctx.at, 'assignment'),
  ];
}

/** APPR-002, APPR-004. Requests every lead has cleared, waiting on the plan approver. */
export const waitingOnPlanDecision = <T extends Pick<PlanRequest, 'status' | 'leadReview'>>(requests: readonly T[]): T[] =>
  requests.filter((r) => r.status === 'Submitted' && r.leadReview?.state === 'Approved');

export const DECLINE_REASON_REQUIRED = 'Give the reason for declining.';

export type PlanDecision =
  | { ok: false; error: string }
  | { ok: true; patch: Partial<PlanRequest>; planLine?: PlanLine; notices: Notification[] };

/**
 * Step 3's entry. The CMO decides a cleared request on the planning rule (decideRequest):
 * approved, it enters the annual plan; declined, it needs a reason (PLAN-005). The
 * requester and the leads who cleared it are told; the store budget frees a declined one.
 */
export function decideClearedRequest(
  request: PlanRequest,
  decision: 'Approved' | 'Declined',
  reason: string,
  actor: Named,
  ctx: ChainContext & { weights: ScoreWeights; businessUnitId?: string },
): PlanDecision {
  if (decision === 'Declined' && !reason.trim()) return { ok: false, error: DECLINE_REASON_REQUIRED };
  if (isOwnDecision(actor.id, request.requesterStakeholderId, request.leadReview?.submittedBy)) return { ok: false, error: OWN_DECISION_REFUSAL };
  const result = decideRequest(request, decision, ctx.weights, actor.id, ctx.businessUnitId, reason);
  if (result.ok === false) return result;
  const review = request.leadReview;
  const told = [review?.submittedBy ?? request.requesterStakeholderId, review?.clearedBy?.stakeholderId, review?.decidedBy]
    .filter((id): id is string => Boolean(id) && id !== actor.id);
  const message = decision === 'Approved'
    ? `${request.name} (${money(request.requestedBudget)}) was approved by ${actor.name} and entered the annual plan.`
    : `${request.name} (${money(request.requestedBudget)}) was declined. Declined by ${actor.name}: ${reason.trim()}`;
  return {
    ok: true,
    patch: { ...result.patch, ...(decision === 'Declined' ? { decisionNote: reason.trim() } : reason.trim() ? { decisionNote: reason.trim() } : {}) },
    planLine: result.planLine,
    notices: [...new Set(told)].map((id) => storeNotice(`${STORE_TOLD_PREFIX}${request.id}`, id, request.id, message, ctx.at, 'assignment')),
  };
}

/** PLAN-006. The Event Executive's requests pay for events, so each names one. */
export const EVENT_REQUESTER_ROLE = 'Event Executive';

export const EVENT_REQUIRED = 'Choose the event this budget pays for.';

/** Why the Event field stops a submission, or undefined. Optional for everyone else. */
export function eventFieldError(role: string, form: { eventId?: string }): string | undefined {
  return role === EVENT_REQUESTER_ROLE && !form.eventId ? EVENT_REQUIRED : undefined;
}

/** The events a request can pay for: not yet over, and on the request's brand when it names a campaign. */
export function eventOptions<E extends Pick<Event, 'id' | 'endDate' | 'campaignId'>>(
  events: readonly E[],
  brandId: string,
  campaigns: readonly { id: string; brandId: string }[],
  today: string,
  keepId?: string,
): E[] {
  return events.filter((e) => {
    if (e.id === keepId) return true;
    if (e.endDate < today) return false;
    if (!brandId || !e.campaignId) return true;
    return campaigns.find((c) => c.id === e.campaignId)?.brandId === brandId;
  });
}

/** Roles that read every store's budget line. A Store Marketing Manager reads its own. */
const STORE_LINE_READERS: readonly string[] = ['CMO', 'VP of Retail', 'Regional Retail Manager', 'Finance Analyst', 'Executive'];

export interface StoreBudgetLine {
  budget: StoreBudget;
  store: string;
  /** Cleared by the store and not declined: what the line carries. */
  charged: PlanRequest[];
  /** Waiting on the store's manager. */
  waiting: PlanRequest[];
  cleared: number;
  remaining: number;
}

/**
 * WF-007 (PLAN-008, budget consumption). Each store budget with what its manager has
 * cleared against it and what is left, for the people who answer for it.
 */
export function storeBudgetLines(
  reader: Pick<Stakeholder, 'id' | 'role'> | undefined,
  budgets: readonly StoreBudget[],
  requests: readonly PlanRequest[],
): StoreBudgetLine[] {
  if (!reader) return [];
  const mine = budgets.filter((b) => b.leadStakeholderId === reader.id || STORE_LINE_READERS.includes(reader.role));
  return mine.map((budget) => {
    const charged = storeChargedRequests(budget.leadStakeholderId, requests);
    const cleared = charged.reduce((sum, r) => sum + r.requestedBudget, 0);
    const waiting = requests.filter((r) => r.status === 'Submitted' && r.leadReview?.state === 'Waiting' && r.leadReview.leadStakeholderId === budget.leadStakeholderId);
    return { budget, store: storeNameOf(budget.account), charged, waiting, cleared, remaining: budget.amount - cleared };
  });
}

/** WF-007 (EVT). The intake requests that pay for one event, newest first by id. */
export const requestsForEvent = <T extends Pick<PlanRequest, 'eventId' | 'status' | 'id'>>(eventId: string, requests: readonly T[]): T[] =>
  requests.filter((r) => r.eventId === eventId && r.status !== 'Draft');

/**
 * PLAN-004. A lead's decision on an intake request, the same wherever it is taken (Approvals
 * or the Intake row): the lead rule and the store budget, then an event request moves on to
 * the Trade Events Manager (PLAN-006), and each step says whom it reached.
 */
export function intakeLeadDecision<T extends Person>(
  request: PlanRequest,
  state: 'Approved' | 'Changes requested',
  actorId: string,
  note: string,
  ctx: { budgets: readonly StoreBudget[]; requests: readonly PlanRequest[]; people: readonly T[]; chain: ChainContext },
): { ok: true; leadReview: LeadReview; notices: Notification[] } | { ok: false; error: string } {
  const outcome = decideIntakeLeadReview(request, state, actorId, note, ctx.chain.at, { budgets: ctx.budgets, requests: ctx.requests });
  if (outcome.ok === false) return outcome;
  const leadReview = (state === 'Approved' && eventReviewAfter(request, outcome.leadReview, ctx.people)) || outcome.leadReview;
  return { ok: true, leadReview, notices: leadDecisionNotices(request, leadReview, state, ctx.chain) };
}
