/**
 * FR-4.2.04. One series with its confidence interval as a band. A marker and a
 * note appear only where a value leaves the previous wave's interval. Each chart
 * shows one series, which its title names; the legend says what the line, the
 * band and the marker are.
 */

import {
  Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { trendChange, trendChanges, type TrendPoint } from "@/data/enterprise/guardrailsHealth";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { ExportButton } from "@/components/marcomm/ExportButton";

const SURFACE = "hsl(var(--background))";
const INK = "hsl(var(--foreground))";

interface TipProps {
  active?: boolean;
  payload?: { payload: TrendPoint }[];
}

function TrendTip({ active, payload }: TipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-md border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-sm">
      <p className="font-medium">{point.period}</p>
      <p className="tabular-nums">{point.value.toFixed(1)} (±{point.ci.toFixed(1)})</p>
    </div>
  );
}

export function TrendChart(props: {
  title: string;
  points: readonly TrendPoint[];
  csvName: string;
  /** What the series measures. The window is added from the points themselves. */
  basis?: string;
}) {
  const { title, points, csvName, basis } = props;
  const span = points.length > 1 ? `${points[0].period} to ${points[points.length - 1].period}` : points[0]?.period ?? "";
  const data = points.map((p) => ({ ...p, band: [p.lower, p.upper] }));
  const changes = trendChanges(points);
  const low = Math.floor(Math.min(...points.map((p) => p.lower)) - 2);
  const high = Math.ceil(Math.max(...points.map((p) => p.upper)) + 4);
  const changeAt = (index: number) => trendChange(points[index - 1], points[index]);

  const csvRows = () =>
    points.map((p, index) => ({
      Period: p.period,
      Value: p.value.toFixed(1),
      "Interval low": p.lower.toFixed(1),
      "Interval high": p.upper.toFixed(1),
      Change: changeAt(index)?.delta.toFixed(1) ?? "",
    }));

  return (
    <div data-testid="trend-chart" className="space-y-1.5">
      <ChartCard
        title={title}
        basis={[basis, span].filter(Boolean).join(" · ")}
        action={<CountChip>{points.length} {points.length === 1 ? "period" : "periods"}</CountChip>}
        legend={[
          { label: "Value, with its confidence interval as the band", colour: CHART_PRIMARY },
          { label: "Marked: outside the previous interval", colour: CHART_PRIMARY, value: changes.length },
        ]}
        footnote={
          <span data-testid="chart-notes">
            {changes.length === 0
              ? "No change fell outside the confidence interval."
              : changes.map((change) => (
                  <span key={change.period} className="block">
                    <span className="font-medium text-foreground">{change.period}:</span> {change.note}
                  </span>
                ))}
          </span>
        }
      >
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 18, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="period" tick={{ fontSize: 11, fill: CHART_MUTED }} tickLine={false} axisLine={false} minTickGap={28} />
              <YAxis domain={[low, high]} width={32} tick={{ fontSize: 11, fill: CHART_MUTED }} tickLine={false} axisLine={false} />
              <Tooltip content={<TrendTip />} />
              <Area dataKey="band" stroke="none" fill={CHART_PRIMARY} fillOpacity={0.12} isAnimationActive={false} activeDot={false} />
              <Line dataKey="value" stroke={CHART_PRIMARY} strokeWidth={2} dot={false} isAnimationActive={false} />
              {changes.map((change) => (
                <ReferenceDot
                  key={change.period}
                  x={change.period}
                  y={change.value}
                  r={4}
                  fill={CHART_PRIMARY}
                  stroke={SURFACE}
                  strokeWidth={2}
                  label={{ value: `${change.delta > 0 ? "+" : ""}${change.delta.toFixed(1)}`, position: "top", fontSize: 11, fill: INK }}
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>
      {/* Outside the card so the legend stays directly under the chart. */}
      <details className="px-1 text-xs">
        <summary className="cursor-pointer rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Show figures</summary>
        <div className="mt-2 overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead className="text-right">Interval</TableHead>
                <TableHead className="text-right">Change</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {points.map((p, index) => (
                <TableRow key={p.period}>
                  <TableCell>{p.period}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.value.toFixed(1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.lower.toFixed(1)} to {p.upper.toFixed(1)}</TableCell>
                  <TableCell className="text-right tabular-nums">{changeAt(index)?.delta.toFixed(1) ?? "None shown"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <ExportButton className="mt-2" filename={csvName} rows={csvRows} icon={null} />
      </details>
    </div>
  );
}
