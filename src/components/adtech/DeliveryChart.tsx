/**
 * Impressions a day across the lines in view, for the two weeks up to the
 * monitor's date.
 *
 * It charts delivery rather than spend on purpose: delivery is shown to every
 * role that reaches the monitor, while spend is masked for some, and an axis
 * or a tooltip would give a masked figure away as surely as a table cell.
 */

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { addDays } from "@/data/enterprise/accounts";
import type { AdDailyFact, MediaLine } from "@/data/enterprise/adtech";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";

const WINDOW_DAYS = 14;

interface DeliveryChartProps {
  lines: readonly MediaLine[];
  facts: readonly AdDailyFact[];
  /** The newest day with delivery, as the monitor reads it. */
  asOf: string;
}

export function DeliveryChart({ lines, facts, asOf }: DeliveryChartProps) {
  const lineIds = new Set(lines.map((l) => l.id));
  const days = Array.from({ length: WINDOW_DAYS }, (_, index) => addDays(asOf, index - (WINDOW_DAYS - 1)));
  const data = days.map((date) => ({
    date,
    impressions: facts.filter((f) => f.date === date && lineIds.has(f.lineId)).reduce((sum, f) => sum + f.impressions, 0),
  }));
  const total = data.reduce((sum, day) => sum + day.impressions, 0);

  return (
    <ChartCard
      title="Daily delivery"
      basis={`Impressions a day across the ${plural(lines.length, "line")} shown, ${fmtDateShort(days[0])} to ${fmtDateShort(asOf)}. Simulated delivery.`}
      action={<CountChip>last {WINDOW_DAYS} days</CountChip>}
      legend={[{ label: "Impressions", colour: CHART_PRIMARY, value: fmtCompact(total) }]}
    >
      {total === 0 ? (
        <p className="py-8 text-center text-xs text-muted-foreground">No delivery on these lines in this window.</p>
      ) : (
        <div className="h-40" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tickFormatter={fmtDateShort} tick={{ fontSize: 11, fill: CHART_MUTED }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={fmtCompact} tick={{ fontSize: 11, fill: CHART_MUTED }} axisLine={false} tickLine={false} width={40} />
              <Tooltip
                cursor={{ fillOpacity: 0.08 }}
                contentStyle={{ fontSize: 12 }}
                labelFormatter={(date: string) => fmtDateShort(date)}
                formatter={(value: number) => [fmtCompact(value), "Impressions"]}
              />
              <Bar dataKey="impressions" name="Impressions" fill={CHART_PRIMARY} radius={[6, 6, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}
