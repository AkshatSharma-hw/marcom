/** FR-X8.03. Monthly forecast by line, with actuals and variance. One function adds it up. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { LineChart as LineChartIcon, ListTree } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { ErrorSummary, Field, PickList, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  amountIn, fiscalMonths, fmtAmount, forecastBalances, forecastPatch, hasErrors, holdsSpend, validateForecastDraft,
  type DraftErrors, type ForecastCell, type ForecastLine,
} from "@/data/enterprise/finance";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { fmtSignedPct, monthLabel } from "./labels";
import { CategoryBadge, Money } from "./shared";
import { GRID_HEAD } from "./styles";
import type { FinanceEnv } from "./useFinanceEnv";

const MEASURES = ["Forecast", "Actual", "Variance"] as const;
type Measure = (typeof MEASURES)[number];

const valueOf = (cell: ForecastCell, measure: Measure): number | null =>
  measure === "Forecast" ? cell.forecast : measure === "Actual" ? cell.actual : cell.variance;

function ForecastDialog({ env, row, onClose }: { env: FinanceEnv; row: ForecastLine; onClose: () => void }) {
  const currency = env.currencyOfBrand(row.line.brandId);
  const open = row.cells.filter((c) => !c.closed);
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(open.map((c) => [c.period, String(Math.round(amountIn(c.forecast, currency)))])),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const stored = env.forecast.records.find((r) => r.lineId === row.line.id);

  const save = () => {
    const found = validateForecastDraft(draft, row.line);
    setErrors(found);
    if (hasErrors(found)) return;
    const patch = forecastPatch(stored ?? { months: {} }, draft, currency);
    if (stored) env.forecast.updateIn(stored.id, patch);
    else env.forecast.createIn({ id: `FCT-${row.line.id}`, lineId: row.line.id, ...patch });
    toast.success("Forecast saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Forecast for {row.line.name}</DialogTitle>
          <DialogDescription>Open months only. A closed month keeps its actual, and its forecast stays for the variance.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            {open.map((c) => (
              <Field key={c.period} id={`fc-${c.period}`} label={`${monthLabel(c.period)} (${currency})`} error={errors[c.period]}>
                <Input id={`fc-${c.period}`} inputMode="decimal" value={draft[c.period] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [c.period]: e.target.value }))} />
              </Field>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save forecast</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ForecastTab({ env }: { env: FinanceEnv }) {
  const [measure, setMeasure] = useState<Measure>("Forecast");
  const [editing, setEditing] = useState<ForecastLine | null>(null);
  const total = env.forecastSum;
  const balanced = forecastBalances(total, env.forecastLines);
  /* XC-007, FIN-014: the forecast's budget counts the draft lines too, so it says so; the
     approved lines alone are the Budget structure figure. */
  const draftLines = env.forecastLines.filter((l) => l.line.status !== "Approved");
  const draftBudget = draftLines.reduce((sum, l) => sum + l.budget, 0);
  const months = fiscalMonths();
  const currency = env.scopeCurrency;
  const closedCount = total.cells.filter((c) => c.actual !== null).length;
  const chart = total.cells.map((c) => ({
    month: monthLabel(c.period),
    Forecast: Math.round(amountIn(c.forecast, currency)),
    Actual: c.actual === null ? null : Math.round(amountIn(c.actual, currency)),
  }));

  const monthColumns: Column<ForecastLine>[] = months.map((period, index) => {
    const read = (row: ForecastLine): number | null => valueOf(row.cells[index], measure);
    return {
      key: period,
      label: monthLabel(period),
      right: true,
      money: HELD_CURRENCY,
      sort: (row) => read(row) ?? 0,
      csv: (row) => read(row) ?? "",
      cell: (row) => {
        const value = read(row);
        return value === null ? <span className="text-muted-foreground">Open</span> : <Money held={value} currency={env.currencyOfBrand(row.line.brandId)} />;
      },
    };
  });

  const columns: Column<ForecastLine>[] = [
    { key: "name", label: "Line", sort: (r) => r.line.name, csv: (r) => r.line.name, cell: (r) => <span className="font-medium">{r.line.name}</span> },
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.line.brandId), csv: (r) => env.brandName(r.line.brandId), cell: (r) => env.brandName(r.line.brandId) },
    { key: "category", label: "Category", sort: (r) => r.line.category, csv: (r) => r.line.category || "None", cell: (r) => <CategoryBadge category={r.line.category} /> },
    ...monthColumns,
    { key: "outlook", label: "Outlook", right: true, money: HELD_CURRENCY, sort: (r) => r.outlook, csv: (r) => r.outlook, cell: (r) => <Money held={r.outlook} currency={env.currencyOfBrand(r.line.brandId)} /> },
    { key: "budget", label: "Budget", right: true, money: HELD_CURRENCY, sort: (r) => r.budget, csv: (r) => r.budget, cell: (r) => <Money held={r.budget} currency={env.currencyOfBrand(r.line.brandId)} /> },
    { key: "variance", label: "Variance", right: true, money: HELD_CURRENCY, sort: (r) => r.variance, csv: (r) => r.variance, cell: (r) => <Money held={r.variance} currency={env.currencyOfBrand(r.line.brandId)} /> },
    { key: "variancePct", label: "Variance %", right: true, sort: (r) => r.variancePct ?? 0, csv: (r) => fmtSignedPct(r.variancePct), cell: (r) => fmtSignedPct(r.variancePct) },
    {
      key: "actions", label: "Actions",
      cell: (r) => env.canEditForecast(r.line.brandId) && holdsSpend(r.line)
        ? <Button size="sm" variant="outline" className="h-7" onClick={() => setEditing(r)} aria-label={`Edit forecast for ${r.line.name}`}>Edit</Button>
        : null,
    },
  ];

  if (env.forecastLines.length === 0) {
    return <EmptyState icon={LineChartIcon} title="No forecast in this scope" hint="The forecast reads month by month for each budget line." />;
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardHeading
          title="Forecast total"
          description={
            <>
              Outlook, budget and variance for {env.fiscalYear}, added up from the lines in scope. A closed month reads its actual; an open month reads its forecast.
            </>
          }
          right={
            <>
              <div className="flex items-center gap-2">
                <ExternalDataLabel feed="x8-sap-spend" compact />
                <SimulatedChip>Simulated actuals</SimulatedChip>
                <StatusBadge status={balanced ? "Completed" : "Blocked"}>
                  {balanced ? `Equals the sum of ${env.forecastLines.length} lines` : "Does not match its lines"}
                </StatusBadge>
              </div>
            </>
          }
        />
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-6 text-sm">
            <div>Outlook <strong data-testid="forecast-total"><Money held={total.outlook} currency={currency} /></strong></div>
            <div>
              Budget <strong><Money held={total.budget} currency={currency} /></strong>
              {draftLines.length > 0 && (
                <span className="text-muted-foreground" data-testid="forecast-budget-drafts">
                  {" "}(includes {plural(draftLines.length, "draft line")}, <Money held={draftBudget} currency={currency} />)
                </span>
              )}
            </div>
            <div>Variance <strong><Money held={total.variance} currency={currency} /></strong> ({fmtSignedPct(total.variancePct)})</div>
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className={GRID_HEAD}>
                  <TableHead>Total</TableHead>
                  {total.cells.map((c) => <TableHead key={c.period} className="text-right">{monthLabel(c.period)}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {MEASURES.map((name) => (
                  <TableRow key={name} data-testid={`forecast-total-${name}`}>
                    <TableCell className="font-medium">{name}</TableCell>
                    {total.cells.map((c) => {
                      const value = valueOf(c, name);
                      return <TableCell key={c.period} className="text-right">{value === null ? <span className="text-muted-foreground">Open</span> : <Money held={value} currency={currency} />}</TableCell>;
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <ChartCard
        title="Forecast against actual by month"
        basis={`Monthly forecast and actual spend in ${currency}, ${env.fiscalYear}. Actuals are simulated and stop at the last closed month.`}
        action={<CountChip>{closedCount} of {total.cells.length} months closed</CountChip>}
        legend={[
          { label: "Forecast", colour: CHART_MUTED },
          { label: "Actual", colour: CHART_PRIMARY },
        ]}
      >
        <div className="h-56" role="img" aria-label={`Monthly forecast and actual spend, ${fmtAmount(total.outlook, currency)} for the year`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} width={72} tickFormatter={(value: number) => value.toLocaleString(DEFAULT_LOCALE, { notation: "compact" })} />
              <Tooltip formatter={(value: number) => value.toLocaleString(DEFAULT_LOCALE)} />
              <Bar dataKey="Forecast" fill={CHART_MUTED} radius={[6, 6, 0, 0]} />
              <Bar dataKey="Actual" fill={CHART_PRIMARY} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>
      <SectionHeading icon={<ListTree />} title="Forecast by line" summary={`${plural(env.forecastLines.length, "line")} · month columns show ${measure.toLowerCase()}`} />
      <div className="max-w-xs">
        <PickList label="Month columns show" value={measure} onChange={(v) => setMeasure(v as Measure)} options={MEASURES.map((m) => ({ value: m, label: m }))} />
      </div>
      <DataList
        id="finance-forecast"
        rows={env.forecastLines}
        columns={columns}
        text={(r) => `${r.line.name} ${env.brandName(r.line.brandId)}`}
        statusOf={(r) => r.line.category || "No category"}
        statusLabel="categories"
        empty={null}
      />
      {editing && <ForecastDialog env={env} row={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
