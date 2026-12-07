/**
 * WF-005, FIN-004 and PROG-002. A pool allocation is decided the same way on /programs and on
 * /finance, where it stands in the one ledger beside the line moves: the CFO approves, sends
 * it back with a note (XC-015) or rejects it, each through the shared confirm (XC-004), and
 * the proposer hears the decision. The rules are in src/data/enterprise/programs.ts.
 */

import { useState } from "react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { routablePeople } from "@/data/enterprise/access";
import { LOOP_COLLECTIONS, getLoopSeed, type Program, type ProgramDecision } from "@/data/enterprise/loop";
import {
  CFO_ROLE, POOL_COLLECTION, allocationNotices, canDecideGate, cfoHolderName, decideGate, getProgramsSeed,
  type PoolAllocation, type PoolEntry,
} from "@/data/enterprise/programs";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { fmtCurrency } from "@/lib/format";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

type Verdict = "Approved" | "Changes requested" | "Rejected";
const VERB: Record<Verdict, string> = { Approved: "Approve as CFO", "Changes requested": "Request changes", Rejected: "Reject" };

/** The pool, the programs the scaling check reads, and the target's name: one read for both pages. */
export function usePoolLedger() {
  const loop = getLoopSeed();
  const db = useLiveDB();
  const programs = useHeldCollection<Program>(LOOP_COLLECTIONS.programs, loop.programs);
  const decisions = useHeldCollection<ProgramDecision>(LOOP_COLLECTIONS.decisions, loop.decisions);
  const pool = useHeldCollection<PoolEntry>(POOL_COLLECTION, getProgramsSeed().pool);
  const brandName = (id: string) => brandLabel(db.brands, id);
  const targetLabel = (a: PoolAllocation): string =>
    a.target === "Test reserve"
      ? `Test reserve, ${brandName(a.targetBrandId)}`
      : programs.records.find((p) => p.id === a.targetProgramId)?.name ?? a.targetProgramId ?? "";
  return { programs, decisions, pool, brandName, targetLabel };
}

export function PoolGateActions({ allocation, actorId, onResubmit }: { allocation: PoolAllocation; actorId: string; onResubmit?: () => void }) {
  const { role } = useRole();
  const ledger = usePoolLedger();
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = routablePeople();
  const [confirming, setConfirming] = useState<Verdict | null>(null);
  const personName = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const target = ledger.targetLabel(allocation);

  const decide = (verdict: Verdict, note: string) => {
    const result = decideGate(allocation, "CFO", verdict, {
      role, actorId, note, programs: ledger.programs.records, decisions: ledger.decisions.records,
    });
    if (result.ok === false) return void toast.error(result.error);
    ledger.pool.updateIn(allocation.id, result.patch);
    const decided = { ...allocation, ...result.patch } as PoolAllocation;
    for (const n of allocationNotices(decided, "decided", {
      people, actorId, target, brandName: ledger.brandName, limit: getProgramsSeed().approvalLimit,
      existingIds: new Set(notifications.records.map((x) => x.id)), at: DEMO_NOW_ISO,
    })) notifications.createIn(n);
    if (decided.status === "Approved") toast.success(`${fmtCurrency(allocation.amount)} moved to ${target}`);
    else if (decided.status === "Changes requested") toast.success(`${allocation.id} sent back for changes`);
    else if (decided.status === "Rejected") toast.info("Rejected. The money is back in the pool.");
  };

  if (allocation.status === "Changes requested") {
    return allocation.proposedByStakeholderId === actorId && onResubmit
      ? <Button size="sm" variant="outline" className="h-7" onClick={onResubmit} aria-label={`Resubmit ${allocation.id}`}>Resubmit</Button>
      : <span className="text-xs text-muted-foreground">With {personName(allocation.proposedByStakeholderId)} for changes</span>;
  }
  if (allocation.status !== "In approval") return null;
  const open = allocation.approvals.some((g) => g.status === "Pending" && canDecideGate(role, g.gate));
  if (!open) {
    const who = cfoHolderName(people);
    return <span className="text-xs text-muted-foreground">Waiting on CFO{who ? ` (${who})` : ` (${CFO_ROLE})`}</span>;
  }
  if (allocation.proposedByStakeholderId === actorId) {
    return <span className="text-xs text-muted-foreground">You proposed this, so someone else decides it.</span>;
  }
  return (
    <>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" className="h-7" onClick={() => setConfirming("Approved")} aria-label={`Approve ${allocation.id} as CFO`}>Approve as CFO</Button>
        <Button size="sm" variant="outline" className="h-7" onClick={() => setConfirming("Changes requested")} aria-label={`Request changes on ${allocation.id}`}>Request changes</Button>
        <Button size="sm" variant="outline" className="h-7" onClick={() => setConfirming("Rejected")} aria-label={`Reject ${allocation.id} as CFO`}>Reject</Button>
      </div>
      {confirming && (
        <DecisionConfirm
          open
          verb={VERB[confirming]}
          object={allocation.id}
          title={confirming === "Changes requested" ? `Request changes on ${allocation.id}?` : undefined}
          destructive={confirming === "Rejected"}
          reasonRequired={confirming === "Approved" ? false : undefined}
          consequence={
            confirming === "Approved"
              ? `${fmtCurrency(allocation.amount)} moves from the ${ledger.brandName(allocation.sourceBrandId)} pool to ${target}, and ${personName(allocation.proposedByStakeholderId)} is told.`
              : confirming === "Changes requested"
                ? `Nothing moves. ${personName(allocation.proposedByStakeholderId)} sees your note, edits the allocation and sends it back to you.`
                : `Nothing moves and the money is back in the pool. ${personName(allocation.proposedByStakeholderId)} sees your reason.`
          }
          onConfirm={(note) => {
            const verdict = confirming;
            setConfirming(null);
            decide(verdict, note);
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}
