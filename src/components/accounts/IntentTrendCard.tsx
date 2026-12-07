/**
 * The six weekly intent readings an account carries, drawn as a line.
 *
 * The account header already states the change in words ("up 14 in six
 * weeks"); the line shows whether that came as a steady climb or one jump,
 * which is what decides whether a play is worth starting now. The dashed line
 * is the first reading, so the rise or fall is read against it.
 */

import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { intentDelta, isIntentRising, type Account } from "@/data/enterprise/accounts";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";

export function IntentTrendCard({ account, className }: { account: Pick<Account, "intentTrend" | "name">; className?: string }) {
  const readings = account.intentTrend;
  const delta = intentDelta(account);
  /* The readings are weekly and the last one is the current score, so each is
     labelled by how many weeks back it was taken. */
  const data = readings.map((score, index) => {
    const weeksBack = readings.length - 1 - index;
    return { week: weeksBack === 0 ? "Now" : `${weeksBack}w ago`, Intent: score };
  });
  const first = readings[0];

  return (
    <ChartCard
      className={className}
      title="Intent trend"
      basis={`Weekly intent score, ${readings.length} readings to now. ${delta >= 0 ? "Up" : "Down"} ${Math.abs(delta)} points over the period${isIntentRising(account) ? ", which counts as rising" : ""}.`}
      action={<CountChip>last {readings.length} weeks</CountChip>}
      legend={[
        { label: "Intent score", colour: CHART_PRIMARY, value: readings[readings.length - 1] },
        ...(first !== undefined ? [{ label: "First reading", colour: CHART_MUTED, value: first }] : []),
      ]}
    >
      {readings.length < 2 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">Not enough readings to draw a trend.</p>
      ) : (
        <div className="h-36" role="img" aria-label={`Intent trend for ${account.name}: ${readings.join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
              <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART_MUTED }} />
              <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART_MUTED }} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              {first !== undefined && <ReferenceLine y={first} stroke={CHART_MUTED} strokeDasharray="4 4" />}
              <Line type="monotone" dataKey="Intent" stroke={CHART_PRIMARY} strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}
