/** FR-8.2.04 and lift by segment. Only ever shown once `visibleResult` allows it. */

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";


import { ChartCard } from "@/components/platform/ChartCard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  fmtCount, fmtInterval, fmtPValue, fmtRate, fmtSignedPct, plainLanguageResult, resultVerdict, segmentCut,
  segmentsForTest, visibleResult,
} from "@/data/enterprise/experiments";
import type { LoopTest } from "@/data/enterprise/loop";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { SimulatedChip, VerdictBadge } from "./parts";
import type { ExperimentsEnv } from "./useExperiments";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-normal tabular-nums">{value}</dd>
    </div>
  );
}

function SegmentTable({ test, env }: { test: LoopTest; env: ExperimentsEnv }) {
  const direction = env.directionOf(test.primaryKpiId);
  const rows = segmentCut(test, segmentsForTest(test, env.seed.segmentPools), direction);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="segment-cut">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-medium">Lift by segment</h4>
        <SimulatedChip>Simulated cut</SimulatedChip>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Segment</TableHead>
            <TableHead className="text-right">Exposure</TableHead>
            <TableHead className="text-right">Lift</TableHead>
            <TableHead>95% interval</TableHead>
            <TableHead className="text-right">p-value</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.segment.id} data-testid="segment-row">
              <TableCell>{row.segment.name}</TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtCount(row.control.exposed + row.treatment.exposed)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {row.result ? fmtSignedPct(row.result.liftPct) : "No data"}
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums">{row.result ? fmtInterval(row.result) : ""}</TableCell>
              <TableCell className="text-right tabular-nums">{row.result ? fmtPValue(row.result.pValue) : ""}</TableCell>
              <TableCell>
                <VerdictBadge verdict={row.verdict} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        Rows add up to each arm, and each row meets the same significance test as the whole experiment, so a small
        segment often reads inconclusive. Treat a cut as a lead to test, not a result on its own.
      </p>
    </div>
  );
}

export function ResultPanel({ test, env }: { test: LoopTest; env: ExperimentsEnv }) {
  const result = visibleResult(test);
  const kpi = env.kpiOf(test.primaryKpiId);
  const direction = kpi?.direction ?? "up";
  const verdict = resultVerdict(result, direction, test.status);
  const sentence = plainLanguageResult(result, { name: kpi?.name ?? "the measure", direction }, test.status);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" data-testid="verdict">
        <VerdictBadge verdict={verdict} />
        {test.status === "Stopped" && <SimulatedChip>Partial results</SimulatedChip>}
      </div>
      <p className="text-sm" data-testid="plain-result">{sentence}</p>
      {result && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label="Control rate" value={fmtRate(result.controlRatePct)} />
          <Stat label="Treatment rate" value={fmtRate(result.treatmentRatePct)} />
          <Stat label="Lift" value={fmtSignedPct(result.liftPct)} />
          <Stat label="95% interval" value={fmtInterval(result)} />
          <Stat label="p-value" value={fmtPValue(result.pValue)} />
        </dl>
      )}
      {result && (
        <ChartCard
          className="shadow-none"
          title="Rate by arm"
          basis={`${kpi?.name ?? "The measure"} in each arm over the whole test. The lift between them carries a 95% interval of ${fmtInterval(result)} and a p-value of ${fmtPValue(result.pValue)}.`}
          legend={[
            { label: "Control arm", colour: CHART_MUTED },
            { label: "Treatment arm", colour: CHART_PRIMARY },
          ]}
        >
          <div className="h-24" aria-label="Rate in the control and treatment arms">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={[
                  { arm: "Control", rate: result.controlRatePct },
                  { arm: "Treatment", rate: result.treatmentRatePct },
                ]}
                margin={{ top: 4, right: 16, bottom: 0, left: 8 }}
              >
                <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
                <XAxis type="number" tick={{ fill: CHART_MUTED, fontSize: 11 }} tickFormatter={fmtRate} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="arm" width={72} tick={{ fill: CHART_MUTED, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(value: number) => [fmtRate(value), "Rate"]} />
                <Bar dataKey="rate" barSize={14} radius={[0, 6, 6, 0]} isAnimationActive={false}>
                  <Cell fill={CHART_MUTED} />
                  <Cell fill={CHART_PRIMARY} />
                  {/* No value label on these bars, unlike the other charts. recharts
                      measures a label through a hidden span it leaves in the page,
                      and that span would still hold the rate after the view moved
                      to a role the estimate is blinded for. */}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      )}
      {test.status === "Stopped" && (
        <p className="text-sm" data-testid="partial-results">
          Stopped at {fmtCount(test.control.exposed + test.treatment.exposed)} of{" "}
          {fmtCount(test.sampleSizePerArm * 2)} planned exposures.
          {test.stopReason && ` Stop reason: ${test.stopReason}`}
          {test.earlyStopApprovedBy && ` Early stop approved by ${test.earlyStopApprovedBy}.`}
        </p>
      )}
      <SegmentTable test={test} env={env} />
    </div>
  );
}
