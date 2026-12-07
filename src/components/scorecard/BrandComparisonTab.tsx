/**
 * SC-13. Brands side by side on one KPI version. The comparison is pinned to a
 * version, and `brandComparison` leaves out any brand with figures on another,
 * so a mixed comparison cannot be drawn. The brand left out is named on screen.
 */

import { shownCurrency } from "@/lib/money";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { BAR_LABEL } from "@/components/platform/chartKit";
import { ArrowDown, ArrowUp, Scale, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CURRENT_PERIOD_ID,
  ENTERPRISE_CURRENCY,
  LAGGING_KPI_ID,
  SCORECARD_PERIODS,
  brandComparison,
  comparableKpis,
  currentKpi,
  fmtKpiValue,
  usesOneVersion,
} from "@/data/enterprise/scorecard";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { plural } from "@/lib/format";

import { CellDrillDown, type DrillTarget } from "./CellDrillDown";
import { ConfidenceChip, KpiHover, TrendMark } from "./GovernedKpiTile";
import { PickList } from "./ScorecardForm";
import { CheckMenu } from "./ScorecardList";
import type { ScorecardModel } from "./useScorecard";
import { brandLabel } from "@/data/enterprise/accessUsers";

const AUTO = "auto";

export function BrandComparisonTab({ model, onOpenScorecard }: { model: ScorecardModel; onOpenScorecard: () => void }) {
  const { db, ctx, access } = model;
  const [periodId, setPeriodId] = useState(CURRENT_PERIOD_ID);
  const [chosenKpiId, setChosenKpiId] = useState(LAGGING_KPI_ID);
  const [pinned, setPinned] = useState(AUTO);
  const [hiddenBrandIds, setHiddenBrandIds] = useState<string[]>([]);
  const [valueSort, setValueSort] = useState<"asc" | "desc" | null>(null);
  const [drill, setDrill] = useState<DrillTarget | null>(null);

  const kpis = useMemo(() => comparableKpis(ctx, periodId), [ctx, periodId]);
  const kpi = kpis.find((k) => k.kpiId === chosenKpiId) ?? kpis[0];
  const brandName = (id: string): string => brandLabel(db.brands, id);
  const allBrandIds = useMemo(() => {
    const ids = new Set(ctx.facts.filter((f) => f.kpiId === kpi?.kpiId).map((f) => f.brandId));
    return db.brands.filter((b) => ids.has(b.id)).map((b) => b.id);
  }, [ctx.facts, db.brands, kpi]);
  const brandIds = allBrandIds.filter((id) => !hiddenBrandIds.includes(id));

  const comparison = useMemo(
    () => (kpi ? brandComparison(ctx, kpi.kpiId, periodId, brandIds, pinned === AUTO ? undefined : Number(pinned)) : null),
    // brandIds is rebuilt each render, so its content is the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx, kpi, periodId, brandIds.join(","), pinned],
  );

  if (access.kind === "agency" || !kpi || !comparison) {
    return (
      <EmptyState
        icon={Scale}
        title="Brand comparison needs two brands in your scope"
        hint="It sets brands side by side on one KPI version, so it opens when your view covers more than one brand."
        action={{ label: "Open the scorecard", onClick: onOpenScorecard }}
      />
    );
  }

  const fmt = (value: number | null): string => fmtKpiValue(kpi, value, ENTERPRISE_CURRENCY);
  const current = currentKpi(ctx.dictionary, kpi.kpiId);
  const sign = valueSort === "asc" ? 1 : -1;
  const shown = valueSort
    ? [...comparison.shown].sort((a, b) => sign * ((a.value ?? 0) - (b.value ?? 0)))
    : comparison.shown;
  /* A brand with no target simply draws no target bar; nothing stands in for it. */
  const chart = shown.map((cell) => ({ brand: brandName(cell.ref.rowKey), value: cell.value ?? 0, target: cell.target ?? undefined }));
  const targeted = shown.filter((cell) => cell.target !== null).length;
  const periodText = SCORECARD_PERIODS.find((p) => p.id === periodId)?.label ?? "";
  const exportRows = () =>
    shown.map((cell) => ({
      Brand: brandName(cell.ref.rowKey),
      KPI: kpi.name,
      "KPI version": `v${comparison.version}`,
      Value: fmt(cell.value),
      Target: cell.target === null ? "" : fmt(cell.target),
      Status: cell.status,
      Confidence: cell.confidence ?? "",
    }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <PickList compact label="KPI" value={kpi.kpiId} onChange={(id) => { setChosenKpiId(id); setPinned(AUTO); }} options={kpis.map((k) => ({ value: k.kpiId, label: k.name }))} />
        <PickList compact label="Period" value={periodId} onChange={setPeriodId} options={SCORECARD_PERIODS.map((p) => ({ value: p.id, label: p.label }))} />
        <PickList
          compact
          label="KPI version"
          value={pinned === AUTO ? String(comparison.version) : pinned}
          onChange={setPinned}
          options={comparison.versionsFound.map((v) => ({ value: String(v), label: `Compare on v${v}` }))}
        />
        <CheckMenu
          label="Brands"
          items={allBrandIds.map((id) => ({ value: id, label: brandName(id) }))}
          selected={brandIds}
          onToggle={(id, on) => setHiddenBrandIds((prev) => (on ? prev.filter((b) => b !== id) : [...prev, id]))}
        />
        <ExportButton className="ml-auto" filename="scorecard-brand-comparison.csv" rows={exportRows} disabled={comparison.shown.length === 0} />
      </div>

      {comparison.excluded.length > 0 && (
        <div role="alert" data-testid="version-flag" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Mixed KPI versions. {comparison.excluded.map((e) => `${brandName(e.brandId)} is on v${e.versions.join(", v")}`).join("; ")}.{" "}
            {comparison.excluded.length === 1 ? "That brand is" : "Those brands are"} left out, so every brand shown is on v{comparison.version}.
          </p>
        </div>
      )}
      {current && comparison.version !== null && current.version !== comparison.version && (
        <p className="text-xs text-muted-foreground">The dictionary is on v{current.version}. These figures are on v{comparison.version} until they are restated.</p>
      )}

      <ChartCard
        title={
          <KpiHover name={kpi.name} definition={kpi.definition} formula={kpi.formula} version={kpi.version}>
            <span>{kpi.name} by brand, all on v{comparison.version}</span>
          </KpiHover>
        }
        basis={`Each brand's figure for ${periodText}, beside its target where it has one. ${targeted} of ${plural(shown.length, "brand")} shown ${targeted === 1 ? "has" : "have"} a target.`}
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m8.3-kpi-results" />
            <CountChip>{plural(shown.length, "brand")}</CountChip>
          </span>
        }
        legend={[
          { label: "Figure for the period", colour: CHART_PRIMARY },
          ...(targeted > 0 ? [{ label: "Target for the period", colour: CHART_MUTED }] : []),
        ]}
      >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 18, right: 8, bottom: 0, left: 8 }} barGap={4}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="brand" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: CHART_MUTED }} />
                <YAxis tickLine={false} axisLine={false} width={72} tick={{ fontSize: 11, fill: CHART_MUTED }} tickFormatter={(value: number) => fmt(value)} />
                <Tooltip cursor={{ fillOpacity: 0.06 }} formatter={(value: number, name: string) => [fmt(value), name === "target" ? "Target" : kpi.name]} />
                <Bar dataKey="value" fill={CHART_PRIMARY} barSize={36} radius={[6, 6, 0, 0]} isAnimationActive={false}>
                  <LabelList dataKey="value" position="top" formatter={(value: number) => fmt(value)} {...BAR_LABEL} />
                </Bar>
                {targeted > 0 && (
                  <Bar dataKey="target" fill={CHART_MUTED} fillOpacity={0.35} barSize={12} radius={[6, 6, 0, 0]} isAnimationActive={false} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
      </ChartCard>
          <div className="overflow-x-auto rounded-md border">
            <Table data-testid="comparison-table" data-one-version={usesOneVersion(comparison)}>
              <TableHeader>
                <TableRow>
                  <TableHead>Brand</TableHead>
                  <TableHead aria-sort={valueSort ? (valueSort === "asc" ? "ascending" : "descending") : undefined}>
                    <button type="button" className="inline-flex items-center gap-1" onClick={() => setValueSort(valueSort === "desc" ? "asc" : "desc")}>
                      Value ({shownCurrency(ENTERPRISE_CURRENCY)} where money)
                      {valueSort && (valueSort === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
                    </button>
                  </TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Trend</TableHead>
                  <TableHead>Confidence</TableHead>
                  <TableHead>KPI version</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((cell) => (
                  <TableRow key={cell.ref.rowKey}>
                    <TableCell className="font-medium">{brandName(cell.ref.rowKey)}</TableCell>
                    <TableCell className="tabular-nums">
                      <button
                        type="button"
                        className="text-info underline-offset-2 hover:underline"
                        aria-label={`${brandName(cell.ref.rowKey)}: ${fmt(cell.value)}. Open the records behind it.`}
                        onClick={() => setDrill({ ref: cell.ref, rowLabel: brandName(cell.ref.rowKey) })}
                      >
                        {fmt(cell.value)}
                      </button>
                    </TableCell>
                    <TableCell className="tabular-nums">{cell.target === null ? "No target" : fmt(cell.target)}</TableCell>
                    <TableCell><StatusBadge status={cell.status} /></TableCell>
                    <TableCell><TrendMark trend={cell.trend} /></TableCell>
                    <TableCell><ConfidenceChip label={cell.confidence} /></TableCell>
                    <TableCell>v{cell.versions.join(", v")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

      <CellDrillDown model={model} ctx={ctx} target={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
