/**
 * A governed item's route, drawn from its own step records, and the read-only
 * sheet that shows the item around it. Nothing here decides anything: which step
 * is open, who holds it and whether it is late all come from the item and the
 * queue row that carries the step.
 */

import type { ReactNode } from "react";

import { RiskChip } from "@/components/execution/shared";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { rowOverdue, type GovItem, type GovStep } from "@/data/enterprise/approvalGov";
import { fmtStamp, plural } from "@/lib/format";
import { ItemBadge } from "./shared";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";

type StepView = Pick<WorkflowStep, "state" | "meta" | "note">;

const stamp = (iso: string): string => `${fmtStamp(iso)} UTC`;

/** How one step reads on the route. A late step is the queue's own "Overdue", not a second rule. */
function stepView(env: ApprovalGovEnv, item: GovItem, step: GovStep): StepView {
  const { gov } = env;
  const decided = step.decidedAt ? stamp(step.decidedAt) : undefined;
  switch (step.state) {
    case "Approved":
      return { state: "done", meta: decided ? `Approved ${decided}` : undefined };
    case "Active": {
      const row = env.rowOf(step.approvalId);
      const meta = step.dueAt ? `Due ${stamp(step.dueAt)}` : undefined;
      if (row?.paused) return { state: "waiting", meta, note: "Waiting on the requester" };
      if (row && rowOverdue(row, gov.pauses.records, gov.nowMs)) {
        const escalated = row.escalatedToStakeholderId ? `, escalated to ${gov.personName(row.escalatedToStakeholderId)}` : "";
        return { state: "blocked", meta, note: `Past its deadline${escalated}` };
      }
      return { state: "current", meta };
    }
    case "Changes requested":
      return { state: "blocked", meta: decided, note: "Changes requested" };
    case "Rejected":
      return { state: "blocked", meta: decided, note: "Rejected" };
    case "Lapsed":
      return { state: "blocked", meta: decided, note: "Not answered in the set time" };
    case "Withdrawn":
      return { state: "skipped", note: "Withdrawn" };
    default:
      /* A step that has not opened has no due date yet, only the hours it will get. */
      return { state: "upcoming", meta: `SLA ${plural(step.kind === "Sample" ? item.sampleHours : item.deadlineHours, "hour")}` };
  }
}

function itemRouteSteps(env: ApprovalGovEnv, item: GovItem): WorkflowStep[] {
  return item.steps.map((step) => ({
    id: String(step.order),
    label: step.label,
    owner: `${env.gov.personName(step.reviewerStakeholderId)}, ${step.role}`,
    ...stepView(env, item, step),
  }));
}

export function ItemRoute(props: { env: ApprovalGovEnv; item: GovItem; orientation?: "horizontal" | "vertical"; className?: string }) {
  const { env, item, orientation, className } = props;
  return (
    <WorkflowPreview
      label={`Approval route for ${item.title}`}
      steps={itemRouteSteps(env, item)}
      orientation={orientation}
      className={className}
    />
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** Read only. The decisions stay on the row and in the inbox, where their rules run. */
export function ItemSheet({ env, item, onClose }: { env: ApprovalGovEnv; item: GovItem; onClose: () => void }) {
  const { gov } = env;
  const waits = gov.pauses.records.filter((p) => p.ref === item.id);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base">{item.title}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{item.id}</span>, {item.versionLabel}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <RiskChip tier={item.tier} />
            <ItemBadge state={item.state} />
          </div>

          <section className="space-y-2" aria-label="Route">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Route: {item.route.toLowerCase()}</h3>
            <ItemRoute env={env} item={item} orientation="vertical" />
            {item.routeReason && <p className="text-xs text-muted-foreground">{item.routeReason}</p>}
          </section>

          <section className="space-y-2" aria-label="Details">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Details</h3>
            <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
              <Fact label="Brand">{gov.brandName(item.brandId)}</Fact>
              <Fact label="Chain">{item.category} ({item.side}), {item.mode.toLowerCase()} review</Fact>
              <Fact label="Owner">{gov.personName(item.ownerStakeholderId)}</Fact>
              <Fact label="Raised by">{gov.personName(item.requesterStakeholderId)}</Fact>
              {item.samplerStakeholderId && <Fact label="Sampled by">{gov.personName(item.samplerStakeholderId)}</Fact>}
              <Fact label="Raised"><span className="tabular-nums">{stamp(item.raisedAt)}</span></Fact>
              <Fact label="Round"><span className="tabular-nums">{item.round}</span></Fact>
              {item.returnedToQueueAt && <Fact label="Returned to queue"><span className="tabular-nums">{stamp(item.returnedToQueueAt)}</span></Fact>}
              {item.closedAt && <Fact label="Closed"><span className="tabular-nums">{stamp(item.closedAt)}</span></Fact>}
            </dl>
          </section>

          {item.reasons.length > 0 && (
            <section className="space-y-1.5" aria-label="Why this risk tier">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Why this risk tier</h3>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                {item.reasons.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            </section>
          )}

          {waits.length > 0 && (
            <section className="space-y-1.5" aria-label="Waits on the requester">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Waits on the requester</h3>
              {waits.map((p) => (
                <p key={p.id} className="text-xs text-muted-foreground">
                  From {stamp(p.from)}{p.to ? ` to ${stamp(p.to)}` : ", still waiting"}. {p.reason}
                </p>
              ))}
            </section>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
