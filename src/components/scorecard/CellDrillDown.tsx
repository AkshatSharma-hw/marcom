/**
 * FR-8.3.03. The leaf records behind a cell, any linked test, and what produced
 * the figure. The total comes from `drillDownFor`, which runs the same roll-up
 * over the same leaves as the cell, so the two figures match by construction.
 */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FlaskConical, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  FUNNEL_STAGES,
  canAuthorTiles,
  cellFor,
  currentKpi,
  drillDownFor,
  fmtKpiValue,
  fmtLeafNumerator,
  judgementFromDraft,
  measureOf,
  validateJudgementDraft,
  type CellRef,
  type GovernedKpi,
  type JudgementDraft,
  type JudgementErrors,
  type JudgementFigure,
  type ScorecardCell,
  type ScorecardContext,
  type ScorecardFact,
} from "@/data/enterprise/scorecard";
import { fmtDate } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { canReachPath } from "@/lib/rbac";

import { ConfidenceChip } from "./GovernedKpiTile";
import { ErrorSummary, Field, PickList } from "./ScorecardForm";
import { ScorecardList, type ListColumn } from "./ScorecardList";
import type { ScorecardModel } from "./useScorecard";
import { brandLabel } from "@/data/enterprise/accessUsers";

export interface DrillTarget {
  ref: CellRef;
  rowLabel: string;
}

function JudgementForm({ model, kpi, cell, channelIds, onDone }: {
  model: ScorecardModel;
  kpi: GovernedKpi;
  cell: ScorecardCell;
  channelIds: string[];
  onDone: () => void;
}) {
  const { db, edb, actor, judgements } = model;
  const { ref } = cell;
  const measure = measureOf(kpi.kpiId);
  const stages = FUNNEL_STAGES.filter((s) => measure.stages.includes(s.id) && (ref.dimension !== "stage" || s.id === ref.rowKey));
  const [draft, setDraft] = useState<JudgementDraft>({
    brandId: cell.brandIds[0] ?? "",
    channelId: channelIds[0] ?? "",
    stage: stages[0]?.id ?? "",
    figure: "",
    base: "",
    rationale: "",
  });
  const [errors, setErrors] = useState<JudgementErrors>({});
  const set = (patch: Partial<JudgementDraft>) => setDraft((prev) => ({ ...prev, ...patch }));
  const save = () => {
    const found = validateJudgementDraft(draft, kpi.kpiId, edb);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    judgements.createIn(judgementFromDraft(draft, kpi, ref.periodId, db, actor) as Omit<JudgementFigure, "id">, "SCJ");
    toast.success("Judgement figure added. This cell now carries the Judgement label.");
    onDone();
  };
  return (
    <div className="space-y-3 rounded-md border p-3" data-testid="judgement-form">
      <p className="text-sm font-medium">Add a judgement figure</p>
      <ErrorSummary errors={errors} />
      <div className="grid gap-3 sm:grid-cols-3">
        <PickList label="Brand" value={draft.brandId} onChange={(brandId) => set({ brandId })} error={errors.brandId}
          options={cell.brandIds.map((id) => ({ value: id, label: brandLabel(db.brands, id) }))} />
        <PickList label="Channel" value={draft.channelId} onChange={(channelId) => set({ channelId })} error={errors.channelId}
          options={channelIds.map((id) => ({ value: id, label: db.channels.find((c) => c.id === id)?.name ?? id }))} />
        <PickList label="Stage" value={draft.stage} onChange={(stage) => set({ stage })} error={errors.stage}
          options={stages.map((s) => ({ value: s.id, label: s.label }))} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="judgement-figure" label={measure.kind === "ratio" ? `Figure (${kpi.name})` : measure.numeratorLabel} error={errors.figure}>
          <Input id="judgement-figure" inputMode="decimal" value={draft.figure} onChange={(e) => set({ figure: e.target.value })} />
        </Field>
        {measure.kind === "ratio" && (
          <Field id="judgement-base" label={`Base (${measure.denominatorLabel?.toLowerCase()})`} error={errors.base}>
            <Input id="judgement-base" inputMode="decimal" value={draft.base} onChange={(e) => set({ base: e.target.value })} />
          </Field>
        )}
      </div>
      <Field id="judgement-rationale" label="What the judgement rests on" error={errors.rationale}>
        <Textarea id="judgement-rationale" rows={2} value={draft.rationale} onChange={(e) => set({ rationale: e.target.value })} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onDone}>Cancel</Button>
        <Button size="sm" onClick={save}>Add figure</Button>
      </div>
    </div>
  );
}

export function CellDrillDown({ model, ctx, target, onClose }: {
  model: ScorecardModel;
  ctx: ScorecardContext;
  target: DrillTarget | null;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const close = () => {
    setAdding(false);
    onClose();
  };
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && close()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {target && (
          <DrillBody model={model} ctx={ctx} target={target} adding={adding} setAdding={setAdding} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function DrillBody({ model, ctx, target, adding, setAdding }: {
  model: ScorecardModel;
  ctx: ScorecardContext;
  target: DrillTarget;
  adding: boolean;
  setAdding: (value: boolean) => void;
}) {
  const { db, role } = model;
  const { ref, rowLabel } = target;
  const kpi = currentKpi(ctx.dictionary, ref.kpiId) as GovernedKpi;
  const measure = measureOf(ref.kpiId);
  const cell = useMemo(() => cellFor(ctx, ref), [ctx, ref]);
  const drill = useMemo(() => drillDownFor(ctx, ref), [ctx, ref]);
  const manual = drill.leaves.filter((l): l is JudgementFigure => l.origin === "judgement");
  const channelIds = ref.dimension === "channel" ? [ref.rowKey] : [...new Set(drill.leaves.map((l) => l.channelId))];

  const nameOf = (rows: { id: string; name: string }[], id?: string): string =>
    rows.find((r) => r.id === id)?.name ?? id ?? "";
  const stageLabel = (stage: string): string => FUNNEL_STAGES.find((s) => s.id === stage)?.label ?? stage;
  const campaignName = (leaf: ScorecardFact): string =>
    leaf.campaignId ? nameOf(db.campaigns, leaf.campaignId) : leaf.origin === "judgement" ? "Manual entry" : "Always on";

  const columns: ListColumn<ScorecardFact>[] = [
    { key: "brand", label: "Brand", value: (l) => nameOf(db.brands, l.brandId) },
    { key: "channel", label: "Channel", value: (l) => nameOf(db.channels, l.channelId) },
    { key: "stage", label: "Stage", value: (l) => stageLabel(l.stage) },
    {
      key: "campaign",
      label: "Campaign",
      value: campaignName,
      cell: (l) =>
        l.campaignId && canReachPath(role, `/campaigns/${l.campaignId}`) ? (
          <Link className="text-info hover:underline" to={`/campaigns/${l.campaignId}`}>{campaignName(l)}</Link>
        ) : (
          campaignName(l)
        ),
    },
    { key: "region", label: "Region", value: (l) => nameOf(db.regions, l.regionId), optional: true },
    {
      key: "numerator",
      label: measure.numeratorLabel,
      value: (l) => l.numerator,
      cell: (l) => <span className="tabular-nums">{fmtLeafNumerator(kpi, l.numerator, cell.currency)}</span>,
    },
    ...(measure.denominatorLabel
      ? [{
          key: "denominator",
          label: measure.denominatorLabel,
          value: (l: ScorecardFact) => l.denominator ?? 0,
          cell: (l: ScorecardFact) => <span className="tabular-nums">{(l.denominator ?? 0).toLocaleString(DEFAULT_LOCALE)}</span>,
        }]
      : []),
    { key: "version", label: "KPI version", value: (l) => `v${l.kpiVersion}` },
    { key: "origin", label: "Origin", value: (l) => (l.origin === "judgement" ? "Judgement" : "System"), optional: true },
  ];

  return (
    <>
      <SheetHeader>
        <SheetTitle>{rowLabel}: {kpi.name}</SheetTitle>
        <SheetDescription>
          The records behind this cell. {kpi.source}.
        </SheetDescription>
      </SheetHeader>

      <div className="mt-4 space-y-4">
        <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Cell value</dt>
            <dd className="tabular-nums" data-testid="drill-cell-value">{fmtKpiValue(kpi, cell.value, cell.currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Drill-down total</dt>
            <dd className="tabular-nums" data-testid="drill-total">{fmtKpiValue(kpi, drill.total.value, cell.currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Leaf records</dt>
            <dd className="tabular-nums" data-testid="drill-count">{drill.total.leafCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Status and label</dt>
            <dd className="flex flex-wrap items-center gap-1">
              <StatusBadge status={cell.status} />
              <ConfidenceChip label={cell.confidence} />
            </dd>
          </div>
          {measure.kind === "ratio" && (
            <p className="col-span-full text-xs text-muted-foreground">
              {measure.numeratorLabel} {fmtLeafNumerator(kpi, drill.total.numerator, cell.currency)} over {measure.denominatorLabel?.toLowerCase()}{" "}
              {(drill.total.denominator ?? 0).toLocaleString(DEFAULT_LOCALE)}. The ratio of the sums, not a mean of rates.
            </p>
          )}
        </dl>

        <p className="text-sm text-muted-foreground">{drill.basis}</p>
        {cell.versions.length > 1 && (
          <p className="text-sm text-destructive">These records span KPI versions v{cell.versions.join(", v")}, so read this total with care.</p>
        )}

        {manual.map((leaf) => (
          <p key={leaf.id} className="rounded-md border border-dashed p-3 text-sm">
            <span className="font-medium">Manual figure by {leaf.enteredBy}, {fmtDate(leaf.enteredOn)}.</span> {leaf.rationale}
          </p>
        ))}

        <div className="space-y-1.5">
          <p className="text-sm font-medium">Linked tests</p>
          {drill.tests.length === 0 ? (
            <p className="text-sm text-muted-foreground">No test on this KPI and brand.</p>
          ) : (
            <ul className="space-y-1 text-sm" data-testid="drill-tests">
              {drill.tests.map((test) => (
                <li key={test.id} className="flex flex-wrap items-center gap-2">
                  <FlaskConical className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  {canReachPath(role, "/experiments") ? (
                    <Link className="text-info hover:underline" to={`/experiments?test=${test.id}`}>{test.name}</Link>
                  ) : (
                    test.name
                  )}
                  <span className="text-xs text-muted-foreground">{test.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {adding ? (
          <JudgementForm model={model} kpi={kpi} cell={cell} channelIds={channelIds} onDone={() => setAdding(false)} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {canAuthorTiles(role) && (
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Add judgement figure
              </Button>
            )}
            {canReachPath(role, "/performance") && (
              <Button asChild variant="link" size="sm" className="px-0">
                <Link to="/performance">Campaign detail on the Performance page</Link>
              </Button>
            )}
          </div>
        )}

        <ScorecardList
          listId="leaves"
          rows={drill.leaves}
          columns={columns}
          pageSize={100}
          empty={
            <EmptyState
              icon={FlaskConical}
              title="No records behind this cell"
              hint="Leaf records are the brand, channel, stage and campaign figures behind a cell."
            />
          }
        />
      </div>
    </>
  );
}
