/** FR-3.2.02. The segment list. Size comes from the rule, and says how it was worked out. */

import { useState } from "react";
import { ChevronRight, Plus, Target, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import type { TargetSegment } from "@/data/enterprise/brandMarket";
import { fmtScore, sizeWarning } from "@/data/enterprise/stp";
import { ruleText } from "@/lib/labels";
import { SegmentDialog } from "./SegmentDialog";
import { SegmentSheet } from "./SegmentSheet";
import { SizeCell } from "./shared";
import type { SegmentRow, StpEnv } from "./useStpEnv";
import { OVERRIDE_BLOCKED } from "@/data/enterprise/accessOwnerScope";

const APPLIES_LABEL: Record<TargetSegment["applies"], string> = { B2B: "B2B", B2C: "B2C", both: "B2B and B2C" };

export function SegmentsTab({ env }: { env: StpEnv }) {
  const [editing, setEditing] = useState<TargetSegment | "new" | null>(null);
  /* The segment open to read. View state only; the row is looked up live. */
  const [readingId, setReadingId] = useState<string | null>(null);
  const reading = env.rows.find((r) => r.id === readingId);

  const columns: Column<SegmentRow>[] = [
    { key: "rank", label: "Rank", right: true, sort: (r) => r.rank, csv: (r) => r.rank, cell: (r) => r.rank },
    {
      key: "name",
      label: "Segment",
      sort: (r) => r.segment.name,
      csv: (r) => r.segment.name,
      cell: (r) => (
        <div className="min-w-48">
          <div className="font-medium">{r.segment.name}</div>
          <div className="text-xs text-muted-foreground">{r.detail?.description}</div>
        </div>
      ),
    },
    { key: "basis", label: "Type", sort: (r) => r.detail?.basis ?? "", csv: (r) => r.detail?.basis ?? "", cell: (r) => r.detail?.basis ?? "Not set" },
    { key: "applies", label: "Model", sort: (r) => r.segment.applies, csv: (r) => APPLIES_LABEL[r.segment.applies], cell: (r) => APPLIES_LABEL[r.segment.applies] },
    { key: "owner", label: "Owner scope", sort: (r) => env.ownerText(r.segment), csv: (r) => env.ownerText(r.segment), cell: (r) => env.ownerText(r.segment) },
    {
      key: "rule",
      label: "Rule",
      csv: (r) => r.segment.rule,
      cell: (r) => <span className="block min-w-48 text-xs text-muted-foreground" title={r.segment.rule}>{ruleText(r.segment.rule)}</span>,
    },
    {
      key: "size",
      label: "Size",
      sort: (r) => r.size.count ?? -1,
      csv: (r) => (r.size.count === null ? "Unknown" : r.size.count),
      cell: (r) => (
        <div className="space-y-0.5">
          <SizeCell size={r.size} />
          {sizeWarning(r.size) && (
            <p className="flex items-center gap-1 text-xs text-warning">
              <TriangleAlert className="h-3 w-3" aria-hidden="true" /> {sizeWarning(r.size)}
            </p>
          )}
        </div>
      ),
    },
    { key: "source", label: "Size source", sort: (r) => r.size.source, csv: (r) => r.size.source, cell: (r) => r.size.source },
    {
      key: "personas",
      label: "Personas",
      csv: (r) => r.segment.personaIds.map(env.personaLabel).join("; "),
      cell: (r) => (r.segment.personaIds.length === 0 ? "None linked" : <div className="min-w-40 text-xs">{r.segment.personaIds.map(env.personaLabel).join(", ")}</div>),
    },
    { key: "score", label: "Score", right: true, sort: (r) => r.score, csv: (r) => fmtScore(r.score), cell: (r) => fmtScore(r.score) },
    { key: "target", label: "Target", sort: (r) => (r.segment.isTarget ? 1 : 0), csv: (r) => (r.segment.isTarget ? "Yes" : "No"), cell: (r) => (r.segment.isTarget ? "Yes" : "No") },
    {
      key: "view",
      label: "View",
      cell: (r) => (
        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" aria-label={`View ${r.segment.name}`} onClick={() => setReadingId(r.id)}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      ),
    },
    {
      key: "open",
      label: "Action",
      cell: (r) =>
        env.canEditSegment(r.segment) ? (
          <Button size="sm" variant="ghost" aria-label={`Edit ${r.segment.name}`} onClick={() => setEditing(r.segment)}>Edit</Button>
        ) : env.overrideBlocked(r.segment) ? (
          <span className="text-xs text-muted-foreground">{OVERRIDE_BLOCKED}</span>
        ) : null,
    },
  ];

  const add = env.canAdd ? { label: "New segment", onClick: () => setEditing("new") } : undefined;

  return (
    <div className="space-y-3">
      <SectionHeading
        icon={<Target />}
        title="Segments in scope"
        summary={`${env.rows.length} ranked · ${env.rows.filter((r) => r.segment.isTarget).length} chosen as targets · ${env.rows.filter((r) => r.size.source === "Computed").length} sized from live profiles`}
      />
      <p className="text-xs text-muted-foreground">
        Sizes are computed from live M2.2 profiles where the rule is machine-readable, and fall back to the seeded population where it is not.
        Segments carry no region, so the region filter does not narrow this list.
      </p>
      <DataList
        id="stp-segments"
        rows={env.rows}
        columns={columns}
        text={(r) => `${r.segment.name} ${r.detail?.description ?? ""} ${r.segment.rule}`}
        statusOf={(r) => r.detail?.basis ?? "Not set"}
        statusLabel="types"
        defaultHidden={["source", "applies"]}
        empty={<EmptyState icon={Target} title="No segments in this scope" hint="A segment is a rule that defines who a brand could target." action={add} />}
        actions={add && <Button size="sm" onClick={add.onClick}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New segment</Button>}
      />
      {reading && <SegmentSheet env={env} row={reading} onClose={() => setReadingId(null)} />}
      {editing && (
        <SegmentDialog
          key={editing === "new" ? "new" : editing.id}
          env={env}
          segment={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
