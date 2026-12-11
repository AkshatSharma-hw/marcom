/**
 * Report R05 and R64. The price, pack and SKU change records of one page, newest first:
 * what changed, who raised it and why, why it waits, and who decided. The VP of Brand (or
 * the CMO, for the VP's own) approves or rejects here; everyone else reads where it waits.
 * The marketplace catalogue and the price list both show this list, so a change reads
 * the same wherever it was raised.
 */

import { useState } from "react";
import { History } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { changeSummary, type PriceChange } from "@/data/enterprise/priceChange";
import { fmtDateShort } from "@/lib/format";

const STATUS_TONE: Record<PriceChange["status"], string> = {
  Applied: "On track",
  Waiting: "Pending",
  Approved: "Approved",
  Rejected: "Rejected",
};

export interface PriceChangesListProps {
  id: string;
  changes: readonly PriceChange[];
  personName: (id: string) => string;
  /** Whether the reader's role decides price changes at all. */
  canDecide: boolean;
  /** Why this person may not decide it, or null when they may. */
  refusalFor: (change: PriceChange) => string | null;
  onDecide: (change: PriceChange, decision: "Approved" | "Rejected", note: string) => boolean;
}

export function PriceChangesList({ id, changes, personName, canDecide, refusalFor, onDecide }: PriceChangesListProps) {
  const [deciding, setDeciding] = useState<{ change: PriceChange; decision: "Approved" | "Rejected" } | null>(null);

  const decidedLine = (c: PriceChange) =>
    c.decidedBy ? `${personName(c.decidedBy)}, ${fmtDateShort(c.decidedAt ?? c.raisedAt)}` : c.status === "Applied" ? "Inside the band" : "";
  const columns: Column<PriceChange>[] = [
    { key: "id", label: "Change", cell: (c) => <span className="font-mono text-xs">{c.id}</span>, sort: (c) => c.id, csv: (c) => c.id },
    { key: "what", label: "What changes", cell: (c) => changeSummary(c), sort: (c) => c.sku, csv: (c) => changeSummary(c) },
    { key: "by", label: "Raised by", cell: (c) => `${personName(c.raisedBy)}, ${fmtDateShort(c.raisedAt)}`, sort: (c) => c.raisedAt, csv: (c) => personName(c.raisedBy) },
    { key: "reason", label: "Reason", cell: (c) => <span className="text-xs">{c.reason || "None given"}</span>, csv: (c) => c.reason },
    { key: "waits", label: "Why it needs a decision", cell: (c) => <span className="text-xs text-muted-foreground">{c.waitsBecause ?? "Inside the band and the step"}</span>, csv: (c) => c.waitsBecause ?? "" },
    { key: "status", label: "Status", cell: (c) => <StatusBadge status={STATUS_TONE[c.status]}>{c.status}</StatusBadge>, sort: (c) => c.status, csv: (c) => c.status },
    { key: "decided", label: "Decided by", cell: (c) => <span className="text-xs">{decidedLine(c)}{c.note ? `. ${c.note}` : ""}</span>, csv: (c) => decidedLine(c) },
    {
      key: "actions",
      label: "Actions",
      cell: (c) => {
        if (c.status !== "Waiting") return null;
        if (!canDecide) return <span className="text-xs text-muted-foreground">Waiting on the {c.routedRole}</span>;
        const refusal = refusalFor(c);
        if (refusal) return <span className="text-xs text-muted-foreground">{refusal}</span>;
        return (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => setDeciding({ change: c, decision: "Approved" })}>Approve {c.id}</Button>
            <Button size="sm" variant="outline" onClick={() => setDeciding({ change: c, decision: "Rejected" })}>Reject {c.id}</Button>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <DataList
        id={id}
        rows={[...changes]}
        columns={columns}
        text={(c) => `${c.id} ${changeSummary(c)} ${personName(c.raisedBy)} ${c.reason}`}
        statusOf={(c) => c.status}
        empty={<EmptyState icon={History} title="No price, pack or SKU change yet" hint="Each change is kept here with who raised it, why, and who decided it." />}
      />
      {deciding && (
        <DecisionConfirm
          open
          verb={deciding.decision === "Approved" ? "Approve" : "Reject"}
          object={deciding.change.id}
          reasonRequired={deciding.decision === "Rejected"}
          consequence={deciding.decision === "Approved"
            ? `${changeSummary(deciding.change)} takes effect now. ${personName(deciding.change.raisedBy)} is told.`
            : `${changeSummary(deciding.change)} does not take effect. ${personName(deciding.change.raisedBy)} sees your reason.`}
          onConfirm={(note) => {
            if (onDecide(deciding.change, deciding.decision, note)) setDeciding(null);
          }}
          onCancel={() => setDeciding(null)}
        />
      )}
    </>
  );
}
