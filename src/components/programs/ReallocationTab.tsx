/** FR-9.2.04. The central pool: stops feed it, and allocations leave it through approval. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Landmark, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  allocationFromDraft, allocationNotices, approvalsRequired, moveApprovalNote, draftFromAllocation,
  emptyAllocationDraft, nextMoveId, poolBalances, poolLimitNote, poolTotals, relatedAllocationTotal, resubmitAllocation, scalingPrograms, stopRecordFor, targetBrandOf,
  testReserveAllocated, validateAllocationDraft,
  type AllocationDraft, type AllocationTarget, type DraftErrors, type LedgerKind, type PoolAllocation, type PoolApproval,
  type PoolGate, type PoolRelease,
} from "@/data/enterprise/programs";
import { FINANCE_COLLECTIONS, getFinanceSeed, type BudgetLine, type BudgetMove } from "@/data/enterprise/finance";
import { visibleBrandIds } from "@/data/enterprise/channels";
import { useHeldCollection } from "@/data/useLiveDB";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { PoolGateActions } from "./PoolGateActions";
import { fmtCurrency, fmtDateShort, plural } from "@/lib/format";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import type { Notification } from "@/data/types";
import { useCollection } from "@/store/DataStore";
import { DataList, type Column } from "./DataList";
import { DefinedTile, ErrorSummary, Field, PickList } from "./shared";
import type { ProgramsEnv } from "./useProgramsEnv";

const GATE_LABEL: Record<PoolGate, string> = { CFO: "CFO approval", Enterprise: "Enterprise approval" };
const GATE_WHY: Record<PoolGate, string> = { CFO: "above the limit, or between brands", Enterprise: "moves between brands" };
/* PROG-002: one ledger, one wording: an approved allocation reads "Applied", as a move does. */
const LEDGER_STATUS: Record<string, string> = { "In approval": "In approval", Approved: "Applied", Applied: "Applied", Rejected: "Rejected", "Changes requested": "Changes requested" };
const LEDGER_TONE: Record<string, string> = { "In approval": "In approval", Applied: "Completed", Rejected: "Rejected", "Changes requested": "Changes Requested" };

/** FIN-004 and PROG-002: a line move or a pool allocation, read as one ledger row. */
interface LedgerRow {
  id: string;
  kind: LedgerKind;
  proposedOn: string;
  sourceBrandId: string;
  targetBrandId: string;
  from: string;
  to: string;
  amount: number;
  reason: string;
  status: string;
  approvals: Pick<PoolApproval, "gate" | "status">[];
  decisionNote?: string;
  decidedByStakeholderId?: string;
  allocation?: PoolAllocation;
}

/** The finance line moves, read here so both pages list the same records. */
function useLineMoves() {
  const seed = getFinanceSeed();
  const moves = useHeldCollection<BudgetMove>(FINANCE_COLLECTIONS.moves, seed.moves);
  const lines = useHeldCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, seed.lines);
  return { moves: moves.records, lineName: (id: string) => lines.records.find((l) => l.id === id)?.name ?? id };
}

function targetLabel(env: ProgramsEnv, entry: PoolAllocation): string {
  if (entry.target === "Test reserve") return `Test reserve, ${env.brandName(entry.targetBrandId)}`;
  return env.programName(entry.targetProgramId ?? "");
}

/** WF-005: the CFO hears of an allocation waiting on them, and the proposer of the decision. */
function useAllocationNotices(env: ProgramsEnv) {
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const people = routablePeople();
  return (allocation: PoolAllocation, event: "proposed" | "decided") => {
    const list = allocationNotices(allocation, event, {
      people,
      actorId: env.actorId,
      target: targetLabel(env, allocation),
      brandName: env.brandName,
      /* U-62: the live limit, as Budget governance holds it now. */
      limit: env.poolLimit({ sourceBrandId: allocation.sourceBrandId, targetBrandId: allocation.targetBrandId }),
      existingIds: new Set(notifications.records.map((n) => n.id)),
      at: DEMO_NOW_ISO,
    });
    for (const n of list) notifications.createIn(n);
  };
}

function AllocationDialog({ env, allocation, onClose }: { env: ProgramsEnv; allocation?: PoolAllocation; onClose: () => void }) {
  const [draft, setDraft] = useState<AllocationDraft>(() => (allocation ? draftFromAllocation(allocation) : emptyAllocationDraft()));
  const { moves } = useLineMoves();
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<AllocationDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const notify = useAllocationNotices(env);

  const entries = env.pool.records;
  const programs = env.programs.records;
  const inBrandScope = (brandId: string) => !env.scope.brandId || env.scope.brandId === brandId;
  const sources = poolBalances(entries).filter((b) => b.available > 0 && inBrandScope(b.brandId));
  const targets = scalingPrograms(env.scopedPrograms, env.decisions.records);
  /* Report R22: the limit reads this allocation with the related ones of the month. */
  const pair = { sourceBrandId: draft.sourceBrandId, targetBrandId: targetBrandOf(draft, programs) || draft.sourceBrandId };
  /* U-62: checked against the rule's limit as Budget governance holds it now, not the seeded one. */
  const limit = env.poolLimit(pair);
  const related = relatedAllocationTotal(entries, pair, TODAY, allocation?.id);
  const gates = approvalsRequired({ ...pair, amount: (Number(draft.amount) || 0) + related }, limit);

  const save = () => {
    const found = validateAllocationDraft(draft, entries, programs, env.decisions.records);
    setErrors(found);
    if (Object.values(found).some(Boolean) || !env.canAllocate) return;
    if (allocation) {
      /* XC-015: the same record, as edited, routed afresh. */
      const result = resubmitAllocation(allocation, draft, { actorId: env.actorId, limit, programs, entries });
      if (result.ok === false) return void toast.error(result.error);
      env.pool.updateIn(allocation.id, result.patch);
      const resent = { ...allocation, ...result.patch } as PoolAllocation;
      notify(resent, "proposed");
      toast.success(resent.status === "Approved" ? `${allocation.id} applied` : `${allocation.id} resubmitted`);
      onClose();
      return;
    }
    /* FIN-004 and PROG-002: the next number in the one MOV- ledger. */
    const id = nextMoveId([...entries.map((e) => e.id), ...moves.map((m) => m.id)]);
    const record = allocationFromDraft(draft, { id, limit, programs, proposerId: env.actorId, entries });
    env.pool.createIn(record);
    notify(record, "proposed");
    if (record.status === "Approved") toast.success(`${fmtCurrency(record.amount)} allocated`);
    else toast.info("Sent for approval", { description: "The money is held and nothing moves until it is approved." });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{allocation ? `Resubmit ${allocation.id}` : "Allocate from the pool"}</DialogTitle>
          <DialogDescription>
            To a scaling program or the test reserve. Above {fmtCurrency(limit)}, or between brands, it waits for approval.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <PickList
            label="Draw on"
            value={draft.sourceBrandId}
            onChange={(sourceBrandId) => change({ sourceBrandId })}
            options={sources.map((b) => ({ value: b.brandId, label: `${env.brandName(b.brandId)}, ${fmtCurrency(b.available)} available` }))}
            placeholder={sources.length > 0 ? "Choose released money" : "Nothing available in this scope"}
            error={errors.sourceBrandId}
          />
          <PickList
            label="Allocate to"
            value={draft.target}
            onChange={(target) => change({ target: target as AllocationTarget })}
            options={[{ value: "Program", label: "A scaling program" }, { value: "Test reserve", label: "The test reserve" }]}
          />
          {draft.target === "Program" ? (
            <PickList
              label="Scaling program"
              value={draft.targetProgramId}
              onChange={(targetProgramId) => change({ targetProgramId })}
              options={targets.map((p) => ({ value: p.id, label: `${p.name}, ${env.brandName(p.brandId)}` }))}
              placeholder={targets.length > 0 ? "Choose a program" : "No scaling program in this scope"}
              error={errors.targetProgramId}
            />
          ) : (
            <PickList
              label="Reserve brand"
              value={draft.reserveBrandId}
              onChange={(reserveBrandId) => change({ reserveBrandId })}
              options={env.db.brands.filter((b) => inBrandScope(b.id)).map((b) => ({ value: b.id, label: b.name }))}
              error={errors.reserveBrandId}
            />
          )}
          <Field id="allocation-amount" label="Amount" error={errors.amount}>
            <Input id="allocation-amount" inputMode="decimal" value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
          </Field>
          <Field id="allocation-reason" label="Reason" error={errors.reason}>
            <Textarea id="allocation-reason" rows={3} value={draft.reason} onChange={(e) => change({ reason: e.target.value })} />
          </Field>
          {draft.sourceBrandId && (
            <p data-testid="allocation-limit" className="text-xs text-muted-foreground">{poolLimitNote(limit, related)}</p>
          )}
          {gates.length > 0 && (
            <p data-testid="allocation-gates" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
              Needs {gates.map((g) => `${g === "CFO" ? GATE_LABEL[g] : GATE_LABEL[g].toLowerCase()} (${GATE_WHY[g]})`).join(" and ")}. It cannot take effect until then.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{allocation ? "Resubmit" : gates.length > 0 ? "Send for approval" : "Save allocation"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReallocationTab({ env }: { env: ProgramsEnv }) {
  const [allocating, setAllocating] = useState(false);
  const [resubmitting, setResubmitting] = useState<PoolAllocation | null>(null);
  const lineMoves = useLineMoves();

  const brandId = env.scope.brandId;
  const totals = poolTotals(poolBalances(env.pool.records).filter((b) => !brandId || b.brandId === brandId));
  const releases = env.scopedPool.filter((e): e is PoolRelease => e.kind === "Release");
  const allocations = env.scopedPool.filter((e): e is PoolAllocation => e.kind === "Allocation");
  /* FIN-004 and PROG-002: the line moves /finance holds stand in the same ledger, on the brands this reader sees. */
  const seen = visibleBrandIds(env.role, env.me?.brandIds ?? [], env.db.brands);
  const inBrandScope = (id: string) => (!brandId || id === brandId) && seen.includes(id);
  const ledger: LedgerRow[] = [
    ...allocations.map((a): LedgerRow => ({
      id: a.id, kind: "Pool allocation", proposedOn: a.proposedOn, sourceBrandId: a.sourceBrandId, targetBrandId: a.targetBrandId,
      from: `Pool, ${env.brandName(a.sourceBrandId)}`, to: targetLabel(env, a), amount: a.amount, reason: a.reason,
      status: LEDGER_STATUS[a.status], approvals: a.approvals, decisionNote: a.decisionNote, decidedByStakeholderId: a.decidedByStakeholderId, allocation: a,
    })),
    ...lineMoves.moves
      .filter((m) => inBrandScope(m.sourceBrandId) && inBrandScope(m.targetBrandId))
      .map((m): LedgerRow => ({
        id: m.id, kind: "Line move", proposedOn: m.proposedOn, sourceBrandId: m.sourceBrandId, targetBrandId: m.targetBrandId,
        from: `${lineMoves.lineName(m.sourceLineId)}, ${env.brandName(m.sourceBrandId)}`, to: `${lineMoves.lineName(m.targetLineId)}, ${env.brandName(m.targetBrandId)}`,
        amount: m.amount, reason: m.reason, status: LEDGER_STATUS[m.status], approvals: m.approvals,
        decisionNote: m.decisionNote, decidedByStakeholderId: m.decidedByStakeholderId,
      })),
  ].sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE));

  const allocationColumns: Column<LedgerRow>[] = [
    { key: "id", label: "Move", sort: (a) => a.id, csv: (a) => a.id, cell: (a) => <span className="font-mono text-xs">{a.id}</span> },
    { key: "type", label: "Type", sort: (a) => a.kind, csv: (a) => a.kind, cell: (a) => <span className="whitespace-nowrap text-xs">{a.kind}</span> },
    { key: "proposed", label: "Proposed", sort: (a) => a.proposedOn, csv: (a) => a.proposedOn, cell: (a) => <span className="whitespace-nowrap">{fmtDateShort(a.proposedOn)}</span> },
    { key: "from", label: "From", sort: (a) => a.from, csv: (a) => a.from, cell: (a) => <span className="block min-w-32">{a.from}</span> },
    { key: "to", label: "To", sort: (a) => a.to, csv: (a) => a.to, cell: (a) => <span className="block min-w-40">{a.to}</span> },
    { key: "amount", label: "Amount", right: true, money: HELD_CURRENCY, sort: (a) => a.amount, csv: (a) => a.amount, cell: (a) => fmtCurrency(a.amount) },
    { key: "reason", label: "Reason", csv: (a) => a.reason, cell: (a) => <span className="line-clamp-2 min-w-48 text-xs">{a.reason}</span> },
    {
      key: "approvals",
      label: "Approvals",
      csv: (a) => a.approvals.map((g) => `${g.gate}: ${g.status}`).join("; "),
      cell: (a) =>
        a.approvals.length === 0 ? (
          <span className="text-xs text-muted-foreground">None needed</span>
        ) : (
          <div className="flex flex-col gap-1">
            {a.approvals.map((g) => (
              <span key={g.gate} className="whitespace-nowrap text-xs">{GATE_LABEL[g.gate]}: {g.status}</span>
            ))}
          </div>
        ),
    },
    {
      key: "status",
      label: "Status",
      sort: (a) => a.status,
      csv: (a) => (a.decisionNote ? `${a.status}: ${a.decisionNote}` : a.status),
      cell: (a) => (
        <span className="block min-w-40">
          <StatusBadge status={LEDGER_TONE[a.status] ?? a.status}>{a.status}</StatusBadge>
          {a.decisionNote && (
            <span className="mt-1 block max-w-56 text-xs text-muted-foreground" data-testid="ledger-decision-note">
              {a.status === "Rejected" ? "Rejected" : "Changes requested"} by {env.personName(a.decidedByStakeholderId ?? "")}: {a.decisionNote}
            </span>
          )}
          <span className="mt-1 block">
            {a.allocation ? (
              <PoolGateActions allocation={a.allocation} actorId={env.actorId} onResubmit={() => setResubmitting(a.allocation ?? null)} />
            ) : a.status === "In approval" || a.status === "Changes requested" ? (
              <Link className="text-xs text-info underline" to="/finance?tab=reallocation">Decided on Budget governance</Link>
            ) : null}
          </span>
        </span>
      ),
    },
  ];

  /* FIN-010: a cancelled campaign's release sits beside the stops, named by its campaign. */
  const sourceName = (r: PoolRelease): string =>
    r.campaignId ? `Cancelled campaign: ${env.db.campaigns.find((c) => c.id === r.campaignId)?.name ?? r.campaignId}` : env.programName(r.programId);
  const releaseColumns: Column<PoolRelease>[] = [
    { key: "date", label: "Released", sort: (r) => r.recordedOn, csv: (r) => r.recordedOn, cell: (r) => <span className="whitespace-nowrap">{fmtDateShort(r.recordedOn)}</span> },
    { key: "program", label: "Stopped program", sort: sourceName, csv: sourceName, cell: sourceName },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.sourceBrandId), csv: (r) => env.brandName(r.sourceBrandId), cell: (r) => env.brandName(r.sourceBrandId) },
    { key: "amount", label: "Amount", right: true, money: HELD_CURRENCY, sort: (r) => r.amount, csv: (r) => r.amount, cell: (r) => fmtCurrency(r.amount) },
    {
      key: "decision", label: "Decision", csv: (r) => r.decisionId || (r.lineId ?? ""),
      cell: (r) => r.lineId
        ? <Link className="text-info underline" to="/finance?tab=structure">{r.lineId}</Link>
        : <Link className="text-info underline" to="/programs?tab=history">{r.decisionId}</Link>,
    },
    {
      key: "record",
      label: "Stop record",
      csv: (r) => (r.campaignId ? "" : stopRecordFor({ id: r.decisionId }, env.stopRecords.records)?.id ?? ""),
      cell: (r) => {
        if (r.campaignId) return <span className="text-xs text-muted-foreground">Not a stop</span>;
        const record = stopRecordFor({ id: r.decisionId }, env.stopRecords.records);
        if (!record) return <span className="text-xs text-muted-foreground">Not yet</span>;
        const differs = record.budgetReleased !== r.amount;
        return (
          <span className="text-xs">
            {record.id}
            {differs && <span className="block text-muted-foreground">States {fmtCurrency(record.budgetReleased)}</span>}
          </span>
        );
      },
    },
  ];

  const allocate = (
    <Button size="sm" onClick={() => setAllocating(true)}>
      <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New allocation
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <DefinedTile label="Released by stops" value={fmtCurrency(totals.released)} source="Pool ledger" definition="Budget freed by stop decisions, in the active brand scope." />
        <DefinedTile label="Held for approval" value={fmtCurrency(totals.held)} source="Pool ledger" definition="Money set aside for allocations waiting on an approval. It has not moved." />
        <DefinedTile label="Available" value={fmtCurrency(totals.available)} source="Pool ledger" definition="Released money that is neither allocated nor held." />
        <DefinedTile label="Test reserve top-ups" value={fmtCurrency(testReserveAllocated(env.pool.records, brandId))} source="Pool ledger" definition="Pool money applied to the test reserve." />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span data-testid="move-approval-rule">{moveApprovalNote(env.poolLimit(), env.db.stakeholders)}</span>
      </div>

      <section className="space-y-2">
        <SectionHeading
          icon={<Landmark />}
          title="Moves and pool allocations"
          summary={`${plural(ledger.length, "record")} · ${ledger.filter((a) => a.status === "In approval").length} in approval · the same ledger as Budget governance`}
        />
        <DataList
          id="allocations"
          rows={ledger}
          columns={allocationColumns}
          text={(a) => `${a.id} ${a.kind} ${a.from} ${a.to} ${a.reason}`}
          statusOf={(a) => a.status}
          statusLabel="statuses"
          actions={env.canAllocate ? allocate : undefined}
          empty={
            <EmptyState
              icon={Landmark}
              title="No allocations in this scope"
              hint="Allocations move released budget to scaling programs or the test reserve."
              actionSlot={env.canAllocate ? allocate : undefined}
            />
          }
        />
      </section>

      <section className="space-y-2">
        <SectionHeading
          icon={<Landmark />}
          title="Releases into the pool"
          summary={plural(releases.length, "release")}
        />
        <DataList
          id="releases"
          rows={releases}
          columns={releaseColumns}
          text={(r) => `${env.programName(r.programId)} ${env.brandName(r.sourceBrandId)} ${r.decisionId}`}
          empty={<EmptyState icon={Landmark} title="Nothing has been released in this scope" hint="A stop decision releases its unspent budget here." />}
        />
      </section>

      {allocating && <AllocationDialog env={env} onClose={() => setAllocating(false)} />}
      {resubmitting && <AllocationDialog env={env} allocation={resubmitting} onClose={() => setResubmitting(null)} />}
    </div>
  );
}
