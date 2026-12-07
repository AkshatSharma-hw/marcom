/** FR-5.2.06. Step conversion, drop-off, time in step and holdout lift. */

import { BarChart as ChartIcon, CheckCircle2, TriangleAlert } from "lucide-react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { BAR_LABEL } from "@/components/platform/chartKit";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  dateOfDay, fmtDays, fmtPercent, journeyReport, stepKindLabel, type HoldoutLift, type OrchestrationJourney,
} from "@/data/enterprise/orchestration";
import type { GovernedTileView } from "@/data/enterprise/scorecard";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, plural } from "@/lib/format";
import { Note, SectionTitle, SimulatedChip } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

function liftTile(lift: HoldoutLift): GovernedTileView {
  const { result, unit } = lift;
  const sign = result && result.liftPct > 0 ? "+" : "";
  return {
    name: "Holdout lift",
    definition: "Relative change in goal rate for the journey arm against the holdout, from a two-proportion test.",
    unitLabel: `per ${unit}`,
    valueText: result ? `${sign}${fmtPercent(result.liftPct)}` : "Not enough data",
    status: result ? "No target" : "No data yet",
    trend: null,
    confidence: "Modelled",
    periodLabel: "Since launch",
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: "Simulated journey events",
    stale: false,
  };
}

const pctText = (value: number | null): string => (value === null ? "n/a" : fmtPercent(value));

export function ReportTab({ env, journey }: { env: OrchestrationEnv; journey: OrchestrationJourney }) {
  const run = env.runOf(journey.id);
  if (!run) {
    return <EmptyState icon={ChartIcon} title="No report yet" hint="The report reads a journey's run, which starts at launch." />;
  }
  const report = journeyReport(journey, run, env.unitOf(journey), env.scope.regionId);
  const { lift } = report;
  /* The goal is a purchase for people and households, and an opportunity for accounts. */
  const goalFeed = lift.unit === "account" ? "m5.2-opportunities" : "m5.2-purchases";
  const bars = report.rows.map((row, index) => ({ ...row, position: index + 1 }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SimulatedChip>Simulated run on seeded profiles</SimulatedChip>
        <ExternalDataLabel feed={goalFeed} />
        <Note>Up to {fmtDateShort(dateOfDay(run.day))}. Goal events are simulated, so lift shows how the report works, not a real result.</Note>
      </div>

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_18rem]">
        {/* The test ids sit on a wrapper: the tile keeps its label as a direct child of its card. */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div data-testid="entry-total">
            <KpiTile className="h-full" label="Entry total" value={report.entryTotal} sub={`Entered by ${fmtDateShort(dateOfDay(run.day))}`} />
          </div>
          <KpiTile className="h-full" label="Journey arm" value={report.journeyArm} sub={`${report.journeyArm} of ${report.entryTotal} entered a step`} />
          <KpiTile className="h-full" label="Holdout" value={report.holdout} sub={`${fmtPercent(journey.holdoutPct)} set at launch, per ${lift.unit}`} />
          <div data-testid="unmatched-count">
            <KpiTile className="h-full" label="Unmatched events" value={report.unmatched.length} sub={`${plural(report.matchedEvents, "event")} matched a profile`} />
          </div>
        </div>
        <GovernedKpiTile {...liftTile(lift)} />
      </div>
      <Note>
        {lift.treatment.conversions} of {lift.treatment.exposed} reached the goal in the journey and {lift.control.conversions} of{" "}
        {lift.control.exposed} in the holdout, counted per {lift.unit}.{" "}
        {lift.result
          ? `95% interval ${fmtPercent(lift.result.ciLowPct)} to ${fmtPercent(lift.result.ciHighPct)}. ${lift.result.significant ? "Significant." : "Not significant at this sample size."}`
          : "Lift needs a conversion in the holdout to compare against."}
      </Note>

      <ChartCard
        title="Profiles reaching each step, by step number"
        basis={`Journey arm of the simulated run, launch to ${fmtDateShort(dateOfDay(run.day))}. The holdout never enters a step.`}
        action={<CountChip>{plural(bars.length, "step")}</CountChip>}
        legend={[{ label: "Reached", colour: CHART_PRIMARY }]}
        footnote="Hover a bar for the step's name and count. The table below gives the same rows in full."
      >
        <div className="h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="position" tick={{ fontSize: 11, fill: CHART_MUTED }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: CHART_MUTED }} axisLine={false} tickLine={false} width={32} />
              <Tooltip
                cursor={{ fillOpacity: 0.08 }}
                contentStyle={{ fontSize: 12 }}
                labelFormatter={(position: number) => `Step ${position}, ${bars[position - 1]?.label ?? ""}`}
              />
              <Bar dataKey="reached" name="Reached" fill={CHART_PRIMARY} radius={[6, 6, 0, 0]} maxBarSize={28}>
                <LabelList dataKey="reached" position="top" {...BAR_LABEL} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <div className="overflow-x-auto rounded-md border">
        <Table data-testid="report-table">
          <TableHeader>
            <TableRow>
              <TableHead>Step</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead className="text-right">Reached</TableHead>
              <TableHead className="text-right">Step conversion</TableHead>
              <TableHead className="text-right">Drop-off</TableHead>
              <TableHead className="text-right">Time in step</TableHead>
              <TableHead className="text-right">Here now</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bars.map((row) => (
              <TableRow key={row.stepId}>
                <TableCell>{row.position}. {row.label}</TableCell>
                <TableCell className="text-muted-foreground">{stepKindLabel(row.kind)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.reached}</TableCell>
                <TableCell className="text-right tabular-nums">{pctText(row.conversionPct)}</TableCell>
                <TableCell className="text-right tabular-nums">{pctText(row.dropOffPct)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.avgDaysInStep === null ? "n/a" : fmtDays(row.avgDaysInStep)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.nowHere}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={6}>Step total</TableCell>
              <TableCell className="text-right tabular-nums" data-testid="step-total">{report.stepTotal}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell colSpan={6}>Holdout, never in a step</TableCell>
              <TableCell className="text-right tabular-nums">{report.holdout}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>

      <p className={report.reconciles ? "flex items-center gap-1 text-xs text-success" : "flex items-center gap-1 text-xs text-destructive"} data-testid="reconciliation">
        {report.reconciles ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />}
        {report.stepTotal} in steps plus {report.holdout} in the holdout {report.reconciles ? "equals" : "does not equal"} the entry total of {report.entryTotal}.
      </p>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <SectionTitle>Unmatched events</SectionTitle>
          <ExternalDataLabel feed={goalFeed} compact />
        </div>
        <Note>Shown apart from the totals above: these events could not be tied to a profile that entered this journey.</Note>
        {report.unmatched.length === 0 ? (
          <Note>Every event matched a profile.</Note>
        ) : (
          <ul className="space-y-0.5 text-xs" data-testid="unmatched-events">
            {report.unmatched.map((e) => (
              <li key={e.id}>{fmtDateShort(dateOfDay(e.day))}: {e.label}. {e.reason}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
