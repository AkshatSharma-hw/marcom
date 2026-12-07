/** FR-X3.02. The owner approves a low-risk variant and a reviewer samples it in the set time. */

import { useState } from "react";
import { Zap } from "lucide-react";

import { Section } from "@/components/execution/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { hoursUntil, type GovItem, type GovStep, type QueueRow, type StepDecision } from "@/data/enterprise/approvalGov";
import { fmtStamp, plural } from "@/lib/format";
import { ItemSheet } from "./ItemRoute";
import { ItemBadge } from "./shared";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";

const sampleStep = (item: GovItem): GovStep | undefined => item.steps.find((s) => s.kind === "Sample");
const activeStep = (item: GovItem): GovStep | undefined => item.steps.find((s) => s.state === "Active");

const stateText = (item: GovItem): string => (item.returnedToQueueAt ? "Returned to queue" : item.state);

function SampleClock({ item, nowMs }: { item: GovItem; nowMs: number }) {
  const sample = sampleStep(item);
  if (item.returnedToQueueAt) return <span className="text-xs text-destructive">Not sampled by {fmtStamp(item.returnedToQueueAt)} UTC</span>;
  if (sample?.state === "Approved") return <span className="text-xs text-muted-foreground">Sampled {fmtStamp(sample.decidedAt)} UTC</span>;
  if (sample?.state !== "Active") return <span className="text-xs text-muted-foreground">Starts when the owner approves</span>;
  const left = hoursUntil(sample.dueAt, nowMs);
  return <span className="text-xs">{fmtStamp(sample.dueAt)} UTC, {left > 0 ? `${plural(left, "hour")} left` : "due now"}</span>;
}

export function FastTrackTab(props: { env: ApprovalGovEnv; onDecide: (row: QueueRow, status: StepDecision) => void; onRaise?: () => void }) {
  const { env, onDecide, onRaise } = props;
  const { gov } = env;
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = env.fastTrack.find((i) => i.id === openId);

  const action = (item: GovItem) => {
    const step = activeStep(item);
    const row = step && env.rowOf(step.approvalId);
    if (!step || !row || !env.canDecide(row)) return null;
    if (step.kind === "Owner") return <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onDecide(row, "Approved")}>Approve as owner</Button>;
    if (step.kind === "Sample") {
      return (
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onDecide(row, "Approved")}>Sample passed</Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onDecide(row, "Changes Requested")}>Sample failed</Button>
        </div>
      );
    }
    return <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onDecide(row, "Approved")}>Approve</Button>;
  };

  const columns: Column<GovItem>[] = [
    {
      key: "item", label: "Variant", sort: (i) => i.title, csv: (i) => i.title,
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
    { key: "owner", label: "Owner approves", sort: (i) => gov.personName(i.ownerStakeholderId), csv: (i) => gov.personName(i.ownerStakeholderId), cell: (i) => gov.personName(i.ownerStakeholderId) },
    { key: "sampler", label: "Reviewer samples", sort: (i) => gov.personName(i.samplerStakeholderId), csv: (i) => gov.personName(i.samplerStakeholderId), cell: (i) => gov.personName(i.samplerStakeholderId) },
    { key: "sample", label: "Sample by", sort: (i) => sampleStep(i)?.dueAt ?? "", csv: (i) => sampleStep(i)?.dueAt ?? "", cell: (i) => <SampleClock item={i} nowMs={gov.nowMs} /> },
    {
      key: "state", label: "State", sort: stateText, csv: stateText,
      cell: (i) => (i.returnedToQueueAt && i.closedAt === "" ? <StatusBadge status="In Review" className="whitespace-nowrap">Returned to queue</StatusBadge> : <ItemBadge state={i.state} />),
    },
    { key: "action", label: "Action", cell: action },
  ];

  return (
    <Section
      title="Fast track"
      hint="A low-risk variant is approved by its owner, the one case where an owner may decide their own work, because a reviewer who is not the owner samples it. An item not sampled in the set time goes back to the queue, and its approval no longer stands."
    >
      <DataList
        id="approvalgov-fast-track"
        rows={env.fastTrack}
        columns={columns}
        text={(i) => `${i.title} ${i.id}`}
        statusOf={stateText}
        statusLabel="states"
        empty={<EmptyState icon={Zap} title="No items on the fast track" hint="This list shows low-risk variants waiting on their owner or a sample check." action={onRaise && { label: "Raise an approval", onClick: onRaise }} />}
      />
      {opened && <ItemSheet env={env} item={opened} onClose={() => setOpenId(null)} />}
    </Section>
  );
}
