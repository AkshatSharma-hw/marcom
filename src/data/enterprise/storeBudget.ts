/**
 * APPR-004. The Store Marketing Manager "approves local promotion plans within the
 * approved store budget only" (src/lib/orgRoles.ts). A request from the store's Local
 * Promotions Coordinator is checked against what is left of that budget before it can be
 * cleared; above it, the manager sends it back or escalates it to the Regional Retail
 * Manager, and cannot approve it.
 *
 * The company data set holds no store budget, so each store account (one per Store
 * Marketing Manager) starts from one proposed round figure in the company's reporting
 * currency, held in USD like every amount. It is a collection, so it can be set per
 * account. Pure apart from the seed, which reads the pack's people and money settings.
 */

import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { HELD_CURRENCY, fmtMoneyIn, reportingCurrency, usdPerUnit } from '@/lib/money';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { routablePeople } from './access';
import { decideLeadReview, leadDecisionBlock, narrowestHolder, type LeadReview } from './orgApproval';
import type { PlanRequest } from './planning';

export const STORE_BUDGET_COLLECTION = 'planning.storeBudgets';

/** The lead whose approvals the store budget bounds. */
export const STORE_BUDGET_ROLE = 'Store Marketing Manager';

/**
 * Where a request above the store budget goes. Assumption (fix list APPR-004): the tier
 * above a store is the Regional Retail Manager, who holds the region the stores sit in.
 */
export const STORE_BUDGET_ESCALATION_ROLE = 'Regional Retail Manager';

/** The proposed budget per store account, in the company's reporting currency. */
const PROPOSED_STORE_BUDGET_SHOWN = 50_000;

export const STORE_BUDGET_BASIS =
  'Proposed: the data set holds no store budget, so every store account starts from the same round figure until Finance sets its own.';

export interface StoreBudget {
  id: string;
  /** The Store Marketing Manager who answers for the account. */
  leadStakeholderId: string;
  /** The store account, as the manager's title names it. */
  account: string;
  fiscalYear: string;
  /** Held in USD. */
  amount: number;
  basis: string;
}

/** One budget per store account in the pack: one per Store Marketing Manager. */
export function storeBudgetSeed(pack: DemoPackId = activeDemoPackId()): StoreBudget[] {
  const amount = PROPOSED_STORE_BUDGET_SHOWN * usdPerUnit(reportingCurrency(pack), pack);
  return routablePeople(pack)
    .filter((p) => p.role === STORE_BUDGET_ROLE)
    .map((p, i) => ({
      id: `SBG-${String(i + 1).padStart(3, '0')}`,
      leadStakeholderId: p.id,
      account: p.name.split(', ').slice(1).join(', ') || p.name,
      fiscalYear: `FY${TODAY.slice(0, 4)}`,
      amount,
      basis: STORE_BUDGET_BASIS,
    }));
}

type BudgetedRequest = Pick<PlanRequest, 'id' | 'requestedBudget' | 'status' | 'leadReview'>;

/**
 * What is left of a store budget: the budget less every request the manager has already
 * cleared that was not declined after. Null when the account has no budget.
 */
export function storeBudgetRemaining(
  leadStakeholderId: string,
  budgets: readonly Pick<StoreBudget, 'leadStakeholderId' | 'amount'>[],
  requests: readonly BudgetedRequest[],
): number | null {
  const budget = budgets.find((b) => b.leadStakeholderId === leadStakeholderId);
  if (!budget) return null;
  const committed = storeChargedRequests(leadStakeholderId, requests).reduce((sum, r) => sum + r.requestedBudget, 0);
  return budget.amount - committed;
}

/**
 * WF-007. The requests a store budget carries: cleared by its manager and not declined
 * after, including an event request the manager cleared that moved on to the Trade Events
 * Manager (PLAN-006).
 */
export function storeChargedRequests<T extends BudgetedRequest>(leadStakeholderId: string, requests: readonly T[]): T[] {
  return requests.filter((r) => {
    if (r.status === 'Declined' || !r.leadReview) return false;
    const own = r.leadReview.leadStakeholderId === leadStakeholderId && r.leadReview.state === 'Approved';
    return own || r.leadReview.clearedBy?.stakeholderId === leadStakeholderId;
  });
}

/**
 * Why a store-level approval of this request is refused, or null. Only a review waiting
 * on a Store Marketing Manager is bounded by a store budget.
 */
export function storeBudgetBlock(
  request: BudgetedRequest,
  budgets: readonly Pick<StoreBudget, 'leadStakeholderId' | 'amount'>[],
  requests: readonly BudgetedRequest[],
): string | null {
  const review = request.leadReview;
  if (!review || review.leadRole !== STORE_BUDGET_ROLE) return null;
  const remaining = storeBudgetRemaining(review.leadStakeholderId, budgets, requests.filter((r) => r.id !== request.id));
  if (remaining === null) return `No store budget is set for this account — send back or escalate to ${STORE_BUDGET_ESCALATION_ROLE}`;
  if (request.requestedBudget <= remaining) return null;
  return `Over store budget (${fmtMoneyIn(Math.max(remaining, 0), HELD_CURRENCY)} left) — send back or escalate to ${STORE_BUDGET_ESCALATION_ROLE}`;
}

export type IntakeLeadOutcome = { ok: true; leadReview: LeadReview } | { ok: false; error: string };

/** A lead's decision on an intake request: the lead rules, then the store budget. */
export function decideIntakeLeadReview(
  request: BudgetedRequest,
  decision: 'Approved' | 'Changes requested',
  actorId: string,
  note: string,
  at: string,
  ctx: { budgets: readonly Pick<StoreBudget, 'leadStakeholderId' | 'amount'>[]; requests: readonly BudgetedRequest[] },
): IntakeLeadOutcome {
  const review = request.leadReview;
  if (!review) return { ok: false, error: 'This request is not waiting on a lead review.' };
  const blocked = leadDecisionBlock(review, actorId);
  if (blocked) return { ok: false, error: blocked };
  if (decision === 'Changes requested' && !note.trim()) return { ok: false, error: 'Say what needs to change.' };
  if (decision === 'Approved') {
    const over = storeBudgetBlock(request, ctx.budgets, ctx.requests);
    if (over) return { ok: false, error: over };
  }
  return { ok: true, leadReview: decideLeadReview(review, decision, actorId, note, at) };
}

/**
 * The Store Marketing Manager passes a request it cannot clear to the Regional Retail
 * Manager who holds the brand. The review waits again, on them, and says where it came from.
 */
export function escalateIntakeLeadReview<T extends { id: string; role: string; brandIds: readonly string[] }>(
  request: BudgetedRequest & Pick<PlanRequest, 'brandId'>,
  actorId: string,
  people: readonly T[],
  note: string,
  at: string,
): IntakeLeadOutcome {
  const review = request.leadReview;
  if (!review) return { ok: false, error: 'This request is not waiting on a lead review.' };
  const blocked = leadDecisionBlock(review, actorId);
  if (blocked) return { ok: false, error: blocked };
  if (review.leadRole !== STORE_BUDGET_ROLE) return { ok: false, error: `Only a ${STORE_BUDGET_ROLE} escalates a request over the store budget.` };
  const to = narrowestHolder(
    people.filter((p) => p.role === STORE_BUDGET_ESCALATION_ROLE && p.id !== review.submittedBy && p.brandIds.includes(request.brandId)),
  );
  if (!to) return { ok: false, error: `No ${STORE_BUDGET_ESCALATION_ROLE} holds this brand.` };
  return {
    ok: true,
    leadReview: {
      ...review,
      leadRole: to.role,
      leadStakeholderId: to.id,
      state: 'Waiting',
      escalatedFrom: { stakeholderId: actorId, role: review.leadRole, at, reason: note.trim() || 'Over the store budget.' },
    },
  };
}
