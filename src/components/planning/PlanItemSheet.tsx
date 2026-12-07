/**
 * One plan item, read only: its fields, the route it took into the plan, and
 * the records that hang off it.
 *
 * The plan grid shows a line's name, source, amount and lock. Everything else a
 * person asks about a line (who raised it, when it was decided, whether finance
 * has approved it, what is committed against it, which change requests touch
 * it) lived on three other tabs. This gathers it without adding a way to change
 * anything: edits stay in the grid's own Edit action, behind the lock rule.
 *
 * Every amount comes through `money`, the page's own mask, so a role without
 * budget access reads "Restricted" here exactly as it does in the grid.
 */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  PLAN_APPROVER_ROLE, describePatch, requesterOf,
  type ChangeRequest, type ChangeStatus, type Commitment, type PlanLine, type PlanLock, type PlanRequest,
} from "@/data/enterprise/planning";
import type { Campaign } from "@/data/types";
import { fmtDate, plural } from "@/lib/format";

/** The page's own mapping of a change status onto the shared status colours. */
const CHANGE_TONE: Record<ChangeStatus, string> = { Requested: "Requested", Approved: "Approved", Rejected: "Rejected", Applied: "Completed" };

export interface PlanItemSheetProps {
  line: PlanLine;
  /** The campaign a campaign-sourced line was raised from, where the viewer can see it. */
  campaign?: Campaign;
  /** The request a request-sourced line mirrors. */
  request?: PlanRequest;
  /** The lock that covers this line, if it is locked. */
  lock?: PlanLock;
  /** Whether the current quarter can still be locked, and its name. */
  lockDue: { allowed: boolean; quarter: string };
  commitments: readonly Commitment[];
  changes: readonly ChangeRequest[];
  brandName: (brandId: string) => string;
  unitName: (unitId: string) => string;
  regionName: (regionId: string) => string;
  personName: (stakeholderId: string) => string;
  /** The page's money mask. */
  money: (amount: number) => string;
  /** The score a request-sourced line was approved on, already formatted. */
  score?: string;
  /** WF-001: held money above which the CFO funds the line after the Finance Analyst. */
  limit?: number;
  /** WF-001 step 4 (PLAN-012): opens New campaign from this funded line. Absent for whoever may not. */
  onCreateCampaign?: () => void;
  onClose: () => void;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}

function Section({ title, chip, children }: { title: string; chip?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {chip}
      </div>
      {children}
    </section>
  );
}

/** Where the line is on its way into a locked, funded plan. */
function planRoute({ line, campaign, request, lock, lockDue, personName, limit }: Pick<PlanItemSheetProps, "line" | "campaign" | "request" | "lock" | "lockDue" | "personName" | "limit">): WorkflowStep[] {
  const steps: WorkflowStep[] = [];

  if (request) {
    steps.push({ id: "raised", label: "Request submitted", state: "done", owner: personName(requesterOf(request)) });
    if (request.leadReview) {
      const review = request.leadReview;
      steps.push({
        id: "lead",
        label: "Lead review",
        state: review.state === "Approved" ? "done" : "current",
        owner: review.leadRole,
        meta: review.decidedAt ? fmtDate(review.decidedAt) : `Sent ${fmtDate(review.submittedAt)}`,
        note: review.note,
      });
    }
    steps.push({
      id: "decided",
      label: "Approved for the plan",
      state: "done",
      owner: request.decidedBy ? personName(request.decidedBy) : PLAN_APPROVER_ROLE,
      meta: request.decidedAt ? fmtDate(request.decidedAt) : undefined,
    });
  } else {
    steps.push({
      id: "raised",
      label: "Campaign budget",
      state: "done",
      owner: campaign ? personName(campaign.ownerStakeholderId) : undefined,
      meta: line.fiscalYear,
    });
  }

  /* WF-001: above the limit the Finance Analyst approves and the CFO funds, each named with the day. */
  const cfoStep = !line.budgetApproved
    ? limit !== undefined && line.planned > limit
    : Boolean(line.financeApprovedBy && line.budgetApprovedBy && line.financeApprovedBy !== line.budgetApprovedBy);
  const financeBy = line.financeApprovedBy ?? line.budgetApprovedBy;
  const financeAt = line.financeApprovedAt ?? line.budgetApprovedAt;
  const financeDone = line.budgetApproved || Boolean(line.financeApprovedBy);
  steps.push({
    id: "finance",
    label: "Finance approval",
    state: financeDone ? "done" : "current",
    /* PLAN-001: an approval made here names its approver and day; a seeded one predates both. */
    owner: financeBy ? personName(financeBy) : "Finance",
    meta: !financeDone ? "Awaiting finance" : financeAt ? fmtDate(financeAt) : "Approved",
  });
  if (cfoStep) {
    steps.push({
      id: "cfo",
      label: "CFO approval",
      state: line.budgetApproved ? "done" : financeDone ? "current" : "upcoming",
      owner: line.budgetApproved && line.budgetApprovedBy ? personName(line.budgetApprovedBy) : "CFO",
      meta: line.budgetApproved ? (line.budgetApprovedAt ? fmtDate(line.budgetApprovedAt) : "Approved") : "Awaiting CFO",
    });
  }

  steps.push({
    id: "lock",
    label: "Quarter lock",
    /* The lock does not wait for finance, so it can be done while finance is still open. */
    state: line.locked ? "done" : line.budgetApproved && lockDue.allowed ? "current" : "upcoming",
    owner: "Planning lead",
    meta: line.locked
      ? lock ? `${lock.quarter} · ${fmtDate(lock.lockedAt)}` : "Locked"
      : lockDue.allowed ? `${lockDue.quarter} lock due` : `Waits for the lock after ${lockDue.quarter}`,
  });

  return steps;
}

/** A change request's own three steps: raised, decided, applied. */
function changeRoute(change: ChangeRequest, personName: (id: string) => string): WorkflowStep[] {
  const decided = change.status !== "Requested";
  return [
    { id: "raised", label: "Raised", state: "done", owner: personName(change.requesterStakeholderId), meta: fmtDate(change.raisedAt) },
    {
      id: "decision",
      label: change.status === "Rejected" ? "Rejected" : decided ? "Approved" : "Decision",
      state: change.status === "Rejected" ? "blocked" : decided ? "done" : "current",
      owner: personName(change.approverStakeholderId),
      meta: change.decidedAt ? fmtDate(change.decidedAt) : undefined,
      note: change.decisionNote || undefined,
    },
    {
      id: "applied",
      label: "Applied to the plan",
      state: change.status === "Applied" ? "done" : change.status === "Approved" ? "current" : change.status === "Rejected" ? "skipped" : "upcoming",
    },
  ];
}

export function PlanItemSheet(props: PlanItemSheetProps) {
  const { line, campaign, request, lock, commitments, changes, brandName, unitName, regionName, personName, money, score, onCreateCampaign, onClose } = props;
  const committed = commitments.reduce((sum, c) => sum + c.amount, 0);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">{line.name}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{line.id}</span>
            {" · "}
            {line.source === "campaign" ? "Campaign budget" : `Request ${line.requestId}`}
            {" · "}
            {line.fiscalYear}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            {line.locked
              ? <StatusBadge status="Completed">{`Locked ${lock?.quarter ?? ""}`.trim()}</StatusBadge>
              : <StatusBadge status="Draft">Open</StatusBadge>}
            {line.budgetApproved
              ? <StatusBadge status="Approved">Finance approved</StatusBadge>
              : <StatusBadge status="Requested">{line.financeApprovedBy ? "Awaiting CFO" : "Awaiting finance"}</StatusBadge>}
            {campaign && <StatusBadge status={campaign.status} entity="Campaign" />}
          </div>

          {onCreateCampaign && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm" data-testid="create-campaign-from-line">
              <span className="text-muted-foreground">Funded and not yet a campaign. The campaign takes this line's brand, goal and funded amount.</span>
              <Button size="sm" onClick={onCreateCampaign}>Create campaign</Button>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="Brand">{brandName(line.brandId)}</Fact>
            <Fact label="Business unit">{line.businessUnitId ? unitName(line.businessUnitId) : "Not set"}</Fact>
            <Fact label="Regions">{line.regionIds.length > 0 ? line.regionIds.map(regionName).join(", ") : "All regions"}</Fact>
            <Fact label="Fiscal year">{line.fiscalYear}</Fact>
            <Fact label="Planned"><span className="tabular-nums">{money(line.planned)}</span></Fact>
            <Fact label="Forecast"><span className="tabular-nums">{money(line.forecast)}</span></Fact>
            {campaign && (
              <>
                <Fact label="Campaign">
                  <Link to={`/campaigns/${campaign.id}`} className="text-info hover:underline">{campaign.name}</Link>
                </Fact>
                <Fact label="Campaign owner">{personName(campaign.ownerStakeholderId)}</Fact>
                <Fact label="Campaign dates"><span className="tabular-nums">{fmtDate(campaign.startDate)} to {fmtDate(campaign.endDate)}</span></Fact>
              </>
            )}
            {request && (
              <>
                <Fact label="Request"><span className="font-mono text-xs">{request.id}</span></Fact>
                <Fact label="Owner">{personName(request.ownerStakeholderId)}</Fact>
                <Fact label="Required by"><span className="tabular-nums">{request.requiredBy ? fmtDate(request.requiredBy) : "Not set"}</span></Fact>
                <Fact label="Output type">{request.outputType || "Not set"}</Fact>
                {score && <Fact label="Score at decision"><span className="tabular-nums">{score}</span></Fact>}
              </>
            )}
          </dl>

          <Section title="Route into the plan">
            <WorkflowPreview label={`Route into the plan for ${line.name}`} orientation="vertical" steps={planRoute(props)} />
          </Section>

          <Section title="Commitments" chip={<CountChip>{commitments.length === 0 ? "None" : `${plural(commitments.length, "commitment")} · ${money(committed)}`}</CountChip>}>
            {commitments.length === 0 ? (
              <p className="text-xs text-muted-foreground">No purchase order or media booking is held against this line.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {commitments.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-mono text-xs">{c.reference}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{c.kind}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{money(c.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Change requests" chip={<CountChip>{changes.length === 0 ? "None" : plural(changes.length, "request")}</CountChip>}>
            {changes.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No change request names this item. {line.locked ? "A locked item changes only through one." : "It can still be edited directly until the quarter locks."}
              </p>
            ) : (
              <ul className="space-y-3">
                {changes.map((c) => (
                  <li key={c.id} className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs">{c.id}</span>
                      <StatusBadge status={CHANGE_TONE[c.status]}>{c.status}</StatusBadge>
                    </div>
                    <p className="text-sm">{describePatch(c, money).join("; ")}</p>
                    <p className="text-xs text-muted-foreground">{c.reason}</p>
                    <WorkflowPreview label={`Route of change request ${c.id}`} steps={changeRoute(c, personName)} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
