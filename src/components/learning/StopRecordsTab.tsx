import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { ChevronRight, CircleStop, Pencil } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  buildStopRecord, canEditStopRecord, canWriteStopRecord, decisionsAwaitingRecord, draftFromStopRecord,
  maskedBudget, stopDraftFor, stopLinkOutcome, visiblePrograms, type StopDraft, type StopErrors,
} from "@/data/enterprise/learning";
import type { StopRecord } from "@/data/enterprise/loop";
import { fmtCurrency, fmtDate } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { LearningList, type Column } from "./LearningList";
import { ErrorSummary, Field, Masked, Pick } from "./shared";
import { StopRecordSheet } from "./StopRecordSheet";
import type { Learning } from "./useLearning";
import { useListView } from "./useListView";

function StopForm({ l, initial, onClose }: { l: Learning; initial: StopDraft; onClose: () => void }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<StopErrors>({});
  const update = (patch: Partial<StopDraft>) => setForm((f) => ({ ...f, ...patch }));
  const program = l.programs.find((p) => p.id === form.programId);
  const decision = l.decisions.find((d) => d.id === form.decisionId);

  const save = () => {
    const result = buildStopRecord(form, l.stopContext);
    if (result.ok === false) return setErrors(result.errors);
    if (form.id) {
      l.stopRecords.updateIn(form.id, result.record);
      toast.success(`Saved ${form.id}`);
    } else {
      toast.success(`Recorded ${l.stopRecords.createIn(result.record, "STP-")}`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Stop record for {program?.name ?? form.programId}</DialogTitle>
          <DialogDescription>
            Belongs to Stop decision {form.decisionId}{decision ? `, made ${fmtDate(decision.decidedOn)}` : ""}. The program cannot close until this is saved.
          </DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <Field id="stop-reason" label="Reason" required error={errors.reason}>
          <Textarea id="stop-reason" rows={3} value={form.reason} onChange={(e) => update({ reason: e.target.value })} />
        </Field>
        <Field id="stop-evidence" label="Evidence" required error={errors.evidence} hint="An in-app link or a short description.">
          <Input id="stop-evidence" value={form.evidence} onChange={(e) => update({ evidence: e.target.value })} />
        </Field>
        <Field id="stop-owner" label="Decision owner" required error={errors.decisionOwnerStakeholderId}>
          <Pick id="stop-owner" value={form.decisionOwnerStakeholderId} onChange={(value) => update({ decisionOwnerStakeholderId: value })} placeholder="Choose the decision owner"
            options={l.db.stakeholders.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))} />
        </Field>
        <Field id="stop-budget" label="Budget released" required error={errors.budgetText}
          hint={program ? `Program budget ${fmtCurrency(program.budget)}. Prefilled with what it has not committed.` : undefined}>
          <Input id="stop-budget" inputMode="decimal" value={form.budgetText} onChange={(e) => update({ budgetText: e.target.value })} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save stop record</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * FR-9.3.03. `programId` is `?program=`. The page keys this tab on it, so the
 * link is read once when it arrives and not again as records change.
 */
export function StopRecordsTab({ l, programId, onSettled }: { l: Learning; programId: string | null; onSettled: () => void }) {
  const list = useListView("stops");
  const [arrival] = useState(() => (programId ? stopLinkOutcome(programId, l.stopContext, l.db, l.access, l.role) : {}));
  const [form, setForm] = useState<StopDraft | null>(arrival.draft ?? null);
  const [notice, setNotice] = useState(arrival.notice ?? null);
  const [openId, setOpenId] = useState<string | null>(null);

  const inView = new Map(visiblePrograms(l.programs, l.access, l.scope, l.db.campaigns).map((p) => [p.id, p]));
  const rows = l.stopRecords.records.filter((r) => inView.has(r.programId));
  const awaiting = decisionsAwaitingRecord(l.decisions, l.stopRecords.records).filter((d) => inView.has(d.programId));
  const writer = canWriteStopRecord(l.role);
  const programName = (r: { programId: string }) => inView.get(r.programId)?.name ?? r.programId;
  const released = rows.reduce((total, r) => total + r.budgetReleased, 0);

  const closeForm = () => {
    setForm(null);
    onSettled();
  };
  const clearNotice = () => {
    setNotice(null);
    onSettled();
  };

  const columns: Column<StopRecord>[] = [
    { key: "id", label: "Record", sort: (r) => r.id, csv: (r) => r.id, cell: (r) => <span className="font-mono text-xs font-medium">{r.id}</span> },
    { key: "program", label: "Program", sort: programName, csv: programName, cell: (r) => <span className="text-sm">{programName(r)}</span> },
    { key: "decision", label: "Stop decision", sort: (r) => r.decisionId, csv: (r) => r.decisionId, cell: (r) => <span className="font-mono text-xs">{r.decisionId}</span> },
    { key: "reason", label: "Reason", csv: (r) => r.reason, cell: (r) => <span className="block max-w-sm text-sm">{r.reason}</span> },
    {
      key: "evidence",
      label: "Evidence",
      csv: (r) => r.evidence,
      cell: (r) => (r.evidence.startsWith("/") && canReachPath(l.role, r.evidence)
        ? <Link to={r.evidence} className="text-sm text-info hover:underline">Open evidence</Link>
        : <span className="text-sm">{r.evidence}</span>),
    },
    { key: "owner", label: "Decision owner", sort: (r) => l.personName(r.decisionOwnerStakeholderId), csv: (r) => l.personName(r.decisionOwnerStakeholderId), cell: (r) => <span className="text-sm">{l.personName(r.decisionOwnerStakeholderId)}</span> },
    {
      key: "budget",
      label: "Budget released",
      right: true,
      money: HELD_CURRENCY,
      /* Sorting a masked column would reveal the order of the hidden values. */
      sort: l.access.budgetVisible ? (r) => r.budgetReleased : undefined,
      csv: (r) => maskedBudget(r.budgetReleased, l.access),
      cell: (r) => (l.access.budgetVisible ? fmtCurrency(r.budgetReleased) : <Masked />),
    },
    { key: "recorded", label: "Recorded", sort: (r) => r.recordedOn, csv: (r) => r.recordedOn, cell: (r) => <span className="whitespace-nowrap text-sm">{fmtDate(r.recordedOn)}</span> },
    {
      key: "edit",
      label: "Actions",
      cell: (r) => {
        if (canEditStopRecord(inView.get(r.programId), l.role)) {
          return <Button size="sm" variant="ghost" className="h-7" aria-label={`Edit ${r.id}`} onClick={() => setForm(draftFromStopRecord(r))}><Pencil className="h-3 w-3" /></Button>;
        }
        return inView.get(r.programId)?.status === "Closed" ? <span className="text-xs text-muted-foreground">Program closed</span> : null;
      },
    },
    {
      key: "open",
      label: "Open",
      right: true,
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open ${r.id}`}
          onClick={() => setOpenId(r.id)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];
  const opened = rows.find((r) => r.id === openId);

  return (
    <div className="space-y-4">
      {notice && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-md border p-3 text-sm">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={clearNotice}>Dismiss</Button>
        </div>
      )}

      {awaiting.length > 0 && (
        <Card>
          <CardHeading
            title="Stop decisions waiting for a record"
            description="Each of these programs was stopped and cannot close until its reason, evidence and released budget are written down."
            right={
              <>
                <CountChip className="shrink-0">{awaiting.length} waiting</CountChip>
              </>
            }
            className="pb-2"
          />
          <CardContent>
            <ul className="space-y-2">
              {awaiting.map((d) => {
                const program = inView.get(d.programId);
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="min-w-0">
                      {program?.name ?? d.programId} <span className="text-xs text-muted-foreground">{d.id}, decided {fmtDate(d.decidedOn)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status="Requested">Cannot close yet</StatusBadge>
                      {writer && program && <Button size="sm" onClick={() => setForm(stopDraftFor(d, program, l.db))}>Write stop record</Button>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        Budget released in this scope: {l.access.budgetVisible ? fmtCurrency(released) : <Masked />}
      </p>

      <LearningList
        list={list}
        rows={rows}
        columns={columns}
        text={(r) => `${r.id} ${programName(r)} ${r.decisionId} ${r.reason} ${r.evidence} ${l.personName(r.decisionOwnerStakeholderId)}`}
        searchLabel="Search stop records"
        empty={
          <EmptyState
            icon={CircleStop}
            title="No stop records in this scope"
            hint="A stop record keeps the reason, evidence, owner and budget released when a program is stopped."
            actionSlot={canReachPath(l.role, "/programs") ? <Button asChild size="sm"><Link to="/programs">Open program review</Link></Button> : undefined}
          />
        }
      />

      {form && <StopForm l={l} initial={form} onClose={closeForm} />}
      {opened && !form && (
        <StopRecordSheet l={l} record={opened} program={inView.get(opened.programId)} onClose={() => setOpenId(null)} />
      )}
    </div>
  );
}
