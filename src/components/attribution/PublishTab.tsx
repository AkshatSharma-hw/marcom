/** FR-8.1.06. Every number heading for the scorecard, its label, and the gate. */

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CURRENT_PLAN, attributionFigure, currentRun, figureBlockers, figureConfidence, figureFromAdjustment, nextQuarter, runFigures,
  validateAdjustment,
  type AdjustmentDraft, type DraftErrors, type FigureAdjustment, type FigurePublication, type PublishableFigure,
} from "@/data/enterprise/attribution";
import type { ConfidenceLabel } from "@/data/enterprise/loop";
import { unitWord } from "@/data/enterprise/vocabulary";
import { fmtStamp, plural } from "@/lib/format";
import { FigureDetailSheet } from "./FigureDetailSheet";
import { Money, SimulationNote } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

const NONE = "none";

function AdjustmentDialog(props: { env: AttributionEnv; adjustment: FigureAdjustment; onClose: () => void }) {
  const { env, adjustment, onClose } = props;
  const [draft, setDraft] = useState<AdjustmentDraft>({
    title: adjustment.title,
    value: String(adjustment.value),
    label: adjustment.label ?? "",
    rationale: adjustment.rationale,
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const save = () => {
    const found = validateAdjustment(draft, env.boundOf(adjustment.brandId));
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    env.saveAdjustment(draft, adjustment);
    toast.success("Figure saved");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit figure</DialogTitle>
          <DialogDescription>A manual number carries the Judgement label and says what it rests on.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="adjustment-title" label="Figure" error={errors.title}>
            <Input id="adjustment-title" value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
          </Field>
          <Field id="adjustment-value" label={`Value, ${adjustment.currency}`} error={errors.value}>
            <Input id="adjustment-value" inputMode="decimal" value={draft.value} onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))} />
          </Field>
          <PickList
            id="adjustment-label"
            label="Confidence label"
            value={draft.label || NONE}
            onChange={(value) => setDraft((d) => ({ ...d, label: value === NONE ? "" : (value as ConfidenceLabel) }))}
            options={[{ value: NONE, label: "No label" }, { value: "Judgement", label: "Judgement" }]}
          />
          <Field id="adjustment-rationale" label="What it rests on">
            <Textarea id="adjustment-rationale" value={draft.rationale} onChange={(e) => setDraft((d) => ({ ...d, rationale: e.target.value }))} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PublishTab({ env }: { env: AttributionEnv }) {
  const [editing, setEditing] = useState<FigureAdjustment | null>(null);
  const [openFigureId, setOpenFigureId] = useState<string | null>(null);
  const quarter = nextQuarter();

  /* Attribution per brand, two per approved run, then the analysts' own numbers. */
  const figures: PublishableFigure[] = [
    ...env.rollup.rows.map((row) => attributionFigure({
      brandId: row.id, model: row.model, currency: row.currency, periodId: env.periodId, modelKey: row.defaultModel, value: row.value, dictionary: env.dictionary,
    })),
    ...env.visibleSets.flatMap((set) => {
      const run = currentRun(env.runs.records, set.id);
      if (!run) return [];
      return runFigures({
        run,
        setName: set.name,
        model: env.modelOf(set.brandId),
        forecastSales: env.forecastFor(set, CURRENT_PLAN, run)?.plan.sales ?? null,
        quarterLabel: quarter.label,
        dictionary: env.dictionary,
      });
    }),
    ...env.adjustments.records.filter((a) => env.selectedBrandIds.includes(a.brandId)).map((a) => figureFromAdjustment(a, env.boundOf(a.brandId))),
  ];
  const adjustmentOf = (id: string) => env.adjustments.records.find((a) => a.id === id);
  const blockersOf = (figure: PublishableFigure) => figureBlockers(figure, env.publishContext);
  const labelOf = (figure: PublishableFigure) => figureConfidence(figure, env.tests);
  const kpiName = (kpiId: string) => env.dictionary.find((k) => k.kpiId === kpiId && k.status === "Current")?.name ?? "None";

  const publish = (figure: PublishableFigure) => {
    const result = env.publish(figure);
    if (result.ok === false) toast.error(result.blockers[0]?.message ?? "This number cannot be published.");
    else toast.success(`Published with the ${result.record.label} label`);
  };

  const columns: Column<PublishableFigure>[] = [
    { key: "figure", label: "Figure", cell: (r) => <span className="font-medium">{r.title}</span>, sort: (r) => r.title, csv: (r) => r.title },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "kind", label: "Source", cell: (r) => r.kind, sort: (r) => r.kind, csv: (r) => r.kind },
    { key: "value", label: "Value", right: true, money: (r) => r.currency, cell: (r) => (r.value === null ? "None" : <Money value={r.value} currency={r.currency} />), sort: (r) => r.value ?? 0, csv: (r) => r.value ?? "" },
    { key: "unit", label: "Unit", cell: (r) => unitWord(r.unit) || "None", sort: (r) => unitWord(r.unit), csv: (r) => unitWord(r.unit) },
    { key: "period", label: "Period", cell: (r) => r.periodLabel, sort: (r) => r.periodLabel, csv: (r) => r.periodLabel },
    { key: "kpi", label: "Scorecard KPI", cell: (r) => kpiName(r.kpiId), sort: (r) => kpiName(r.kpiId), csv: (r) => kpiName(r.kpiId) },
    { key: "label", label: "Label", cell: (r) => <span data-testid="figure-label"><ConfidenceChip label={labelOf(r)} /></span>, sort: (r) => labelOf(r) ?? "", csv: (r) => labelOf(r) ?? "No label" },
    {
      key: "gate",
      label: "Gate",
      cell: (r) => {
        const blockers = blockersOf(r).filter((b) => b.field !== "role");
        if (blockers.some((b) => b.field === "published")) return <StatusBadge status="Published">On the scorecard</StatusBadge>;
        if (blockers.length === 0) return <StatusBadge status="Completed">Ready</StatusBadge>;
        return <span className="text-xs text-destructive" data-testid="figure-blocked">{blockers.map((b) => b.message).join(" ")}</span>;
      },
      csv: (r) => blockersOf(r).map((b) => b.message).join(" "),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => (
        <span className="flex gap-1">
          {env.canPublish && (
            <Button size="sm" variant="ghost" disabled={blockersOf(r).length > 0} aria-label={`Publish ${r.title}`} onClick={() => publish(r)}>Publish</Button>
          )}
          {env.canPublish && r.kind === "Adjustment" && (
            <Button size="sm" variant="ghost" aria-label={`Edit ${r.title}`} onClick={() => setEditing(adjustmentOf(r.id) ?? null)}>Edit</Button>
          )}
          {/* Report R33: the second person confirms a manual figure before anyone publishes it. */}
          {env.canPublish && r.kind === "Adjustment" && !r.confirmedBy && adjustmentOf(r.id)?.enteredBy !== env.actorId && (
            <Button size="sm" variant="ghost" aria-label={`Confirm ${r.title}`} onClick={() => {
              const adjustment = adjustmentOf(r.id);
              const refused = adjustment ? env.confirmAdjustment(adjustment) : "This figure no longer exists.";
              if (refused) toast.error(refused);
              else toast.success(`${r.title} confirmed`);
            }}>Confirm</Button>
          )}
        </span>
      ),
    },
    {
      key: "open",
      label: "Open",
      right: true,
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open ${r.title}`}
          onClick={() => setOpenFigureId(r.id)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];
  /* Read from the live list each render, so the sheet follows an edit or a publish. */
  const openFigure = figures.find((f) => f.id === openFigureId);

  const published = env.publications.records.filter((p) => env.selectedBrandIds.includes(p.brandId));
  const publishedColumns: Column<FigurePublication>[] = [
    { key: "at", label: "Published", cell: (r) => fmtStamp(r.publishedAt), sort: (r) => r.publishedAt, csv: (r) => r.publishedAt },
    { key: "figure", label: "Figure", cell: (r) => r.title, sort: (r) => r.title, csv: (r) => r.title },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "value", label: "Value", right: true, money: (r) => r.currency, cell: (r) => <Money value={r.value} currency={r.currency} />, sort: (r) => r.value, csv: (r) => r.value },
    { key: "unit", label: "Unit", cell: (r) => unitWord(r.unit), sort: (r) => unitWord(r.unit), csv: (r) => unitWord(r.unit) },
    { key: "label", label: "Label", cell: (r) => <ConfidenceChip label={r.label} />, sort: (r) => r.label, csv: (r) => r.label },
    { key: "by", label: "By", cell: (r) => env.personName(r.publishedBy), sort: (r) => env.personName(r.publishedBy), csv: (r) => env.personName(r.publishedBy) },
  ];

  return (
    <div className="space-y-4">
      <Card data-testid="publish-figures">
        <CardHeading
          title="Figures for the scorecard"
          description="Attribution per brand, two figures per approved model run, and the analysts' own numbers. Open a figure for what it rests on and its history."
          right={
            <>
              {figures.length > 0 && <CountChip className="shrink-0">{plural(figures.length, "figure")}</CountChip>}
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">
            A number with no confidence label cannot be published. Tested and Modelled come from the same rule as a scorecard cell, and a manual number has to carry Judgement.
          </p>
          <DataList
            id="attribution-figures"
            rows={figures}
            columns={columns}
            text={(r) => r.title}
            statusOf={(r) => r.kind}
            statusLabel="sources"
            defaultHidden={["period", "kpi"]}
            empty={<p className="text-sm text-muted-foreground">No figure is ready in this scope. Figures list here once a brand has attribution or a model run.</p>}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeading
          title="Published figures"
          description="What reached the scorecard, as it stood when it was published. A later change to the model leaves these as they were."
          right={
            <>
              {published.length > 0 && <CountChip className="shrink-0">{plural(published.length, "published")}</CountChip>}
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <DataList
            id="attribution-published"
            rows={published}
            columns={publishedColumns}
            text={(r) => r.title}
            empty={<p className="text-sm text-muted-foreground">Nothing is published in this scope yet. Published numbers list here with their label.</p>}
          />
          <SimulationNote>Published numbers keep their label here and appear on the Scorecard.</SimulationNote>
        </CardContent>
      </Card>
      {editing && <AdjustmentDialog env={env} adjustment={editing} onClose={() => setEditing(null)} />}
      {openFigure && (
        <FigureDetailSheet env={env} figure={openFigure} adjustment={adjustmentOf(openFigure.id)} onClose={() => setOpenFigureId(null)} />
      )}
    </div>
  );
}
