/**
 * The two charts of the board pack.
 *
 * Each draws rows the pack's own tables already print, so a chart and the
 * table under it cannot disagree: the caller passes the same derived rows to
 * both. Attainment is drawn against a dashed line at 100%, which is the target
 * of every KPI by definition; budget is drawn as committed beside planned.
 */

import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { BAR_LABEL } from "@/components/platform/chartKit";

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, plural } from "@/lib/format";

const TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;

/** Enough rows to read on one printed page; the table under the chart holds them all. */
const SHOWN_KPIS = 10;

export interface AttainmentBar {
  id: string;
  /** KPI name, with its campaign where two campaigns share a KPI name. */
  label: string;
  /** Attainment as a percentage; 100 is on target. */
  attainmentPct: number;
}

export function AttainmentChart({ rows, meanPct }: { rows: readonly AttainmentBar[]; meanPct: number | null }) {
  /* Furthest from target first: that is the row a board asks about. */
  const ranked = [...rows].sort((a, b) => a.attainmentPct - b.attainmentPct);
  const shown = ranked.slice(0, SHOWN_KPIS);
  return (
    <ChartCard
      className="shadow-none"
      title="Attainment against target"
      basis="Each KPI's actual as a share of its target, on its own campaign's results to date, lowest first. The dashed line is the target."
      action={
        <CountChip>
          {shown.length < ranked.length ? `Lowest ${shown.length} of ${ranked.length}` : plural(ranked.length, "KPI result")}
        </CountChip>
      }
      legend={[
        { label: "Attainment", colour: CHART_PRIMARY, value: meanPct === null ? undefined : `${meanPct.toFixed(0)}% mean` },
        { label: "Target, 100%", colour: CHART_MUTED },
      ]}
    >
      <div style={{ height: Math.max(140, shown.length * 30 + 40) }} aria-label="KPI attainment against target">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={shown} layout="vertical" margin={{ top: 4, right: 40, bottom: 0, left: 8 }}>
            <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
            <XAxis
              type="number"
              tick={AXIS_TICK}
              tickFormatter={(value: number) => `${value.toFixed(0)}%`}
              axisLine={false}
              tickLine={false}
            />
            <YAxis type="category" dataKey="label" width={200} tick={AXIS_TICK} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
              contentStyle={TOOLTIP_STYLE}
              formatter={(value: number) => [`${value.toFixed(0)}%`, "Attainment"]}
            />
            <ReferenceLine x={100} stroke={CHART_MUTED} strokeDasharray="4 4" ifOverflow="extendDomain" />
            <Bar isAnimationActive={false} dataKey="attainmentPct" fill={CHART_PRIMARY} radius={[0, 6, 6, 0]} barSize={12}>
              <LabelList dataKey="attainmentPct" position="right" formatter={(value: number) => `${value.toFixed(0)}%`} {...BAR_LABEL} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

export interface BudgetBar {
  id: string;
  name: string;
  planned: number;
  committed: number;
}

export function BudgetChart({ rows, utilizationPct }: { rows: readonly BudgetBar[]; utilizationPct: number }) {
  return (
    <ChartCard
      className="shadow-none"
      title="Committed against planned"
      basis="Finance lines by business unit after applied moves, in the report scope: what is committed beside what is planned."
      action={<CountChip>{plural(rows.length, "business unit")}</CountChip>}
      legend={[
        { label: "Committed", colour: CHART_PRIMARY, value: `${utilizationPct.toFixed(0)}% of plan` },
        { label: "Planned", colour: CHART_MUTED },
      ]}
    >
      <div style={{ height: Math.max(140, rows.length * 44 + 40) }} aria-label="Committed against planned budget by business unit">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={[...rows]} layout="vertical" margin={{ top: 4, right: 24, bottom: 0, left: 8 }} barGap={2}>
            <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
            <XAxis type="number" tick={AXIS_TICK} tickFormatter={fmtCompact} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={160} tick={AXIS_TICK} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
              contentStyle={TOOLTIP_STYLE}
              formatter={(value: number, name: string) => [fmtCompact(value), name === "committed" ? "Committed" : "Planned"]}
            />
            <Bar isAnimationActive={false} dataKey="committed" fill={CHART_PRIMARY} radius={[0, 6, 6, 0]} barSize={12} />
            <Bar isAnimationActive={false} dataKey="planned" fill={CHART_MUTED} fillOpacity={0.35} radius={[0, 6, 6, 0]} barSize={12} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
