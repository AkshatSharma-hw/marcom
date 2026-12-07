/** FR-8.1.05. Next quarter under the current plan and a chosen scenario, with its assumptions. */

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LineChart as LineChartIcon } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { PickList } from "@/components/programs/shared";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CURRENT_PLAN, FORECAST_SCENARIOS, figureConfidence, figureKpi, type ForecastSide,
} from "@/data/enterprise/attribution";
import { term } from "@/data/enterprise/vocabulary";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { INSET_CHART, Money, RunStatusBadge, SetPicker } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

export function ForecastTab(props: {
  env: AttributionEnv;
  setId: string;
  scenarioId: string;
  onSet: (id: string) => void;
  onScenario: (id: string) => void;
  onOpenRun: () => void;
}) {
  const { env, setId, scenarioId, onSet, onScenario, onOpenRun } = props;
  const set = env.visibleSets.find((s) => s.id === setId);
  const scenario = FORECAST_SCENARIOS.find((s) => s.id === scenarioId) ?? FORECAST_SCENARIOS[0];
  const result = set ? env.forecastFor(set, scenario) : null;

  if (!set || !result) {
    return (
      <div className="space-y-4">
        {set && <div className="grid gap-3 md:grid-cols-3"><SetPicker env={env} value={set.id} onChange={onSet} /></div>}
        <EmptyState icon={LineChartIcon} title="No model run to forecast from." hint="A forecast needs a model run on this set. Complete the inputs and run the model first." action={{ label: "Open MMM run", onClick: onOpenRun }} />
      </div>
    );
  }

  const money = (value: number) => env.money(value, result.currency);
  const model = env.modelOf(set.brandId);
  const label = figureConfidence({ kind: "Forecast", kpiId: figureKpi(model, env.dictionary)?.kpiId ?? "", brandId: set.brandId, manualLabel: null }, env.tests);
  const spendMoney = (value: number) => env.spendMoney(value, result.currency);
  const change = (key: "sales" | "spend"): string => {
    const delta = result.scenario[key] - result.plan[key];
    if (key === "spend" && env.spendHidden) return spendMoney(delta);
    return `${delta >= 0 ? "+" : ""}${money(delta)}`;
  };
  const pipelineText = (side: ForecastSide) => (side.pipeline === null ? "Not applicable" : money(side.pipeline));

  return (
    <div className="space-y-4" data-testid="forecast">
      <div className="grid gap-3 md:grid-cols-3">
        <SetPicker env={env} value={set.id} onChange={onSet} />
        <PickList
          id="forecast-scenario"
          label="Scenario"
          value={scenario.id}
          onChange={onScenario}
          hint={scenario.description}
          options={FORECAST_SCENARIOS.map((s) => ({ value: s.id, label: s.name }))}
        />
      </div>

      <Card>
        <CardHeading
          title={<>{result.quarter.label} forecast</>}
          right={
            <>
              <ConfidenceChip label={label} />
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <p className="text-sm" data-testid="last-run">
            Last model run: {fmtStamp(result.lastRunAt)} <span className="ml-1 inline-block align-middle"><RunStatusBadge run={{ status: result.runStatus }} /></span>
          </p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Measure</TableHead>
                  <TableHead className="text-right">{CURRENT_PLAN.name}</TableHead>
                  <TableHead className="text-right">{scenario.name}</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell>Sales</TableCell>
                  <TableCell className="text-right tabular-nums" data-testid="plan-sales" data-value={result.plan.sales}><Money value={result.plan.sales} currency={result.currency} /></TableCell>
                  <TableCell className="text-right tabular-nums" data-testid="scenario-sales" data-value={result.scenario.sales}><Money value={result.scenario.sales} currency={result.currency} /></TableCell>
                  <TableCell className="text-right tabular-nums">{change("sales")}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Sales range</TableCell>
                  <TableCell className="text-right tabular-nums">{money(result.plan.salesLow)} to {money(result.plan.salesHigh)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(result.scenario.salesLow)} to {money(result.scenario.salesHigh)}</TableCell>
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell>{term("Pipeline")}</TableCell>
                  <TableCell className="text-right tabular-nums" data-testid="plan-pipeline">{pipelineText(result.plan)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pipelineText(result.scenario)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {result.plan.pipeline !== null && result.scenario.pipeline !== null ? money(result.scenario.pipeline - result.plan.pipeline) : ""}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell>Media spend</TableCell>
                  <TableCell className="text-right tabular-nums">{spendMoney(result.plan.spend)}</TableCell>
                  <TableCell className="text-right tabular-nums">{spendMoney(result.scenario.spend)}</TableCell>
                  <TableCell className="text-right tabular-nums">{change("spend")}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          {result.pipelineNote && <p className="text-xs text-muted-foreground">{result.pipelineNote}</p>}
          <ChartCard
            className={INSET_CHART}
            title="Weekly sales forecast"
            basis={`Forecast sales by week across ${result.quarter.label}: the chosen scenario against the current plan, drawn dashed.`}
            action={<CountChip>{plural(result.weeks.length, "week")}</CountChip>}
            legend={[
              { label: scenario.name, colour: CHART_PRIMARY, value: money(result.scenario.sales) },
              { label: `${CURRENT_PLAN.name} (dashed)`, colour: CHART_MUTED, value: money(result.plan.sales) },
            ]}
          >
            <div className="h-56" aria-label="Weekly sales forecast">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={result.weeks} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="weekStart" tick={{ fontSize: 11 }} tickFormatter={fmtDateShort} minTickGap={48} />
                  <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11 }} tickFormatter={fmtCompact} width={56} />
                  <Tooltip formatter={(value: number) => money(value)} />
                  {/* The plan is the comparison, so it is the dashed line. */}
                  <Line isAnimationActive={false} type="monotone" dataKey="plan" name={CURRENT_PLAN.name} stroke={CHART_MUTED} strokeWidth={2} strokeDasharray="4 4" dot={false} />
                  <Line isAnimationActive={false} type="monotone" dataKey="scenario" name={scenario.name} stroke={CHART_PRIMARY} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </CardContent>
      </Card>

      <Card data-testid="assumptions">
        <CardHeading
          title="Assumptions"
          right={
            <>
              <ExternalDataLabel feed="m8.1-distribution" />
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <ul className="list-disc space-y-1 pl-4 text-sm">
            {result.assumptions.map((line) => <li key={line} data-testid="assumption">{line}</li>)}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
