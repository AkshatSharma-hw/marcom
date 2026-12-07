/**
 * WF-001 (APPR-002's planning source). On Approvals: requests waiting on the CMO's decision,
 * and plan lines waiting on the Finance Analyst or, above the limit, the CFO. Each decides
 * through the same flow as Planning & resources, so the two pages cannot disagree.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { CardHeading } from "@/components/platform/CardHeading";
import { WaitingChip } from "@/components/approvals/WaitingChip";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  PLAN_APPROVER_ROLE, annualPlan, requesterOf, type PlanLine, type PlanRequest, type RequestDecision,
} from "@/data/enterprise/planning";
import { fmtCurrency, fmtDateShort } from "@/lib/format";
import { usePlanFlow, type PlanFlow } from "./usePlanFlow";

const VERB: Record<RequestDecision, string> = { Approved: "Approve", "Changes requested": "Request changes", Declined: "Reject" };

function RequestRows({ flow }: { flow: PlanFlow }) {
  const [deciding, setDeciding] = useState<{ request: PlanRequest; decision: RequestDecision } | null>(null);
  if (flow.role !== PLAN_APPROVER_ROLE) return null;
  const waiting = flow.requests.records.filter(
    (r) => r.status === "Submitted" && !r.leadReview /* lead-cleared store requests wait in WF-007's "Requests cleared by your team" */ && requesterOf(r) !== flow.actorId,
  );
  if (waiting.length === 0) return null;
  const name = (id: string) => flow.people.find((p) => p.id === id)?.name ?? id;

  return (
    <Card data-testid="plan-request-queue">
      <CardHeading
        title="Planning requests"
        description="Approve puts a request in the annual plan and sends its line to finance. Request changes and Reject need a reason."
        right={<WaitingChip count={waiting.length} />}
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {waiting.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="plan-request-queue-row" data-row-id={r.id}>
              <span className="min-w-0">
                <span className="block font-medium">Plan request · {r.id} · {r.name}</span>
                <span className="block text-xs text-muted-foreground">
                  From {name(requesterOf(r))} · {fmtCurrency(r.requestedBudget)}, {flow.brandName(r.brandId)}{r.requiredBy ? ` · required by ${fmtDateShort(r.requiredBy)}` : ""}
                </span>
                <Link className="text-xs text-muted-foreground underline-offset-2 hover:underline" to="/planning">Open Planning &amp; resources</Link>
              </span>
              <span className="flex flex-wrap gap-2">
                {(["Approved", "Changes requested", "Declined"] as RequestDecision[]).map((decision) => (
                  <Button key={decision} size="sm" variant={decision === "Approved" ? "default" : "outline"} className="h-8"
                    aria-label={`${VERB[decision]} ${r.id}`} onClick={() => setDeciding({ request: r, decision })}>
                    {VERB[decision]}
                  </Button>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <DecisionConfirm
          open={deciding !== null}
          verb={deciding ? VERB[deciding.decision] : "Approve"}
          object={deciding?.request.id ?? ""}
          consequence={
            deciding?.decision === "Approved"
              ? `${deciding.request.name} enters the annual plan as a line awaiting finance, and the requester and the Finance Analyst are told.`
              : deciding?.decision === "Changes requested"
                ? "It goes back to the requester as a draft to edit and submit again."
                : "It ends as rejected and cannot be resubmitted. The requester sees your reason."
          }
          destructive={deciding?.decision === "Declined"}
          onConfirm={(note) => {
            const was = deciding;
            setDeciding(null);
            if (!was) return;
            const result = flow.decide(was.request, was.decision, note);
            if (result.ok === false) return void toast.error(result.error);
            toast.success(result.toast);
          }}
          onCancel={() => setDeciding(null)}
        />
      </CardContent>
    </Card>
  );
}

function LineRows({ flow }: { flow: PlanFlow }) {
  const [approving, setApproving] = useState<PlanLine | null>(null);
  const [returning, setReturning] = useState<PlanLine | null>(null);
  if (!flow.rights.canApproveBudget) return null;
  const mine = annualPlan(flow.lines.records, flow.requests.records)
    .filter((l) => !l.budgetApproved)
    .map((line) => ({ line, state: flow.lineState(line) }))
    .filter(({ state }) => state.stepRole === flow.role);
  if (mine.length === 0) return null;

  return (
    <Card data-testid="plan-line-queue">
      <CardHeading
        title="Plan lines waiting on finance"
        description={`The Finance Analyst approves each line; above ${fmtCurrency(flow.limit)} the CFO then funds it.`}
        right={<WaitingChip count={mine.length} />}
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {mine.map(({ line, state }) => (
            <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="plan-line-queue-row" data-row-id={line.id}>
              <span className="min-w-0">
                <span className="block font-medium">
                  Plan line · {line.id} · {line.name} · {fmtCurrency(line.planned)} · {state.stage === "cfo" ? "waiting on your approval as CFO" : "waiting on your finance approval"}
                </span>
                <span className="block text-xs text-muted-foreground">{flow.brandName(line.brandId)}</span>
                <Link className="text-xs text-muted-foreground underline-offset-2 hover:underline" to="/planning">Open the plan's budget</Link>
              </span>
              <span className="flex flex-wrap items-center gap-1">
                {state.block
                  ? <span className="max-w-xs text-xs text-destructive" role="status">{state.block}</span>
                  : <Button size="sm" className="h-8" aria-label={`Approve line ${line.id}`} onClick={() => setApproving(line)}>Approve line</Button>}
                {/* FIN-007: back to the requester to edit and resubmit, with a reason. */}
                <Button size="sm" variant="outline" className="h-8" aria-label={`Return line ${line.id}`} onClick={() => setReturning(line)}>Return</Button>
              </span>
            </li>
          ))}
        </ul>
        <DecisionConfirm
          open={approving !== null}
          verb="Approve"
          object={approving ? `plan line ${approving.name}, ${fmtCurrency(approving.planned)}` : ""}
          consequence={approving && !approving.financeApprovedBy && approving.planned > flow.limit
            ? `Above ${fmtCurrency(flow.limit)} the line then goes to the CFO, who funds it and is told now.`
            : "It becomes funded. The requester and the CMO are told."}
          onConfirm={() => {
            const line = approving;
            setApproving(null);
            if (!line) return;
            const result = flow.approveLine(line);
            if (result.ok === false) return void toast.error(result.error);
            toast.success(result.toast);
          }}
          onCancel={() => setApproving(null)}
        />
        <DecisionConfirm
          open={returning !== null}
          verb="Return"
          object={returning ? `plan line ${returning.name}, ${fmtCurrency(returning.planned)}` : ""}
          consequence="It goes back to the requester to edit and resubmit, with your reason. It comes back to finance when resubmitted."
          onConfirm={(reason) => {
            const line = returning;
            setReturning(null);
            if (!line) return;
            const result = flow.returnLine(line, reason);
            if (result.ok === false) return void toast.error(result.error);
            toast.success(result.toast);
          }}
          onCancel={() => setReturning(null)}
        />
      </CardContent>
    </Card>
  );
}

export function PlanQueue() {
  const flow = usePlanFlow();
  return (
    <>
      <RequestRows flow={flow} />
      <LineRows flow={flow} />
    </>
  );
}
