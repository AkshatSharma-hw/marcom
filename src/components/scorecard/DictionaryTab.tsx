/**
 * FR-8.3.01. One governed definition per KPI. Editing adds a version and
 * supersedes the last one, so history is kept rather than overwritten. The
 * analytics director has no role of their own, so the CMO holds it.
 */

import { useMemo, useState } from "react";
import { BookOpen, Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { KpiFormat, MeasureUnit, ModelApplicability } from "@/data/enterprise";
import { kpiUnitLabel } from "@/data/enterprise";
import {
  canEditDictionary,
  createKpi,
  currentKpis,
  decideKpi,
  dictionaryInScope,
  kpiApprovalBlock,
  pendingKpis,
  submitKpi,
  emptyKpiDraft,
  kpiDraftFrom,
  refreshFeeds,
  reviseKpi,
  validateKpiDraft,
  versionsOf,
  type GovernedKpi,
  type KpiDraft,
  type KpiDraftErrors,
} from "@/data/enterprise/scorecard";
import { fmtDate } from "@/lib/format";
import type { ReviewVerdict } from "@/data/enterprise/orgApproval";

import { ErrorSummary, Field, PickList } from "./ScorecardForm";
import { ScorecardList, type ListColumn } from "./ScorecardList";
import type { ScorecardModel } from "./useScorecard";

const UNITS: MeasureUnit[] = ["account", "individual", "household"];
const FORMATS: { value: KpiFormat; label: string }[] = [
  { value: "count", label: "Count" },
  { value: "currency", label: "Currency" },
  { value: "percent", label: "Percent" },
  { value: "days", label: "Days" },
  { value: "index", label: "Index points" },
];

function KpiDialog({ model, editing, onClose }: { model: ScorecardModel; editing: GovernedKpi | null; onClose: () => void }) {
  const { db, ctx, dictionary, actor, actorId } = model;
  const [draft, setDraft] = useState<KpiDraft>(editing ? kpiDraftFrom(editing) : emptyKpiDraft());
  const [errors, setErrors] = useState<KpiDraftErrors>({});
  const set = (patch: Partial<KpiDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const feeds = refreshFeeds(ctx.dictionary);
  const cadence = feeds.find((f) => f.source === draft.source)?.cadence;

  const save = () => {
    const found = validateKpiDraft(draft, ctx.dictionary, editing ?? undefined);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (editing) {
      const { next, supersede } = reviseKpi(editing, draft, ctx.dictionary, db, actor);
      dictionary.updateIn(editing.id, supersede);
      dictionary.createIn(next);
      toast.success(`${next.name} is now v${next.version}. v${editing.version} is kept in its history.`);
    } else {
      /* Report R40: a new KPI is a draft until the Chief Executive approves it. */
      const created = createKpi(draft, ctx.dictionary, db, actor, undefined, actorId);
      dictionary.createIn(created);
      toast.success(`${created.name} added as a draft`, { description: "Submit it for the Chief Executive's approval. No tile can use it until then." });
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "New KPI"}</DialogTitle>
          <DialogDescription>
            {editing
              ? `Saving creates v${editing.version + 1} and keeps v${editing.version} in the history.`
              : "A KPI has to be in the dictionary before a tile can use it."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="kpi-name" label="Name" error={errors.name}>
            <Input id="kpi-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field id="kpi-definition" label="Definition" error={errors.definition}>
            <Textarea id="kpi-definition" rows={2} value={draft.definition} onChange={(e) => set({ definition: e.target.value })} />
          </Field>
          <Field id="kpi-formula" label="Formula" error={errors.formula}>
            <Input id="kpi-formula" value={draft.formula} onChange={(e) => set({ formula: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              id="kpi-owner"
              label="Owner"
              value={draft.ownerStakeholderId}
              placeholder="Choose an owner"
              onChange={(ownerStakeholderId) => set({ ownerStakeholderId })}
              error={errors.ownerStakeholderId}
              options={db.stakeholders.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))}
            />
            <PickList
              id="kpi-source"
              label="Source"
              value={draft.source}
              placeholder="Choose a source"
              onChange={(source) => set({ source })}
              error={errors.source}
              hint={cadence ? `Refresh schedule: ${cadence}, set by the feed.` : undefined}
              options={feeds.map((f) => ({ value: f.source, label: f.source }))}
            />
          </div>
          {!editing && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <PickList
                  id="kpi-applies"
                  label="Applies to"
                  value={draft.applies}
                  onChange={(value) => set({ applies: value as ModelApplicability })}
                  options={[{ value: "both", label: "B2B and B2C" }, { value: "B2B", label: "B2B" }, { value: "B2C", label: "B2C" }]}
                />
                <PickList id="kpi-format" label="Format" value={draft.format} onChange={(value) => set({ format: value as KpiFormat })} options={FORMATS} />
                <PickList
                  id="kpi-direction"
                  label="Good direction"
                  value={draft.direction}
                  onChange={(value) => set({ direction: value as KpiDraft["direction"] })}
                  options={[{ value: "up", label: "Higher is better" }, { value: "down", label: "Lower is better" }]}
                />
              </div>
              <Field label="Units" error={errors.units}>
                <div className="flex flex-wrap gap-4">
                  {UNITS.map((unit) => (
                    <div key={unit} className="flex items-center gap-2">
                      <Checkbox
                        id={`kpi-unit-${unit}`}
                        checked={draft.units.includes(unit)}
                        onCheckedChange={(on) => set({ units: on ? [...draft.units, unit] : draft.units.filter((u) => u !== unit) })}
                      />
                      <Label htmlFor={`kpi-unit-${unit}`} className="font-normal capitalize">{unit}</Label>
                    </div>
                  ))}
                </div>
              </Field>
            </>
          )}
          <Field id="kpi-note" label={editing ? "Why it changed" : "Note"} error={errors.changeNote}>
            <Input id="kpi-note" value={draft.changeNote} onChange={(e) => set({ changeNote: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{editing ? `Save as v${editing.version + 1}` : "Add KPI"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ rows, kpi, onClose, ownerName }: { rows: readonly GovernedKpi[]; kpi: GovernedKpi; onClose: () => void; ownerName: (row: GovernedKpi) => string }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{kpi.name} versions</DialogTitle>
          <DialogDescription>Every version is kept, so a past figure can still be read against the definition it used.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-2" data-testid="kpi-versions">
          {versionsOf(rows, kpi.kpiId).map((row) => (
            <li key={row.id} className="space-y-1 rounded-md border p-3 text-sm" data-testid="kpi-version">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">v{row.version}</span>
                <StatusBadge status={row.status === "Current" ? "Approved" : "Archived"}>{row.status}</StatusBadge>
                <span className="text-xs text-muted-foreground">From {fmtDate(row.effectiveFrom)}, {row.changedBy}</span>
              </div>
              <p>{row.definition}</p>
              <p className="font-mono text-xs text-muted-foreground">{row.formula}</p>
              <p className="text-xs text-muted-foreground">{ownerName(row)}. {row.source}. {row.changeNote}</p>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

export function DictionaryTab({ model }: { model: ScorecardModel }) {
  const { db, edb, ctx, role, scope } = model;
  const [editing, setEditing] = useState<GovernedKpi | "new" | null>(null);
  const [history, setHistory] = useState<GovernedKpi | null>(null);
  const canEdit = canEditDictionary(role);

  /* Report R40: drafts and KPIs waiting on approval are listed with their state; only Current reaches a tile. */
  const rows = useMemo(
    () => dictionaryInScope([...currentKpis(ctx.dictionary), ...pendingKpis(ctx.dictionary)], scope.brandId, edb),
    [ctx.dictionary, scope.brandId, edb],
  );
  const actorRef = { id: model.actorId, role };
  const [deciding, setDeciding] = useState<{ row: GovernedKpi; verdict: ReviewVerdict } | null>(null);
  const submit = (row: GovernedKpi) => {
    const result = submitKpi(row, model.actorId);
    if (result.ok === false) return void toast.error(result.error);
    model.dictionary.updateIn(row.id, result.patch);
    toast.success(`${row.name} sent to the Chief Executive for approval`);
  };
  const decide = (note: string) => {
    if (!deciding) return;
    const { row, verdict } = deciding;
    setDeciding(null);
    const result = decideKpi(row, verdict, actorRef, note);
    if (result.ok === false) return void toast.error(result.error);
    model.dictionary.updateIn(row.id, result.patch);
    toast.success(verdict === "Approved" ? `${row.name} is now Current` : verdict === "Rejected" ? `${row.name} rejected` : `${row.name} sent back for changes`);
  };
  const ownerName = (row: GovernedKpi): string => db.stakeholders.find((s) => s.id === row.ownerStakeholderId)?.name ?? row.ownerRole;

  const columns: ListColumn<GovernedKpi>[] = [
    { key: "name", label: "Name", value: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: "definition", label: "Definition", value: (r) => r.definition, cell: (r) => <span className="block min-w-56">{r.definition}</span> },
    { key: "formula", label: "Formula", value: (r) => r.formula, cell: (r) => <span className="block min-w-44 font-mono text-xs">{r.formula}</span> },
    { key: "owner", label: "Owner", value: ownerName },
    { key: "source", label: "Source", value: (r) => r.source },
    { key: "refresh", label: "Refresh", value: (r) => r.refresh, cell: (r) => <span className="capitalize">{r.refresh}</span> },
    { key: "version", label: "Version", value: (r) => r.version, cell: (r) => `v${r.version}` },
    {
      key: "state", label: "State", value: (r) => r.status,
      cell: (r) => (
        <span className="inline-flex flex-col gap-1" data-testid="kpi-state">
          <StatusBadge status={r.status === "Current" ? "Approved" : r.status === "Draft" ? "Draft" : "In Approval"}>{r.status}</StatusBadge>
          {r.decisionNote && r.status === "Draft" && <span className="max-w-48 text-xs text-muted-foreground">Sent back: {r.decisionNote}</span>}
        </span>
      ),
    },
    { key: "applies", label: "Model", value: (r) => (r.applies === "both" ? "B2B and B2C" : r.applies), optional: true },
    { key: "unit", label: "Unit", value: (r) => kpiUnitLabel(r), optional: true },
    {
      key: "actions",
      label: "",
      value: () => "",
      cell: (r) => (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label={`History of ${r.name}`} onClick={() => setHistory(r)}>History</Button>
          {canEdit && r.status === "Current" && <Button variant="ghost" size="sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>Edit</Button>}
          {r.status === "Draft" && canEdit && (
            <Button variant="outline" size="sm" aria-label={`Submit ${r.name} for approval`} onClick={() => submit(r)}>Submit for approval</Button>
          )}
          {kpiApprovalBlock(r, actorRef) === null && (
            <>
              <Button variant="outline" size="sm" aria-label={`Approve ${r.name}`} onClick={() => setDeciding({ row: r, verdict: "Approved" })}>Approve</Button>
              <Button variant="ghost" size="sm" aria-label={`Request changes to ${r.name}`} onClick={() => setDeciding({ row: r, verdict: "Changes requested" })}>Request changes</Button>
              <Button variant="ghost" size="sm" aria-label={`Reject ${r.name}`} onClick={() => setDeciding({ row: r, verdict: "Rejected" })}>Reject</Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <ScorecardList
        listId="dictionary"
        rows={rows}
        columns={columns}
        toolbar={
          canEdit ? (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />New KPI
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Read only. The CMO, who holds the analytics director role, adds and edits definitions.</span>
          )
        }
        empty={
          <EmptyState
            icon={BookOpen}
            title="No KPIs in this view"
            hint="The dictionary holds one governed definition for each KPI a tile may use."
            action={canEdit ? { label: "New KPI", onClick: () => setEditing("new") } : undefined}
          />
        }
      />
      {editing && <KpiDialog model={model} editing={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <DecisionConfirm
        open={deciding !== null}
        verb={deciding?.verdict === "Approved" ? "Approve" : deciding?.verdict === "Rejected" ? "Reject" : "Request changes"}
        object={deciding?.row.name ?? ""}
        consequence={deciding?.verdict === "Approved"
          ? "It becomes the Current definition, and tiles can use it."
          : "It stays out of the dictionary's current definitions, and its author reads your reason."}
        onCancel={() => setDeciding(null)}
        onConfirm={decide}
      />
      {history && <HistoryDialog rows={ctx.dictionary} kpi={history} ownerName={ownerName} onClose={() => setHistory(null)} />}
    </div>
  );
}
