/**
 * FR-8.1.01 as a picture: the same conversions, credited five ways.
 *
 * The grid under it holds every channel and every figure. This draws the
 * channels with the most credit so the one thing the comparison is for can be
 * seen at a glance: a model moves credit between channels and leaves the total
 * where it was.
 */

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import type { ChannelModelRow, ModelComparison } from "@/data/enterprise/attribution";
import { CHART_SERIES } from "@/lib/chartPalette";
import { fmtCompact, plural } from "@/lib/format";
import { ATTRIBUTION_MODELS, type AttributionModelKey } from "@/services/attribution";
import { exact } from "./format";

/** Enough channels to show the shift without the bars thinning to hairlines. */
const SHOWN_CHANNELS = 8;

export function ModelComparisonChart(props: {
  comparison: Pick<ModelComparison, "rows" | "totals">;
  /** The brand's default, which also orders the channels. Null in the roll-up. */
  defaultModelKey: AttributionModelKey | null;
  periodText: string;
}) {
  const { comparison, defaultModelKey, periodText } = props;
  const orderKey: AttributionModelKey = defaultModelKey ?? "linear";
  const ranked: ChannelModelRow[] = [...comparison.rows].sort((a, b) => b.credited[orderKey] - a.credited[orderKey]);
  const shown = ranked.slice(0, SHOWN_CHANNELS);
  const data = shown.map((row) => ({ name: row.name, ...row.credited }));

  return (
    <ChartCard
      title="Credit by channel under each model"
      basis={`Conversions credited to each channel under the five models, ${periodText}. A model moves credit between channels and every one reaches the same total.`}
      action={
        <CountChip>
          {shown.length < ranked.length ? `Top ${shown.length} of ${ranked.length} channels` : plural(ranked.length, "channel")}
        </CountChip>
      }
      legend={ATTRIBUTION_MODELS.map((model, index) => ({
        label: model.key === defaultModelKey ? `${model.label} (default)` : model.label,
        colour: CHART_SERIES[index % CHART_SERIES.length],
        value: exact(comparison.totals[model.key]),
      }))}
      footnote="The figure after each model is its total across every channel, not only the channels drawn."
    >
      <div style={{ height: Math.max(200, shown.length * 72) }} aria-label="Conversions credited by channel under each attribution model">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }} barGap={1}>
            <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
            <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={fmtCompact} />
            <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={140} />
            <Tooltip formatter={(value: number) => exact(value)} />
            {ATTRIBUTION_MODELS.map((model, index) => (
              <Bar
                key={model.key}
                isAnimationActive={false}
                dataKey={model.key}
                name={model.label}
                fill={CHART_SERIES[index % CHART_SERIES.length]}
                radius={[0, 3, 3, 0]}
                barSize={8}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
