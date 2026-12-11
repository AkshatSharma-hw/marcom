/** FR-X8.04 and SC-14. Moves between lines. A pending move changes no figure anywhere. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { canDecideMoveGate, fmtAmount, decideMoveGate, moveWaitingOn, type BudgetMove } from "@/data/enterprise/finance";
import { moveApprovalNote, type LedgerKind, type PoolAllocation, type PoolGate } from "@/data/enterprise/programs";
import { PoolGateActions } from "@/components/programs/PoolGateActions";
import { usePoolLedger } from "@/components/programs/usePoolLedger";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { fmtDateShort, plural } from "@/lib/format";
import { MoveDialog } from "./MoveDialog";
import { useMoveNotices } from "./useMoveNotices";
import { MoveSheet } from "./MoveSheet";
import { RulesPanel } from "./RulesPanel";
import { GATE_LABEL, MASKED_CSV } from "./labels";
import { GateBadge, Masked, Money, MoveStatusBadge, OpenRowButton } from "./shared";
import type { FinanceEnv } from "./useFinanceEnv";

interface Decision {
  move: BudgetMove;
  gate: PoolGate;
}

/** FIN-004: one ledger. A pool allocation from /programs is a row of type "Pool allocation" beside the line moves. */
type LedgerRow = BudgetMove & { kind: LedgerKind; allocation?: PoolAllocation };

function RejectDialog({ decision, onReject, onClose }: { decision: Decision; onReject: (note: string) => string | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reject move {decision.move.id}</DialogTitle>
          <DialogDescription>The money stays where it is. The proposer sees your reason.</DialogDescription>
        </DialogHeader>
        <Field id="move-reject-note" label="Reason" error={error}>
          <Textarea id="move-reject-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={() => setError(onReject(note) ?? "")}>Reject move</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReallocationTab({ env }: { env: FinanceEnv }) {
  const [proposing, setProposing] = useState(false);
  const [rejecting, setRejecting] = useState<Decision | null>(null);
  /* XC-004: an approval that can move money is confirmed first. */
  const [approving, setApproving] = useState<Decision | null>(null);
  /* XC-015: the CFO sends a move back with a note; its proposer edits and resubmits it. */
  const [returning, setReturning] = useState<Decision | null>(null);
  const [resubmitting, setResubmitting] = useState<BudgetMove | null>(null);
  /* The id, not the move, so the sheet follows a decision made in the grid behind it. */
  const [detailId, setDetailId] = useState<string | null>(null);
  const detail = env.scopedMoves.find((m) => m.id === detailId) ?? null;
  const canPropose = env.visibleBrands.some((id) => env.canPropose(id));
  const notices = useMoveNotices(env);
  const pool = usePoolLedger();
  const allocationRows: LedgerRow[] = pool.pool.records
    .filter((e): e is PoolAllocation => e.kind === "Allocation")
    .filter((a) => (env.visibleBrands.includes(a.sourceBrandId) || env.visibleBrands.includes(a.targetBrandId))
      && (!env.scope.brandId || a.sourceBrandId === env.scope.brandId || a.targetBrandId === env.scope.brandId))
    .map((a) => ({
      id: a.id, kind: "Pool allocation", allocation: a, sourceLineId: "", targetLineId: "", sourceBrandId: a.sourceBrandId, targetBrandId: a.targetBrandId,
      amount: a.amount, reason: a.reason, ruleId: "", status: a.status === "Approved" ? "Applied" : a.status, approvals: a.approvals,
      proposedOn: a.proposedOn, proposedByStakeholderId: a.proposedByStakeholderId, appliedOn: a.appliedOn,
      decisionNote: a.decisionNote, decidedByStakeholderId: a.decidedByStakeholderId,
    }));
  const rows: LedgerRow[] = [
    ...env.scopedMoves.map((m): LedgerRow => ({ ...m, kind: "Line move" })),
    ...allocationRows,
  ].sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE));

  const decide = (decision: Decision, verdict: "Approved" | "Rejected" | "Changes requested", note: string): string | null => {
    const result = decideMoveGate(decision.move, decision.gate, verdict, {
      role: env.role,
      actorId: env.actorId,
      note,
      lines: env.lines,
      moves: env.allMoves,
      sources: env.sources,
      rules: env.rules.records,
    });
    if (result.ok === false) {
      toast.error(result.error);
      return result.error;
    }
    env.moves.updateIn(decision.move.id, result.patch);
    /* WF-005 step 2: the proposer, both lines' owners, the brands' Brand Managers and the Finance Analyst are told. */
    notices.decided({ ...decision.move, ...result.patch });
    if (result.patch.status === "Applied") toast.success(`Move ${decision.move.id} applied`);
    else if (result.patch.status === "Rejected") toast.success(`Move ${decision.move.id} rejected`);
    else if (result.patch.status === "Changes requested") toast.success(`Move ${decision.move.id} sent back for changes`);
    else toast.info("Approved. One more approval to go, and nothing has moved yet.");
    return null;
  };

  /* SC-04: a brand you do not hold stays masked, on screen and in the export. */
  const seen = (brandId: string): boolean => env.visibleBrands.includes(brandId);
  const lineName = (lineId: string, brandId: string): string =>
    seen(brandId) ? `${env.lineById(lineId)?.name ?? lineId}, ${env.brandName(brandId)}` : MASKED_CSV;
  const side = (lineId: string, brandId: string) =>
    seen(brandId) ? <span>{lineName(lineId, brandId)}</span> : <Masked />;
  const ruleName = (id: string): string => env.rules.records.find((r) => r.id === id)?.name ?? id;
  /* A pool allocation reads from the brand's pool to its program or test reserve. */
  const fromName = (m: LedgerRow): string =>
    m.allocation ? (seen(m.sourceBrandId) ? `Pool, ${env.brandName(m.sourceBrandId)}` : MASKED_CSV) : lineName(m.sourceLineId, m.sourceBrandId);
  const toName = (m: LedgerRow): string =>
    m.allocation ? (seen(m.targetBrandId) ? pool.targetLabel(m.allocation) : MASKED_CSV) : lineName(m.targetLineId, m.targetBrandId);
  const cellOf = (text: string) => (text === MASKED_CSV ? <Masked /> : <span>{text}</span>);

  const columns: Column<LedgerRow>[] = [
    { key: "id", label: "Move", sort: (m) => m.id, csv: (m) => m.id, cell: (m) => <span className="font-mono text-xs">{m.id}</span> },
    { key: "type", label: "Type", sort: (m) => m.kind, csv: (m) => m.kind, cell: (m) => <span className="whitespace-nowrap text-xs">{m.kind}</span> },
    { key: "from", label: "From", sort: fromName, csv: fromName, cell: (m) => cellOf(fromName(m)) },
    { key: "to", label: "To", sort: toName, csv: toName, cell: (m) => cellOf(toName(m)) },
    { key: "amount", label: "Amount", right: true, money: HELD_CURRENCY, sort: (m) => m.amount, csv: (m) => m.amount, cell: (m) => <Money held={m.amount} currency={env.currencyOfBrand(m.sourceBrandId)} /> },
    { key: "rule", label: "Rule", sort: (m) => ruleName(m.ruleId), csv: (m) => (m.allocation ? "Pool" : ruleName(m.ruleId)), cell: (m) => (m.allocation ? <span className="text-xs text-muted-foreground">Pool</span> : ruleName(m.ruleId)) },
    { key: "reason", label: "Reason", csv: (m) => m.reason, cell: (m) => <span className="block max-w-64 text-xs">{m.reason}</span> },
    {
      key: "approvals", label: "Approvals",
      csv: (m) => m.approvals.map((a) => `${GATE_LABEL[a.gate]}: ${a.status}`).join("; ") || "None needed",
      cell: (m) => m.approvals.length === 0
        ? <span className="text-xs text-muted-foreground">None needed</span>
        : <div className="flex flex-col items-start gap-1">{m.approvals.map((a) => <GateBadge key={a.gate} gate={a.gate} status={a.status} />)}</div>,
    },
    { key: "on", label: "Proposed", sort: (m) => m.proposedOn, csv: (m) => m.proposedOn, cell: (m) => fmtDateShort(m.proposedOn) },
    {
      key: "status", label: "Status", sort: (m) => m.status,
      csv: (m) => (m.decisionNote ? `${m.status}: ${m.decisionNote}` : m.status),
      cell: (m) => (
        <div className="flex flex-col items-start gap-1">
          <MoveStatusBadge status={m.status} />
          {/* FIN-013: the decider's note stands in the row, with who decided. */}
          {m.decisionNote && (
            <span className="block max-w-56 text-xs text-muted-foreground" data-testid="move-decision-note">
              {m.status === "Rejected" ? "Rejected" : "Changes requested"} by {env.personName(m.decidedByStakeholderId ?? "")}: {m.decisionNote}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "actions", label: "Actions",
      cell: (m) => {
        /* FIN-004: an allocation is decided here as on /programs, through the same rule and confirm. */
        if (m.allocation) return <PoolGateActions allocation={m.allocation} actorId={env.actorId} />;
        if (m.status === "Changes requested") {
          return m.proposedByStakeholderId === env.actorId
            ? <Button size="sm" variant="outline" className="h-7" onClick={() => setResubmitting(m)} aria-label={`Resubmit ${m.id}`}>Resubmit</Button>
            : <span className="text-xs text-muted-foreground">With {env.personName(m.proposedByStakeholderId)} for changes</span>;
        }
        const open = m.status === "In approval"
          ? m.approvals.filter((a) => a.status === "Pending" && canDecideMoveGate(env.role, a.gate))
          : [];
        /* SC-14 and the document: nobody decides a move they proposed. */
        if (m.proposedByStakeholderId === env.actorId && open.length > 0) {
          return <span className="text-xs text-muted-foreground">You proposed this, so someone else decides it.</span>;
        }
        /* FIN-001: a gate this person cannot decide names who it waits on, with no buttons. */
        const waiting = open.length === 0 ? moveWaitingOn(m, env.db.stakeholders) : null;
        if (waiting) return <span className="text-xs text-muted-foreground">{waiting}</span>;
        return (
          <div className="flex flex-col gap-1">
            {open.map(({ gate }) => (
              <div key={gate} className="flex gap-1">
                <Button size="sm" className="h-7" onClick={() => setApproving({ move: m, gate })} aria-label={`Approve ${m.id} as ${gate}`}>
                  {gate === "CFO" ? "Approve as CFO" : "Approve for the enterprise"}
                </Button>
                <Button size="sm" variant="outline" className="h-7" onClick={() => setReturning({ move: m, gate })} aria-label={`Request changes on ${m.id}`}>Request changes</Button>
                <Button size="sm" variant="outline" className="h-7" onClick={() => setRejecting({ move: m, gate })} aria-label={`Reject ${m.id} as ${gate}`}>Reject</Button>
              </div>
            ))}
          </div>
        );
      },
    },
    { key: "open", label: "Details", cell: (m) => (m.allocation ? <Link className="text-xs text-info underline" to="/programs?tab=reallocation">Open the pool</Link> : <OpenRowButton label={`Open details for move ${m.id}`} onClick={() => setDetailId(m.id)} />) },
  ];

  const inApproval = rows.filter((m) => m.status === "In approval").length;

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={<ArrowLeftRight />}
        title="Moves and pool allocations"
        tone={inApproval > 0 ? "warning" : "neutral"}
        summary={`${plural(rows.length, "move")} · ${inApproval} in approval · ${rows.filter((m) => m.status === "Applied").length} applied`}
      />
      <p className="text-xs text-muted-foreground">
        <span data-testid="move-approval-rule">{moveApprovalNote(env.approvalLimit, env.db.stakeholders)}</span>{" "}
        Until then the budgets, allocations and forecast read as if it had not been proposed.
      </p>
      <DataList
        id="finance-moves"
        rows={rows}
        columns={columns}
        text={(m) => `${m.id} ${m.kind} ${fromName(m)} ${toName(m)}`}
        statusOf={(m) => m.status}
        statusLabel="statuses"
        defaultHidden={["reason"]}
        actions={canPropose ? <Button size="sm" onClick={() => setProposing(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Propose move</Button> : undefined}
        empty={
          <EmptyState
            icon={ArrowLeftRight}
            title="No moves in this scope"
            hint="A move takes budget from one approved line to another, under a reallocation rule."
            action={canPropose ? { label: "Propose move", onClick: () => setProposing(true) } : undefined}
          />
        }
      />
      <RulesPanel env={env} />
      {proposing && <MoveDialog env={env} onClose={() => setProposing(false)} />}
      {resubmitting && <MoveDialog env={env} move={resubmitting} onClose={() => setResubmitting(null)} />}
      {returning && (
        <DecisionConfirm
          open
          verb="Request changes"
          object={`on ${returning.move.id}`}
          title={`Request changes on ${returning.move.id}?`}
          consequence={`Nothing moves. ${env.personName(returning.move.proposedByStakeholderId)} sees your note, edits the move and sends it back to you.`}
          onConfirm={(note) => {
            const decision = returning;
            setReturning(null);
            decide(decision, "Changes requested", note);
          }}
          onCancel={() => setReturning(null)}
        />
      )}
      {detail && (
        <MoveSheet
          move={detail}
          rule={env.rules.records.find((r) => r.id === detail.ruleId)}
          currency={env.currencyOfBrand(detail.sourceBrandId)}
          side={side}
          personName={env.personName}
          onClose={() => setDetailId(null)}
        />
      )}
      {approving && (
        <DecisionConfirm
          open
          verb={approving.gate === "CFO" ? "Approve as CFO" : "Approve for the enterprise"}
          object={approving.move.id}
          consequence={`Move ${fmtAmount(approving.move.amount, env.currencyOfBrand(approving.move.sourceBrandId))} from ${lineName(approving.move.sourceLineId, approving.move.sourceBrandId)} to ${lineName(approving.move.targetLineId, approving.move.targetBrandId)}. It applies once every approval it needs is in.`}
          reasonRequired={false}
          onConfirm={(note) => {
            const decision = approving;
            setApproving(null);
            decide(decision, "Approved", note);
          }}
          onCancel={() => setApproving(null)}
        />
      )}
      {rejecting && (
        <RejectDialog
          decision={rejecting}
          onClose={() => setRejecting(null)}
          onReject={(note) => {
            const error = decide(rejecting, "Rejected", note);
            if (!error) setRejecting(null);
            return error;
          }}
        />
      )}
    </div>
  );
}
