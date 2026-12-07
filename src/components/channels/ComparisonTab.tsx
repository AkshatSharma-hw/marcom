/** FR-5.1.05. The current mix against a chosen period and the plan, all from `mixComparison`. */

import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList } from "@/components/programs/shared";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import {
  COMPARISON_PERIODS, CURRENT_MIX_PERIOD, comparisonTiles, fmtCost, fmtReach, fmtShare, mixComparison, reachUnit,
  type MixComparisonRow, type MixMeasures,
} from "@/data/enterprise/channels";
import { CHART_SERIES } from "@/lib/chartPalette";
import { plural } from "@/lib/format";
import type { ChannelsEnv } from "./useChannelsEnv";

type Column3 = "current" | "comparison" | "plan";

/* One order for the three columns, so each keeps its colour in the bars and in the legend. */
const SERIES: readonly Column3[] = ["current", "comparison", "plan"];

function ShareChart(props: { rows: MixComparisonRow[]; names: Record<Column3, string> }) {
  const { rows, names } = props;
  const data = rows.map((r) => ({
    name: r.channelName,
    current: r.current.sharePct,
    comparison: r.comparison.sharePct,
    plan: r.plan.sharePct,
  }));
  return (
    <div style={{ height: 72 + data.length * 44 }} role="img" aria-label="Share of spend by channel for the current mix, the chosen period and the plan">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap="22%" barGap={2}>
          <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" unit="%" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
          <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
          <Tooltip
            formatter={(value: number) => fmtShare(value)}
            contentStyle={{ backgroundColor: "hsl(var(--popover))", borderColor: "hsl(var(--border))", fontSize: 12 }}
            cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
          />
          {/* The chart keeps its own legend rather than the card's: it is drawn
              from the same series as the bars, so the two cannot drift. */}
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {SERIES.map((key, index) => (
            <Bar key={key} dataKey={key} name={names[key]} fill={CHART_SERIES[index]} radius={[0, 6, 6, 0]} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ComparisonTab({ env, onOpenTab }: { env: ChannelsEnv; onOpenTab: (tab: string) => void }) {
  const [periodId, setPeriodId] = useState<string>(COMPARISON_PERIODS[0].id);
  const comparison = mixComparison({
    facts: env.seed.periodFacts,
    rates: env.seed.planRates,
    lines: env.plan,
    channels: env.channels.records,
    brandId: env.brandId,
    periodId,
  });
  const tiles = comparisonTiles(comparison, reachUnit(env.model), env.currency);
  const names: Record<Column3, string> = {
    current: `Current (${CURRENT_MIX_PERIOD.label})`,
    comparison: comparison.periodLabel,
    plan: "Plan",
  };

  const columnsFor = (
    key: string,
    label: string,
    text: (m: MixMeasures) => string,
    value: (m: MixMeasures) => number | null,
  ): Column<MixComparisonRow>[] =>
    (["current", "comparison", "plan"] as const).map((column) => ({
      key: `${key}-${column}`,
      label: `${label}, ${names[column]}`,
      right: true,
      cell: (row) => text(row[column]),
      sort: (row) => value(row[column]) ?? -1,
      csv: (row) => text(row[column]),
    }));

  const columns: Column<MixComparisonRow>[] = [
    { key: "channel", label: "Channel", cell: (r) => r.channelName, sort: (r) => r.channelName, csv: (r) => r.channelName },
    ...columnsFor("reach", "Reach", (m) => fmtReach(m.reach), (m) => m.reach),
    ...columnsFor("cost", "Cost per reached target", (m) => fmtCost(m.costPerReached, env.currency), (m) => m.costPerReached),
    ...columnsFor("share", "Share", (m) => fmtShare(m.sharePct), (m) => m.sharePct),
  ];

  if (comparison.rows.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="The comparison shows once this brand has a mix"
        action={{ label: "Open the mix planner", onClick: () => onOpenTab("planner") }}
      />
    );
  }

  return (
    <div className="space-y-3 pt-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <PickList
            label="Compare with"
            value={periodId}
            onChange={setPeriodId}
            options={COMPARISON_PERIODS.map((p) => ({ value: p.id, label: p.label }))}
          />
        </div>
        <div className="max-w-2xl space-y-1.5 pb-2">
          <ExternalDataLabel feed="m5.1-delivered-mix" />
          <p className="text-xs text-muted-foreground">
            Current counts what is spent and committed in {CURRENT_MIX_PERIOD.label}. Periods are seeded facts. The plan is the live channel
            lines, with reach worked out from seeded planning rates.
          </p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="comparison-tiles">
        {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>
      <ChartCard
        title="Share of spend by channel"
        basis={`Each channel's share of ${env.brandName(env.brandId)}'s spend, as a percentage: what is spent and committed in ${CURRENT_MIX_PERIOD.label}, the same for ${comparison.periodLabel}, and the live plan.`}
        action={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <ExternalDataLabel feed="m5.1-delivered-mix" compact />
            <CountChip>{plural(comparison.rows.length, "channel")}</CountChip>
          </span>
        }
      >
        <ShareChart rows={comparison.rows} names={names} />
      </ChartCard>
      <DataList
        id="channels-comparison"
        rows={comparison.rows}
        columns={columns}
        text={(r) => r.channelName}
        empty={null}
      />
    </div>
  );
}
