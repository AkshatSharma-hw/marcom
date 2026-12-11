/**
 * One KPI target, opened from the attainment grid.
 *
 * The grid row says how far a KPI got; this says what it was measured against
 * and which weeks carried it there. The chart draws the measure solid and the
 * target dashed, so the gap is the thing the eye lands on. An additive KPI is
 * drawn as a running total, because its target is for the whole period and a
 * single week set against it would always look like a miss.
 */

import type { ReactNode } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { TargetBar, type TargetTone } from "@/components/scorecard/TargetBar";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { KpiAttainmentResult } from "@/data/selectors";
import type { KPI } from "@/data/types";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, fmtPct, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

/** One reported week of a KPI: the sum of its fact rows, or their mean for a rate. */
export interface KpiWeek {
  period: string;
  value: number;
  rows: number;
}

const valueTone: Record<TargetTone, string> = {
  neutral: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

const TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function KpiDetailSheet(props: {
  kpi: KPI;
  attainment: KpiAttainmentResult | null;
  /** The status word the grid shows for this KPI. */
  status: string;
  tone: TargetTone;
  metricName: string;
  tierName: string;
  ownerLabel: string;
  owner: ReactNode;
  weeks: readonly KpiWeek[];
  formatValue: (value: number) => string;
  onClose: () => void;
}) {
  const { kpi, attainment, status, tone, metricName, tierName, ownerLabel, owner, weeks, formatValue, onClose } = props;
  const rate = kpi.unit === "%";
  const ownCampaign = Boolean(kpi.attachedTo?.campaignId);

  let running = 0;
  const points = weeks.map((week) => {
    running += week.value;
    return { period: week.period, value: week.value, running, plotted: rate ? week.value : running, rows: week.rows };
  });
  const measureLabel = rate ? "Weekly mean" : "Running total";
  const span =
    weeks.length > 0
      ? `${plural(weeks.length, "week")}, ${fmtDateShort(weeks[0].period)} to ${fmtDateShort(weeks[weeks.length - 1].period)}`
      : "no weeks reported";

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="kpi-detail">
        <SheetHeader>
          <SheetTitle>{kpi.name}</SheetTitle>
          <SheetDescription>
            <span className="font-mono text-xs">{kpi.id}</span> · {metricName} · {kpi.period}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          {/* Target card: actual against target, the status in words, the target stated. */}
          <section className="space-y-2 rounded-lg border p-4" aria-label="Actual against target">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Actual</div>
                <div className={cn("mt-1 text-2xl font-normal tabular-nums", valueTone[tone])}>
                  {attainment ? formatValue(attainment.actual) : "—"}
                </div>
              </div>
              <StatusBadge status={status} className="shrink-0" />
            </div>
            {attainment && (
              <TargetBar attainment={attainment.attainment} tone={tone} label={`${kpi.name} against target`} />
            )}
            <p className="text-xs text-muted-foreground">
              Target {kpi.direction === "up" ? "at least" : "at most"} {formatValue(kpi.target)} for {kpi.period}.{" "}
              {attainment
                ? `Actual is the ${rate ? "mean" : "sum"} of ${plural(attainment.weeksReported, "reported result")}, ${
                    ownCampaign ? "from this campaign only" : "across all campaigns, whatever the scope filters say"
                  }.`
                : "No result has been reported against this KPI yet."}
            </p>
          </section>

          <dl className="grid gap-3 sm:grid-cols-2">
            <Fact label="Metric">{metricName}</Fact>
            <Fact label="Tier">{tierName}</Fact>
            <Fact label="Period">{kpi.period}</Fact>
            <Fact label="Direction">{kpi.direction === "up" ? "Higher is better" : "Lower is better"}</Fact>
            <Fact label="Target">{formatValue(kpi.target)}</Fact>
            <Fact label="Attainment">{attainment ? fmtPct(attainment.attainment) : "—"}</Fact>
            <Fact label={ownerLabel}>{owner}</Fact>
            <Fact label="Aggregation">{rate ? "Rate: averaged across rows" : "Additive: summed across rows"}</Fact>
            {/* U-57: where the figures come from, so the sheet carries the list's "Illustrative" mark too. */}
            <Fact label="Source">
              {kpi.illustrative
                ? "Illustrative: target and results set for the demo"
                : weeks.length > 0
                  ? `Weekly results, ${plural(weeks.reduce((total, week) => total + week.rows, 0), "fact row")}`
                  : "No result reported yet"}
            </Fact>
          </dl>

          {points.length > 0 && (
            <ChartCard
              className="shadow-none"
              title={rate ? "Weekly rate against target" : "Running total against target"}
              basis={`${metricName} · ${span}`}
              legend={[
                {
                  label: measureLabel,
                  colour: CHART_PRIMARY,
                  value: formatValue(points[points.length - 1].plotted),
                },
                { label: "Target", colour: CHART_MUTED, value: formatValue(kpi.target) },
              ]}
            >
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={{ left: 8, right: 16, top: 8 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="period"
                      tickFormatter={fmtDateShort}
                      tick={AXIS_TICK}
                      tickMargin={10}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v: number) => formatValue(v)}
                      tick={AXIS_TICK}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      labelFormatter={(label: string) => `Week of ${fmtDateShort(label)}`}
                      formatter={(value: number) => [formatValue(value), measureLabel]}
                    />
                    <ReferenceLine
                      y={kpi.target}
                      stroke={CHART_MUTED}
                      strokeDasharray="4 4"
                      ifOverflow="extendDomain"
                    />
                    <Line
                      isAnimationActive={false}
                      type="monotone"
                      dataKey="plotted"
                      stroke={CHART_PRIMARY}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Weekly results</h3>
              <CountChip>{plural(points.length, "week")}</CountChip>
            </div>
            {points.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
                No results reported yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Week of</TableHead>
                      <TableHead className="text-right">Result</TableHead>
                      {!rate && <TableHead className="text-right">Running total</TableHead>}
                      <TableHead className="text-right">Fact rows</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {points.map((point) => (
                      <TableRow key={point.period}>
                        <TableCell className="text-sm">{fmtDateShort(point.period)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatValue(point.value)}</TableCell>
                        {!rate && (
                          <TableCell className="text-right tabular-nums">{formatValue(point.running)}</TableCell>
                        )}
                        <TableCell className="text-right tabular-nums text-muted-foreground">{point.rows}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
