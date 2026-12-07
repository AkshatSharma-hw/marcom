/** FR-3.3.03. Key events over time. The line and the totals read one timeline. */

import { useState } from "react";
import { LineChart as LineChartIcon } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { PickList } from "@/components/programs/shared";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  TIMELINE_PERIODS, behaviourTimeline, fmtCount, liveSeries, timelineTiles, type TimelinePeriodId,
} from "@/data/enterprise/personas";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, plural } from "@/lib/format";
import type { PersonasActions, PersonasEnv } from "./usePersonasEnv";

const ALL_EVENTS = "all";

export function TimelineTab(props: {
  env: PersonasEnv;
  actions: PersonasActions;
  personaId: string | null;
  brandId: string | null;
  onPick: (personaId: string, brandId: string) => void;
}) {
  const { env, actions, onPick } = props;
  const [periodId, setPeriodId] = useState<TimelinePeriodId>("8w");
  const [overlay, setOverlay] = useState(false);
  const [eventName, setEventName] = useState(ALL_EVENTS);

  const view = env.views.find((v) => v.id === props.personaId) ?? env.views[0];
  if (!view) {
    return <EmptyState icon={LineChartIcon} title="No persona is measured on a brand in this scope." action={{ label: "Open persona cards", onClick: () => actions.openTab("cards") }} />;
  }
  const brand = view.brands.find((b) => b.brandId === props.brandId) ?? view.brands[0];
  const available = liveSeries(view.id, brand.brandId, env.ctx);
  const picked = available.some((s) => s.eventName === eventName) ? eventName : ALL_EVENTS;
  const series = picked === ALL_EVENTS ? available : available.filter((s) => s.eventName === picked);

  /* The only place the figures are worked out. Everything below reads this. */
  const timeline = behaviourTimeline(series, periodId);
  const tiles = timelineTiles(timeline, view.unit, overlay, brand.behaviour.measuredOn);
  const period = TIMELINE_PERIODS.find((p) => p.id === periodId) ?? TIMELINE_PERIODS[0];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <PickList
          label="Persona"
          value={view.id}
          onChange={(id) => onPick(id, env.views.find((v) => v.id === id)?.brands[0]?.brandId ?? "")}
          options={env.views.map((v) => ({ value: v.id, label: v.persona.name }))}
        />
        <PickList
          label="Brand"
          value={brand.brandId}
          onChange={(id) => onPick(view.id, id)}
          options={view.brands.map((b) => ({ value: b.brandId, label: env.brandName(b.brandId) }))}
        />
        <PickList
          label="Key event"
          value={picked}
          onChange={setEventName}
          options={[
            { value: ALL_EVENTS, label: "All key events" },
            ...available.map((s) => ({ value: s.eventName, label: env.metricLabel(s.eventName) })),
          ]}
        />
        <PickList
          label="Period"
          value={periodId}
          onChange={(id) => setPeriodId(id as TimelinePeriodId)}
          options={TIMELINE_PERIODS.map((p) => ({ value: p.id, label: p.label }))}
        />
      </div>

      {available.length === 0 ? (
        <EmptyState
          icon={LineChartIcon}
          title={`No event data for ${view.persona.name} on ${env.brandName(brand.brandId)}, so its behaviour is typed.`}
          action={{ label: "Open events", onClick: () => actions.openTab("events") }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Switch id="timeline-overlay" checked={overlay} onCheckedChange={setOverlay} />
            <Label htmlFor="timeline-overlay" className="text-sm font-normal">Overlay the previous period</Label>
            <span className="text-xs text-muted-foreground" data-testid="timeline-window">{timeline.window}</span>
            <ExternalDataLabel feed="m3.3-weekly-events" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="timeline-totals">
            {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
          </div>

          <ChartCard
            title={`${series.length > 1 ? "Key events" : env.metricLabel(series[0].eventName)} per week`}
            basis={`${view.persona.name} on ${env.brandName(brand.brandId)}, ${period.label.toLowerCase()}: ${timeline.window}`}
            action={<CountChip>{plural(timeline.points.length, "week")}</CountChip>}
            legend={[
              { label: "This period", colour: CHART_PRIMARY },
              ...(overlay ? [{ label: "Previous period, dashed", colour: CHART_MUTED }] : []),
            ]}
            footnote="The table below lists the same weeks, with simulated weeks marked."
          >
            <div className="h-72 w-full" data-testid="timeline-chart" role="img" aria-label={`${series.length > 1 ? "Key events" : env.metricLabel(series[0].eventName)} per week, ${period.label.toLowerCase()}. The table below holds the same figures.`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={timeline.points} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="weekEnding" tickFormatter={fmtDateShort} tick={{ fontSize: 11 }} stroke={CHART_MUTED} tickLine={false} />
                  <YAxis tick={{ fontSize: 11 }} stroke={CHART_MUTED} tickLine={false} axisLine={false} width={44} />
                  <Tooltip
                    labelFormatter={(value) => `Week ending ${fmtDateShort(String(value))}`}
                    formatter={(value) => fmtCount(Number(value))}
                    contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 6, fontSize: 12 }}
                  />
                  <Line name="This period" type="monotone" dataKey="current" stroke={CHART_PRIMARY} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
                  {overlay && (
                    <Line name="Previous period" type="monotone" dataKey="previous" stroke={CHART_MUTED} strokeWidth={2} strokeDasharray="4 4" dot={false} connectNulls isAnimationActive={false} />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <div className="overflow-x-auto rounded-md border">
            <Table data-testid="timeline-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Week ending</TableHead>
                  <TableHead className="text-right">This period</TableHead>
                  {overlay && <TableHead className="text-right">Previous period</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {timeline.points.map((point) => (
                  <TableRow key={point.weekEnding}>
                    <TableCell>{fmtDateShort(point.weekEnding)}{point.simulated ? " (simulated)" : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtCount(point.current)}</TableCell>
                    {overlay && <TableCell className="text-right tabular-nums">{point.previous === null ? "No figure" : fmtCount(point.previous)}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
