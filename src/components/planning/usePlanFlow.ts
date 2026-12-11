/**
 * WF-001. The planning hand-offs as one set of writes, so Planning & resources and Approvals
 * commit the same thing: a request submitted to the CMO, the CMO's decision (the plan line,
 * its finance line "Awaiting finance" and the notices), and finance funding the line. Every
 * rule is in src/data/enterprise/planning.ts and finance.ts; this hook only reads the stores
 * and writes what those rules return.
 */

import { getEnterpriseDB } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import { identityOf } from "@/data/enterprise/accessUsers";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type Claim } from "@/data/enterprise/brandMarket";
import {
  FINANCE_COLLECTIONS, defaultForecastRow, financeLineForPlanLine, getFinanceSeed, planLineFinanceBlock, standingTotal,
  type BudgetLine, type ForecastRow, type TotalChange,
} from "@/data/enterprise/finance";
import {
  PLAN_APPROVER_ROLE, annualPlan, approvePlanLine, decideRequest, financeAskNotices, getPlanningSeed, launchBlockOf, lineApprovalBlock, planLineStage,
  planLineStatusText, planLineStepRole, planningRights, requestDecidedNotices, requestSubmittedNotices, resubmitPlanLine, returnPlanLine, unitOfFocusArea,
  type NoticeContext, type PlanLine, type PlanLineStage, type PlanRequest, type RequestDecision, type WeightSet,
} from "@/data/enterprise/planning";
import { getProgramsSeed } from "@/data/enterprise/programs";
import type { CascadeOverride, FocusArea } from "@/data/enterprise/types";
import { getSeedDB } from "@/data/seed";
import type { Notification } from "@/data/types";
import { useHeldCollection, useWholeLiveDB } from "@/data/useLiveDB";
import { fmtCurrency } from "@/lib/format";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

export type FlowResult = { ok: true; toast: string } | { ok: false; error: string };

export interface LineState {
  stage: PlanLineStage;
  /** Who holds the step now, by role. */
  stepRole: string | null;
  /** Why this person cannot approve it now, or null when "Approve line" is theirs. */
  block: string | null;
  /** "Awaiting finance", "Awaiting CFO" or "Approved". */
  status: string;
  /** The finance line it stands on, when there is one. */
  financeLine?: BudgetLine;
}

const NO_OVERRIDES: CascadeOverride[] = [];

export function usePlanFlow() {
  const { role, userId } = useRole();
  const edb = getEnterpriseDB();
  const seed = getPlanningSeed();
  const financeSeed = getFinanceSeed();
  const whole = useWholeLiveDB();
  const requests = useHeldCollection<PlanRequest>("intakeRequests", edb.intakeRequests);
  const lines = useHeldCollection<PlanLine>("planning.planLines", seed.planLines);
  const weights = useHeldCollection<WeightSet>("planning.weights", seed.weights);
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas).records;
  const financeLines = useHeldCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, financeSeed.lines);
  const forecast = useHeldCollection<ForecastRow>(FINANCE_COLLECTIONS.forecast, financeSeed.forecast);
  const totalChanges = useHeldCollection<TotalChange>(FINANCE_COLLECTIONS.totalChanges, financeSeed.totalChanges).records;
  const overrides = useHeldCollection<CascadeOverride>("strategy.cascadeOverrides", NO_OVERRIDES).records;
  const claims = useCollection<Claim>(BRAND_COLLECTIONS.claims, getBrandMarketSeed().claims).records;
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);

  /* Routing reads the whole organisation, overlay roles included, whatever the reader's scope. */
  const people = routablePeople();
  const actor = identityOf(role, userId);
  const actorId = actor?.id ?? role;
  const actorName = actor?.name ?? role;
  const rights = planningRights(role);
  const limit = getProgramsSeed().approvalLimit;

  const brandName = (id: string) => whole.brands.find((b) => b.id === id)?.name ?? id;
  const noticeContext = (): NoticeContext => ({
    people,
    brandName,
    money: fmtCurrency,
    existingIds: new Set(notifications.records.map((n) => n.id)),
  });
  const write = (notices: readonly Notification[]) => {
    const stored = new Set(notifications.records.map((n) => n.id));
    for (const n of notices) if (!stored.has(n.id)) notifications.createIn(n);
  };

  const launchBlock = (line: Pick<PlanLine, "requestId">) =>
    launchBlockOf(requests.records.find((r) => r.id === line.requestId), {
      campaigns: whole.campaigns, contents: whole.contents, approvals: whole.approvals, stakeholders: whole.stakeholders, claims,
    });
  const financeLineOf = (line: Pick<PlanLine, "id">) => financeLines.records.find((l) => l.planLineId === line.id);

  /** Where a plan line stands in finance, and whether "Approve line" is this person's. */
  const lineState = (line: PlanLine): LineState => {
    const stage = planLineStage(line, limit);
    const financeLine = financeLineOf(line);
    const block = lineApprovalBlock(line, requests.records, rights, actorId, launchBlock(line), {
      role, limit, people, financeBlock: planLineFinanceBlock(financeLine),
    });
    return { stage, stepRole: planLineStepRole(stage), block, status: planLineStatusText(line, limit), financeLine };
  };

  /** WF-001 step 1: a request just sent in reaches the CMO. */
  const submitted = (request: PlanRequest) => {
    write(requestSubmittedNotices(request, noticeContext()));
  };

  /**
   * FIN-007: a request entering the annual plan puts its plan line in the plan and its finance
   * line on Budget structure at once, "Awaiting finance". Every way in uses this: the CMO's
   * decision here, the cleared-requests card on Approvals and a promoted idea.
   */
  const enterPlan = (request: PlanRequest, planLine: PlanLine | undefined) => {
    if (!planLine || lines.records.some((l) => l.id === planLine.id)) return;
    lines.createIn(planLine);
    const financeLine = financeLineForPlanLine(planLine, request, financeLines.records);
    if (financeLine) financeLines.createIn(financeLine);
  };

  /** WF-001 step 2 to 3: the Finance Analyst hears a line entered the plan and waits on them. */
  const tellFinance = (request: PlanRequest) => {
    write(financeAskNotices(request, actorId, noticeContext()));
  };

  /** WF-001 step 2: the CMO approves, sends back or rejects. */
  const decide = (request: PlanRequest, decision: RequestDecision, note: string): FlowResult => {
    if (role !== PLAN_APPROVER_ROLE) return { ok: false, error: `The ${PLAN_APPROVER_ROLE} decides requests into the annual plan.` };
    const unit = unitOfFocusArea(request.focusAreaId, focusAreas, whole.strategies);
    /* Report R25: an approval fits inside what the approved marketing total has not yet planned. */
    const total = standingTotal(edb.cascadeNodes, new Map(overrides.map((o) => [o.id, o.target])), totalChanges).total;
    const planned = annualPlan(lines.records, requests.records).reduce((sum, l) => sum + l.planned, 0);
    const result = decideRequest(request, decision, weights.records[0]?.weights ?? seed.weights[0].weights, actorId, unit, note, {
      headroom: total - planned, brandName: "The annual plan",
    });
    if (result.ok === false) return result;
    requests.updateIn(request.id, result.patch);
    enterPlan(request, result.planLine);
    write(requestDecidedNotices(request, decision, note, actorId, noticeContext()));
    const toast =
      decision === "Approved" ? `${request.id} entered the annual plan`
        : decision === "Changes requested" ? `${request.id} sent back for changes`
          : `${request.id} rejected`;
    return { ok: true, toast };
  };

  /** WF-001 step 3: finance funds the line (the CFO after the analyst above the limit). */
  const approveLine = (line: PlanLine): FlowResult => {
    const financeLine = financeLineOf(line);
    const result = approvePlanLine(line, {
      requests: requests.records,
      rights,
      actorId,
      actorName,
      actorRole: role,
      limit,
      launchBlock: launchBlock(line),
      financeBlock: planLineFinanceBlock(financeLine),
      people,
      existingIds: new Set(notifications.records.map((n) => n.id)),
    });
    if (result.ok === false) return result;
    lines.updateIn(line.id, result.patch);
    if (result.funded && financeLine) {
      /* One record of the approval: the finance line says who funded it and when. */
      financeLines.updateIn(financeLine.id, {
        status: "Approved",
        approverStakeholderId: actorId,
        approvedOn: (result.patch.budgetApprovedAt ?? "").slice(0, 10),
      });
      /* FIN-009: a draft held no forecast; once funded it is spread over the open months. */
      /* The line stands on the plan line's amount (`liveLines`), so the forecast spreads that. */
      if (!forecast.records.some((r) => r.lineId === financeLine.id)) forecast.createIn(defaultForecastRow({ id: financeLine.id, amount: line.planned }));
    }
    write(result.notices);
    return { ok: true, toast: result.toast };
  };

  /** FIN-007: finance returns the line to its requester with a reason; it leaves finance's queue. */
  const returnLine = (line: PlanLine, reason: string): FlowResult => {
    const result = returnPlanLine(line, reason, {
      requests: requests.records, rights, actorId, actorName, actorRole: role, limit, people,
      existingIds: new Set(notifications.records.map((n) => n.id)),
    });
    if (result.ok === false) return result;
    lines.updateIn(line.id, result.patch);
    write(result.notices);
    return { ok: true, toast: result.toast };
  };

  /** FIN-007: the requester, having edited the request, sends the returned line back to finance. */
  const resubmitLine = (line: PlanLine): FlowResult => {
    const request = requests.records.find((r) => r.id === line.requestId);
    const result = resubmitPlanLine(line, request, actorId, actorName, noticeContext());
    if (result.ok === false) return result;
    lines.updateIn(line.id, result.patch);
    write(result.notices);
    return { ok: true, toast: result.toast };
  };

  /** The returned plan line a request stands on, when there is one. */
  const returnedLineOf = (requestId: string | undefined) =>
    requestId ? lines.records.find((l) => l.requestId === requestId && l.financeReturn && !l.budgetApproved) : undefined;

  return {
    role, actorId, actorName, people, limit, rights, requests, lines, financeLines, lineState, submitted, decide, approveLine, brandName,
    enterPlan, tellFinance, focusAreas, weights, returnLine, resubmitLine, returnedLineOf,
  };
}

export type PlanFlow = ReturnType<typeof usePlanFlow>;
