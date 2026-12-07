/**
 * FR-8.3.02. Rows are stages, channels or brands; columns are KPIs with targets
 * and status colours. A cell only ever displays what `cellFor` computes from
 * leaves, and clicking one opens the same leaves (FR-8.3.03).
 */

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Gauge, Lock } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { kpiUnitLabel } from "@/data/enterprise";
import {
  CELL_STATE_TEXT,
  CURRENT_PERIOD_ID,
  AGENCY_MASKED_TEXT,
  DIMENSIONS,
  MASKED_TEXT,
  SCORECARD_PERIODS,
  budgetForRow,
  buildMatrix,
  canSeeBudget,
  columnVersions,
  convertedHint,
  factsInView,
  fmtKpiValue,
  matrixCsvRows,
  refreshStateFor,
  sortMatrixRows,
  type GovernedKpi,
  type ScorecardCell,
  type ScorecardContext,
  type ScorecardDimension,
} from "@/data/enterprise/scorecard";
import { ExportButton } from "@/components/marcomm/ExportButton";
import { useBudgetBook } from "@/components/finance/useBudgetBook";
import { brandAllocated, brandCommitted } from "@/data/enterprise/budgetBook";
import { fmtCurrency } from "@/lib/format";
import { currencySymbol } from "@/lib/money";
import { isAgencyRestricted } from "@/lib/agencyScope";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

import { CellDrillDown, type DrillTarget } from "./CellDrillDown";
import { ConfidenceChip, KpiHover, TrendMark } from "./GovernedKpiTile";
import { PickList } from "./ScorecardForm";
import { CheckMenu, SavedViewsMenu } from "./ScorecardList";
import type { ScorecardModel } from "./useScorecard";

interface MatrixView {
  dimension: ScorecardDimension;
  periodId: string;
  search: string;
  sortKpiId: string | null;
  sortDir: "asc" | "desc";
  hiddenKpiIds: string[];
  productId: string;
  personaId: string;
}

const ALL = "all";

const STATUS_EDGE: Partial<Record<ScorecardCell["status"], string>> = {
  "On track": "border-l-success",
  "At risk": "border-l-warning",
  "Off track": "border-l-destructive",
};

function VersionFlag({ cell, kpi }: { cell: ScorecardCell; kpi: GovernedKpi }) {
  if (cell.versions.length > 1) {
    return <span className="text-[11px] text-destructive">Mixed v{cell.versions.join(", v")}</span>;
  }
  return cell.versions[0] === kpi.version ? null : (
    <span className="text-[11px] text-muted-foreground">On v{cell.versions[0]}</span>
  );
}

function CellButton({ cell, kpi, rowLabel, onOpen }: { cell: ScorecardCell; kpi: GovernedKpi; rowLabel: string; onOpen: () => void }) {
  if (cell.state !== "value") {
    return <span className="text-xs text-muted-foreground">{CELL_STATE_TEXT[cell.state]}</span>;
  }
  const value = fmtKpiValue(kpi, cell.value, cell.currency);
  const target = cell.target === null ? "No target" : `Target ${fmtKpiValue(kpi, cell.target, cell.currency)}`;
  return (
    <button
      type="button"
      data-testid={`cell-${cell.ref.rowKey}-${kpi.kpiId}`}
      data-status={cell.status}
      aria-label={`${rowLabel}, ${kpi.name}: ${value}. ${target}. ${cell.status}. ${cell.confidence}. Open the records behind it.`}
      onClick={onOpen}
      className={cn(
        "w-full space-y-1 rounded-sm border-l-2 border-l-border py-0.5 pl-2 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        STATUS_EDGE[cell.status],
      )}
    >
      <div className="text-sm font-medium tabular-nums" title={convertedHint(kpi, cell.value, cell.currency) ?? undefined}>{value}</div>
      <div className="text-[11px] text-muted-foreground">{target}</div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <TrendMark trend={cell.trend} />
        <ConfidenceChip label={cell.confidence} className="px-1.5 py-0 text-[11px]" />
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <StatusBadge status={cell.status} className="px-1.5 py-0 text-[11px]" />
        {cell.stale && <span className="text-[11px] text-destructive">Stale</span>}
        <VersionFlag cell={cell} kpi={kpi} />
      </div>
    </button>
  );
}

interface MoneyColumn {
  key: string;
  label: string;
  title: string;
  /** Held amount for the row, or null when the row has none to show. */
  value: (rowKey: string) => number | null;
}

export function ScorecardTab({ model, initialDimension }: { model: ScorecardModel; initialDimension?: ScorecardDimension }) {
  const { db, edb, ctx, access, scope, role } = model;
  const { book, allocations, moves, limits } = useBudgetBook();
  const { setScope } = useScope();
  const [view, setView] = useState<MatrixView>({
    dimension: initialDimension ?? "brand",
    periodId: CURRENT_PERIOD_ID,
    search: "",
    sortKpiId: null,
    sortDir: "desc",
    hiddenKpiIds: [],
    productId: ALL,
    personaId: ALL,
  });
  const [drill, setDrill] = useState<DrillTarget | null>(null);
  const set = (patch: Partial<MatrixView>) => setView((v) => ({ ...v, ...patch }));

  const viewCtx = useMemo<ScorecardContext>(
    () => ({
      ...ctx,
      facts: factsInView(ctx.facts, access, {}, {
        productId: view.productId === ALL ? undefined : view.productId,
        personaId: view.personaId === ALL ? undefined : view.personaId,
      }),
    }),
    [ctx, access, view.productId, view.personaId],
  );
  const matrix = useMemo(
    () => buildMatrix(viewCtx, db, view.dimension, view.periodId),
    [viewCtx, db, view.dimension, view.periodId],
  );

  const products = useMemo(() => {
    const ids = new Set(ctx.facts.map((f) => f.productId));
    return edb.products.filter((p) => ids.has(p.id));
  }, [ctx.facts, edb.products]);
  const personas = useMemo(() => {
    const ids = new Set(ctx.facts.map((f) => f.personaId));
    return db.customerPersonas.filter((p) => ids.has(p.id));
  }, [ctx.facts, db.customerPersonas]);

  const columns = matrix.columns.filter((k) => !view.hiddenKpiIds.includes(k.kpiId));
  const needle = view.search.trim().toLowerCase();
  const shownRows = sortMatrixRows(
    matrix.rows.filter((r) => !needle || r.label.toLowerCase().includes(needle)),
    view.sortKpiId,
    view.sortDir,
  );

  const filtered = view.productId !== ALL || view.personaId !== ALL;
  /* Budget is held by campaign and channel, so a product or persona cut has none. */
  const showBudget = view.dimension !== "stage" && !filtered;
  const budgetVisible = canSeeBudget(role);
  /* SCORE-003: an outside agency sees neither the client's budget nor its KPI results. */
  const agency = isAgencyRestricted(role);
  const maskText = agency ? AGENCY_MASKED_TEXT : MASKED_TEXT;
  /* SCORE-002 / XC-007: a brand row reads the budget book, so its committed figure is
     the Budget page's and Budget governance's, and its allocation is the brand's. A
     channel has no budget line of its own, so a channel row shows the activity spend
     on it, under that name. Headings carry the reporting currency. */
  const bookScope = useMemo(() => ({ ...scope, ...limits }), [scope, limits]);
  const symbol = currencySymbol();
  const moneyColumns: MoneyColumn[] =
    view.dimension === "brand"
      ? [
          {
            key: "committed",
            label: `Committed (${symbol})`,
            title: "Purchase orders plus media bookings on the brand's budget lines in scope, as on Budget and Budget governance.",
            value: (rowKey) => brandCommitted(book, rowKey, bookScope),
          },
          {
            key: "allocated",
            label: `Allocated (${symbol})`,
            title: "What the company allocated to the brand for the year, after moves between brands. Set per brand, so a business unit or region view has none.",
            value: (rowKey) => brandAllocated(rowKey, allocations, moves, bookScope),
          },
        ]
      : [
          {
            key: "activity",
            label: `Activity spend (${symbol})`,
            title: "Spend allocated to campaign activities on this channel. Commitments are held per budget line, not per channel.",
            value: (rowKey) => budgetForRow(db, view.dimension, rowKey, access, scope),
          },
        ];
  const moneyText = (column: MoneyColumn, rowKey: string): string => {
    if (!budgetVisible) return maskText;
    const value = column.value(rowKey);
    return value === null ? "—" : fmtCurrency(value);
  };
  const budgetText = (rowKey: string): Record<string, string> | null =>
    showBudget ? Object.fromEntries(moneyColumns.map((c) => [c.label, moneyText(c, rowKey)])) : null;
  const maskCell = (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3" aria-hidden="true" />{maskText}
    </span>
  );

  const toggleSort = (kpiId: string) =>
    set({ sortKpiId: kpiId, sortDir: view.sortKpiId === kpiId && view.sortDir === "desc" ? "asc" : "desc" });

  if (ctx.facts.length === 0) {
    return (
      <EmptyState
        icon={Gauge}
        title="No results to show in this view"
        hint={
          access.kind === "agency"
            ? "This shows performance on your assigned campaigns once they have started running."
            : "The scorecard shows KPIs for the brands, units and regions in your scope."
        }
        actionSlot={
          access.kind === "agency" ? (
            <Button asChild size="sm"><Link to="/campaigns">Open your campaigns</Link></Button>
          ) : (
            <Button size="sm" onClick={() => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined })}>Clear the scope</Button>
          )
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label="Rows"
          value={view.dimension}
          onValueChange={(value) => value && set({ dimension: value as ScorecardDimension, search: "", sortKpiId: null })}
        >
          {DIMENSIONS.map((d) => (
            <ToggleGroupItem key={d.id} value={d.id}>{d.label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        <PickList
          compact
          label="Period"
          value={view.periodId}
          onChange={(periodId) => set({ periodId })}
          options={SCORECARD_PERIODS.map((p) => ({ value: p.id, label: p.label }))}
        />
        {products.length > 0 && (
          <PickList
            compact
            label="Product"
            value={view.productId}
            onChange={(productId) => set({ productId })}
            options={[{ value: ALL, label: "All products" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
          />
        )}
        <PickList
          compact
          label="Persona"
          value={view.personaId}
          onChange={(personaId) => set({ personaId })}
          options={[{ value: ALL, label: "All personas" }, ...personas.map((p) => ({ value: p.id, label: p.name }))]}
        />
        <Input aria-label="Filter rows" placeholder="Filter rows" className="h-9 w-40" value={view.search} onChange={(e) => set({ search: e.target.value })} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ExternalDataLabel feed="m8.3-kpi-results" compact />
          <SavedViewsMenu<MatrixView> pageId="scorecard.matrix" current={view} onApply={setView} />
          <CheckMenu
            label="KPIs"
            items={matrix.columns.map((k) => ({ value: k.kpiId, label: k.name }))}
            selected={columns.map((k) => k.kpiId)}
            onToggle={(kpiId, on) =>
              set({ hiddenKpiIds: on ? view.hiddenKpiIds.filter((id) => id !== kpiId) : [...view.hiddenKpiIds, kpiId] })
            }
          />
          <ExportButton
            filename="scorecard.csv"
            rows={() => matrixCsvRows({ columns, rows: shownRows }, view.dimension, budgetText, agency ? AGENCY_MASKED_TEXT : undefined)}
            disabled={shownRows.length === 0}
          />
        </div>
      </div>

      {shownRows.length === 0 ? (
        <EmptyState
          icon={Gauge}
          title="No rows match this filter"
          hint="Rows are the stages, channels or brands with results in this view."
          action={{ label: "Clear filters", onClick: () => set({ search: "", productId: ALL, personaId: ALL }) }}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 z-10 min-w-40 bg-card">
                  {DIMENSIONS.find((d) => d.id === view.dimension)?.label}
                </TableHead>
                {showBudget &&
                  moneyColumns.map((column) => (
                    <TableHead key={column.key} className="min-w-28 whitespace-nowrap" title={column.title}>
                      {column.label}
                    </TableHead>
                  ))}
                {columns.map((kpi) => {
                  const versions = columnVersions(matrix, kpi.kpiId);
                  const stale = refreshStateFor(kpi, ctx.refreshLog).stale;
                  const sorted = view.sortKpiId === kpi.kpiId;
                  return (
                    <TableHead
                      key={kpi.kpiId}
                      className="min-w-40 py-2 align-top"
                      aria-sort={sorted ? (view.sortDir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      <KpiHover name={kpi.name} definition={kpi.definition} formula={kpi.formula} version={kpi.version}>
                        <span className="font-medium text-foreground">{kpi.name}</span>
                      </KpiHover>
                      <div className="text-[11px] font-normal">{kpiUnitLabel(kpi)}, v{kpi.version}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 font-normal">
                        <button type="button" className="inline-flex items-center gap-0.5 text-[11px] underline-offset-2 hover:underline" onClick={() => toggleSort(kpi.kpiId)}>
                          Sort
                          {sorted && (view.sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
                          <span className="sr-only"> by {kpi.name}</span>
                        </button>
                        {stale && <Badge variant="outline" className="border-destructive/40 px-1.5 py-0 text-[11px] font-normal text-destructive">Stale</Badge>}
                        {versions.length > 1 && (
                          <Badge variant="outline" className="border-destructive/40 px-1.5 py-0 text-[11px] font-normal text-destructive" data-testid={`mixed-${kpi.kpiId}`}>
                            Mixed v{versions.join(", v")}
                          </Badge>
                        )}
                      </div>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownRows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="sticky left-0 z-10 bg-card align-top text-sm font-medium">{row.label}</TableCell>
                  {showBudget &&
                    moneyColumns.map((column) => (
                      <TableCell key={column.key} className="align-top text-sm tabular-nums" data-testid={`${column.key}-${row.key}`}>
                        {budgetVisible ? moneyText(column, row.key) : maskCell}
                      </TableCell>
                    ))}
                  {columns.map((kpi) => (
                    <TableCell key={kpi.kpiId} className="align-top">
                      {agency ? maskCell : <CellButton
                        cell={row.cells[kpi.kpiId]}
                        kpi={kpi}
                        rowLabel={row.label}
                        onOpen={() => setDrill({ ref: row.cells[kpi.kpiId].ref, rowLabel: row.label })}
                      />}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        On track is at or better than target and at risk is within 10 percent of it. A cell with no target, or a target covering only part of it, stays neutral.
        {filtered && " Filtered by product or persona, so figures are a cut of the whole."}
      </p>

      <CellDrillDown model={model} ctx={viewCtx} target={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
