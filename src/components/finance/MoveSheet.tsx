/**
 * FR-X8.04. One budget move, read only: what it moves, under which rule, and
 * where it stands on its approval route.
 *
 * The moves grid shows a move's gates as badges. This lays the same gates end
 * to end, from the proposal to the day the money moves, with who decided each
 * one and why. It adds no decision: approving and rejecting stay in the grid,
 * behind the rule that nobody decides a move they proposed.
 *
 * The far side of a move on a brand the viewer does not hold arrives already
 * masked: `side` is the grid's own cell renderer, so the sheet cannot show a
 * name the grid hides.
 */

import type { ReactNode } from "react";

import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { BudgetMove, ReallocationRule } from "@/data/enterprise/finance";
import { fmtDate } from "@/lib/format";
import { GATE_LABEL, fmtPctValue } from "./labels";
import { DetailSection, Fact, Money, MoveStatusBadge } from "./shared";

/** The move's route, from its own approvals: proposed, each gate, then applied. */
function moveRoute(move: BudgetMove, personName: (id: string) => string): WorkflowStep[] {
  const rejected = move.status === "Rejected";
  return [
    {
      id: "proposed",
      label: "Proposed",
      state: "done",
      owner: personName(move.proposedByStakeholderId),
      meta: fmtDate(move.proposedOn),
    },
    ...move.approvals.map((approval): WorkflowStep => ({
      id: approval.gate,
      label: GATE_LABEL[approval.gate],
      state:
        approval.status === "Approved" ? "done"
        : approval.status === "Rejected" ? "blocked"
        /* A gate still pending on a rejected move will never be asked. */
        : rejected ? "skipped" : "current",
      owner: approval.decidedByStakeholderId ? personName(approval.decidedByStakeholderId) : undefined,
      meta: approval.decidedOn ? fmtDate(approval.decidedOn) : approval.status,
      note: approval.note || undefined,
    })),
    {
      id: "applied",
      label: rejected ? "Not applied" : "Applied",
      state: move.status === "Applied" ? "done" : rejected ? "skipped" : "upcoming",
      meta: move.appliedOn
        ? fmtDate(move.appliedOn)
        : rejected ? "The money stays where it is" : "After every approval",
      note: move.approvals.length === 0 ? "No approval needed under this rule" : undefined,
    },
  ];
}

export function MoveSheet({
  move, rule, currency, side, personName, onClose,
}: {
  move: BudgetMove;
  rule?: ReallocationRule;
  /** The source brand's reporting currency, as the grid's Amount column uses. */
  currency: string;
  /** The grid's own renderer for one side of the move, mask included. */
  side: (lineId: string, brandId: string) => ReactNode;
  personName: (id: string) => string;
  onClose: () => void;
}) {
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base font-medium">Move <span className="font-mono text-sm">{move.id}</span></SheetTitle>
          <SheetDescription>A pending move changes no figure. Budgets, allocations and the forecast move only once it is applied.</SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-6">
          <MoveStatusBadge status={move.status} />

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="From">{side(move.sourceLineId, move.sourceBrandId)}</Fact>
            <Fact label="To">{side(move.targetLineId, move.targetBrandId)}</Fact>
            <Fact label="Amount"><Money held={move.amount} currency={currency} /></Fact>
            <Fact label="Proposed"><span className="tabular-nums">{fmtDate(move.proposedOn)}</span></Fact>
            <Fact label="Proposed by">{personName(move.proposedByStakeholderId)}</Fact>
            <Fact label="Applied"><span className="tabular-nums">{move.appliedOn ? fmtDate(move.appliedOn) : "Not yet"}</span></Fact>
            <div className="col-span-2"><Fact label="Reason">{move.reason}</Fact></div>
          </dl>

          <DetailSection title="Approval route">
            <WorkflowPreview label={`Approval route for move ${move.id}`} orientation="vertical" steps={moveRoute(move, personName)} />
          </DetailSection>

          <DetailSection title="Rule that applies">
            {rule ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-md border p-3">
                <div className="col-span-2"><Fact label="Rule">{rule.name}</Fact></div>
                <Fact label="From and to">{`${rule.from} to ${rule.to}`}</Fact>
                <Fact label="Applies">{rule.scope}</Fact>
                <Fact label="Open"><span className="tabular-nums">{`${rule.openFrom} to ${rule.openTo}`}</span></Fact>
                <Fact label="Most per move">{rule.allowed ? fmtPctValue(rule.maxSharePct) : "Not allowed"}</Fact>
                <Fact label="Approval limit">{rule.allowed ? <Money held={rule.limit} /> : "None"}</Fact>
                <div className="col-span-2"><Fact label="What it is for">{rule.note}</Fact></div>
              </dl>
            ) : (
              <p className="text-xs text-muted-foreground">The rule this move was routed under is no longer on file.</p>
            )}
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
