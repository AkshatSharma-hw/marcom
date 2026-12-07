/** FR-X3.03. Medium and high risk items with their named reviewers, in sequence or in parallel. */

import { useState } from "react";
import { Scale } from "lucide-react";
import { toast } from "sonner";

import { RiskChip, Section } from "@/components/execution/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RISK_TIERS } from "@/data/enterprise/execution";
import { hoursUntil, type GovItem, type QueueRow, type StepDecision } from "@/data/enterprise/approvalGov";
import { fmtStamp, plural } from "@/lib/format";
import { ItemRoute } from "./ItemRoute";
import { DecisionButtons, ItemBadge, StepBadge } from "./shared";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";

const openSteps = (item: GovItem) => item.steps.filter((s) => s.state === "Active");

function ItemDialog(props: { env: ApprovalGovEnv; item: GovItem; onDecide: (row: QueueRow, status: StepDecision) => void; onClose: () => void }) {
  const { env, item, onDecide, onClose } = props;
  const { gov } = env;
  const [error, setError] = useState("");
  const waits = gov.pauses.records.filter((p) => p.ref === item.id);
  const mine = item.requesterStakeholderId === env.actor.stakeholderId || item.ownerStakeholderId === env.actor.stakeholderId;

  const resubmit = () => {
    const refused = env.resubmit(item);
    if (refused) setError(refused);
    else {
      toast.success("Resubmitted to the reviewers");
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item.title}</DialogTitle>
          <DialogDescription>{item.id}, {item.versionLabel}, {item.category} chain for {gov.brandName(item.brandId)}, {item.mode.toLowerCase()} review</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <RiskChip tier={item.tier} />
          <ItemBadge state={item.state} />
          <span className="text-xs text-muted-foreground">{item.reasons.join(" ")}</span>
        </div>
        {/* The same steps as the table below, as a route: where the item is and what is left. */}
        <ItemRoute env={env} item={item} className="rounded-md border p-3" />
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Step</TableHead>
                <TableHead>Named reviewer</TableHead>
                <TableHead>Escalates to</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Deadline</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {item.steps.map((step) => {
                const row = env.rowOf(step.approvalId);
                return (
                  <TableRow key={step.order} data-testid="review-step">
                    <TableCell className="text-sm">{step.order}. {step.label}</TableCell>
                    <TableCell className="text-xs">{gov.personName(step.reviewerStakeholderId)}<div className="text-muted-foreground">{step.role}</div></TableCell>
                    <TableCell className="text-xs">{gov.personName(step.managerStakeholderId)}</TableCell>
                    <TableCell>
                      <StepBadge state={step.state} />
                      {row?.escalatedToStakeholderId && <div className="mt-1 text-xs text-muted-foreground">Escalated to {gov.personName(row.escalatedToStakeholderId)}</div>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{step.dueAt ? `${fmtStamp(step.dueAt)} UTC` : "Not open yet"}</TableCell>
                    <TableCell>{row && step.state === "Active" && env.canDecide(row) && <DecisionButtons compact title={step.label} onPick={(status) => onDecide(row, status)} />}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">
          Each reviewer has {plural(item.deadlineHours, "hour")}, with a reminder {plural(item.reminderHours, "hour")} before the deadline. A reviewer who has not answered by then escalates to their manager.
        </p>
        {waits.map((p) => (
          <p key={p.id} className="text-xs text-muted-foreground" data-testid="requester-wait">
            Waited on the requester from {fmtStamp(p.from)} UTC{p.to ? ` to ${fmtStamp(p.to)} UTC` : ", still waiting"}. {p.reason}
          </p>
        ))}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {item.state === "Waiting on requester" && mine && <Button onClick={resubmit}>Resubmit to the reviewers</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FullReviewTab(props: { env: ApprovalGovEnv; onDecide: (row: QueueRow, status: StepDecision) => void; onRaise?: () => void }) {
  const { env, onDecide, onRaise } = props;
  const { gov } = env;
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = env.fullReview.find((i) => i.id === openId);

  const waitingOn = (i: GovItem) => openSteps(i).map((s) => gov.personName(s.reviewerStakeholderId)).join(", ");
  const nextDue = (i: GovItem) => openSteps(i).map((s) => s.dueAt).sort()[0] ?? "";

  const columns: Column<GovItem>[] = [
    {
      key: "item", label: "Item", sort: (i) => i.title, csv: (i) => i.title,
      cell: (i) => (
        <div>
          <button
            type="button"
            className="rounded-sm text-left font-medium text-info transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setOpenId(i.id)}
          >
            {i.title}
          </button>
          <div className="text-xs text-muted-foreground"><span className="font-mono">{i.id}</span>, {i.versionLabel}</div>
        </div>
      ),
    },
    { key: "brand", label: "Brand", sort: (i) => gov.brandName(i.brandId), csv: (i) => gov.brandName(i.brandId), cell: (i) => gov.brandName(i.brandId) },
    { key: "chain", label: "Chain", sort: (i) => i.category, csv: (i) => `${i.category} (${i.side})`, cell: (i) => <span className="text-xs">{i.category}<div className="text-muted-foreground">{i.side}</div></span> },
    { key: "mode", label: "Review", sort: (i) => i.mode, csv: (i) => i.mode, cell: (i) => i.mode },
    { key: "tier", label: "Risk", sort: (i) => RISK_TIERS.indexOf(i.tier), csv: (i) => i.tier, cell: (i) => <RiskChip tier={i.tier} /> },
    { key: "state", label: "State", sort: (i) => i.state, csv: (i) => i.state, cell: (i) => <ItemBadge state={i.state} /> },
    { key: "waiting", label: "Waiting on", sort: waitingOn, csv: waitingOn, cell: (i) => <span className="text-xs">{waitingOn(i) || "Nobody"}</span> },
    {
      key: "deadline", label: "Next deadline", sort: nextDue, csv: nextDue,
      cell: (i) => {
        const due = nextDue(i);
        if (!due) return <span className="text-xs text-muted-foreground">None</span>;
        const left = hoursUntil(due, gov.nowMs);
        return <span className={left < 0 ? "whitespace-nowrap text-xs text-destructive" : "whitespace-nowrap text-xs"}>{fmtStamp(due)} UTC{left < 0 ? ", past" : ""}</span>;
      },
    },
  ];

  return (
    <Section title="Full review" hint="Medium and high risk items go to the reviewers named on the brand's chain. In a sequence each opens when the last approves; in parallel they all open together. The subject moves only when every reviewer has approved.">
      <DataList
        id="approvalgov-full-review"
        rows={env.fullReview}
        columns={columns}
        text={(i) => `${i.title} ${i.id} ${i.category}`}
        statusOf={(i) => i.state}
        statusLabel="states"
        empty={<EmptyState icon={Scale} title="No items in full review" hint="This list shows medium and high risk items with their named reviewers." action={onRaise && { label: "Raise an approval", onClick: onRaise }} />}
      />
      {opened && (
        <ItemDialog
          env={env}
          item={opened}
          onDecide={(row, status) => { setOpenId(null); onDecide(row, status); }}
          onClose={() => setOpenId(null)}
        />
      )}
    </Section>
  );
}
