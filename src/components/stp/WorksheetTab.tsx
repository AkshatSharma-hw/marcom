/** FR-3.2.03. The STP worksheet: segmentation output, target selection and the map. */

import { useState } from "react";
import { Target } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import type { TargetSegment } from "@/data/enterprise/brandMarket";
import {
  MAX_TARGETS, MIN_TARGETS, fmtScore, latestTargetApproval, targetApprovalBlockers, targetApprovalState,
  targetCountNote, targetToggleBlock, type TargetApprovalState,
} from "@/data/enterprise/stp";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort } from "@/lib/format";
import { PositioningMapCard } from "./PositioningMapCard";
import { SizeCell } from "./shared";
import type { SegmentRow, StpEnv } from "./useStpEnv";

/* Both unfinished states wait on the CMO, so both are amber. */
const APPROVAL_TONE: Record<TargetApprovalState, string> = {
  "Not approved": "In approval",
  Approved: "Approved",
  "Changed since approval": "In approval",
};

function OutputPart({ env, onOpenTab }: { env: StpEnv; onOpenTab: (tab: string) => void }) {
  const columns: Column<SegmentRow>[] = [
    { key: "rank", label: "Rank", right: true, sort: (r) => r.rank, csv: (r) => r.rank, cell: (r) => r.rank },
    { key: "name", label: "Segment", sort: (r) => r.segment.name, csv: (r) => r.segment.name, cell: (r) => r.segment.name },
    { key: "basis", label: "Type", sort: (r) => r.detail?.basis ?? "", csv: (r) => r.detail?.basis ?? "", cell: (r) => r.detail?.basis ?? "Not set" },
    { key: "owner", label: "Owner scope", sort: (r) => env.ownerText(r.segment), csv: (r) => env.ownerText(r.segment), cell: (r) => env.ownerText(r.segment) },
    { key: "size", label: "Size", sort: (r) => r.size.count ?? -1, csv: (r) => r.size.count ?? "Unknown", cell: (r) => <SizeCell size={r.size} /> },
    { key: "source", label: "Size source", sort: (r) => r.size.source, csv: (r) => r.size.source, cell: (r) => r.size.source },
    { key: "score", label: "Score", right: true, sort: (r) => r.score, csv: (r) => fmtScore(r.score), cell: (r) => fmtScore(r.score) },
  ];
  return (
    <section className="space-y-2" aria-labelledby="stp-part-1">
      <h2 id="stp-part-1" className="text-base font-medium">Part 1: segmentation output</h2>
      <DataList
        id="stp-output"
        rows={env.rows}
        columns={columns}
        text={(r) => r.segment.name}
        statusOf={(r) => r.detail?.basis ?? "Not set"}
        statusLabel="types"
        defaultHidden={["source"]}
        empty={<EmptyState icon={Target} title="No segments in this scope" hint="The output lists every segment by score once one is defined." action={{ label: "Go to segments", onClick: () => onOpenTab("segments") }} />}
      />
    </section>
  );
}

function TargetsPart({ env }: { env: StpEnv }) {
  const [blocked, setBlocked] = useState<string | null>(null);
  const [approvalBlocked, setApprovalBlocked] = useState<string[]>([]);
  const all = env.segments.records;
  const state = targetApprovalState(all, env.approvals.records);
  const latest = latestTargetApproval(env.approvals.records);

  const toggle = (segment: TargetSegment) => {
    const block = targetToggleBlock(all, segment.id, env.scopedSegments.map((s) => s.id));
    setBlocked(block);
    setApprovalBlocked([]);
    if (block) return;
    env.segments.updateIn(segment.id, { isTarget: !segment.isTarget });
  };

  const approve = () => {
    const blockers = targetApprovalBlockers(all);
    setApprovalBlocked(blockers);
    if (blockers.length > 0) return;
    env.approvals.createIn(
      { segmentIds: all.filter((s) => s.isTarget).map((s) => s.id), approvedOn: TODAY, approvedByStakeholderId: env.actorId },
      "TAP-",
    );
    toast.success("Targets approved.");
  };

  return (
    <section className="space-y-2" aria-labelledby="stp-part-2">
      <h2 id="stp-part-2" className="text-base font-medium">Part 2: target selection</h2>
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm font-normal" data-testid="target-count">{targetCountNote(all)}</CardTitle>
            <div className="flex items-center gap-2">
              <span data-testid="target-approval"><StatusBadge status={APPROVAL_TONE[state]}>{state}</StatusBadge></span>
              {env.canApproveTargets && state !== "Approved" && <Button size="sm" onClick={approve}>Approve targets</Button>}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Choose {MIN_TARGETS} to {MAX_TARGETS} targets across the portfolio. The limit counts every brand, including those outside this scope.
            {latest && ` Last approved ${fmtDateShort(latest.approvedOn)} by ${env.personName(latest.approvedByStakeholderId)}.`}
            {!env.canApproveTargets && state !== "Approved" && " Waiting for the CMO to approve."}
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {blocked && (
            <p role="alert" data-testid="target-block" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{blocked}</p>
          )}
          {approvalBlocked.length > 0 && (
            <ul role="alert" className="list-disc rounded-md border border-destructive/30 bg-destructive/5 p-2 pl-6 text-xs text-destructive">
              {approvalBlocked.map((text) => <li key={text}>{text}</li>)}
            </ul>
          )}
          <ul className="divide-y rounded-md border">
            {env.rows.map(({ id, segment, rank, size }) => (
              <li key={id} className="flex flex-wrap items-center gap-3 p-2 text-sm">
                <Checkbox
                  id={`target-${id}`}
                  aria-label={`${segment.name} is a target`}
                  checked={segment.isTarget}
                  disabled={!env.canEditSegment(segment)}
                  onCheckedChange={() => toggle(segment)}
                />
                <span className="w-6 text-right tabular-nums text-muted-foreground">{rank}</span>
                <label htmlFor={`target-${id}`} className="min-w-48 flex-1">{segment.name}</label>
                <SizeCell size={size} />
                <span className="text-xs text-muted-foreground">
                  {segment.personaIds.length === 0 ? "No linked persona" : segment.personaIds.map(env.personaLabel).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}

export function WorksheetTab({ env, onOpenTab }: { env: StpEnv; onOpenTab: (tab: string) => void }) {
  return (
    <div className="space-y-6">
      <OutputPart env={env} onOpenTab={onOpenTab} />
      <TargetsPart env={env} />
      <PositioningMapCard env={env} onOpenTab={onOpenTab} />
    </div>
  );
}
