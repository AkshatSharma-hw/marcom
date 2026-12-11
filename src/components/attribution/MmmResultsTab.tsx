/** FR-8.1.04. Contribution with intervals, response curves and the comparison with MTA. */

import { useState } from "react";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, ErrorBar, Line, ReferenceDot, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { BarChart3, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList } from "@/components/programs/shared";
import { ConfidenceChip } from "@/components/scorecard/GovernedKpiTile";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  MMM_CONFIDENCE_PCT, RECONCILIATION_LEVEL_PTS, compareMmmWithMta, currentRun, defaultModelOf, figureConfidence, figureKpi,
  mmmFigure, modelLabel, responseCurve, runsNewestFirst,
  type MmmChannelResult, type MtaComparisonRow,
} from "@/data/enterprise/attribution";
import { MASK } from "@/data/enterprise/accessMasking";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, fmtStamp, plural } from "@/lib/format";
import { pct } from "./format";
import { INSET_CHART, Money, RunStatusBadge, SetPicker, SignalBadge } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

export function MmmResultsTab(props: { env: AttributionEnv; setId: string; onSet: (id: string) => void; onOpenRun: () => void }) {
  const { env, setId, onSet, onOpenRun } = props;
  const [pickedRun, setPickedRun] = useState("");
  const [pickedChannel, setPickedChannel] = useState("");
  const set = env.visibleSets.find((s) => s.id === setId);
  const ownRuns = runsNewestFirst(env.runs.records.filter((r) => r.inputSetId === setId));
  const run = ownRuns.find((r) => r.id === pickedRun) ?? currentRun(env.runs.records, setId);

  if (!set || !run) {
    return (
      <div className="space-y-4">
        {set && <div className="grid gap-3 md:grid-cols-3"><SetPicker env={env} value={set.id} onChange={onSet} /></div>}
        <EmptyState icon={BarChart3} title="This set has no model run." hint="Results show here once the model has run. A set with missing spend weeks has to be completed first." action={{ label: "Open MMM run", onClick: onOpenRun }} />
      </div>
    );
  }

  const money = (value: number) => env.money(value, run.currency);
  const model = env.modelOf(run.brandId);
  const label = figureConfidence({ kind: "MMM", kpiId: figureKpi(model, env.dictionary)?.kpiId ?? "", brandId: run.brandId, manualLabel: null }, env.tests);
  const defaultKey = defaultModelOf(env.settings.records, run.brandId, model);
  const comparison = compareMmmWithMta({ run, mtaCredit: env.mtaCreditFor(run.brandId), modelName: modelLabel(defaultKey), nameOf: env.channelName });
  const flagged = comparison.filter((r) => r.flagged).length;

  /* Report R62: spend, and every figure spend can be worked back from, masked together for a
     reader without spend rights: on screen, in the sort (an order would leak them) and in the CSV. */
  const hidden = env.spendHidden;
  const fig = (r: MmmChannelResult, field: Parameters<typeof mmmFigure>[1]) => mmmFigure(r, field, hidden);
  const contributionColumns: Column<MmmChannelResult & { id: string }>[] = [
    { key: "channel", label: "Channel", cell: (r) => <span className="font-medium">{env.channelName(r.channelId)}</span>, sort: (r) => env.channelName(r.channelId), csv: (r) => env.channelName(r.channelId) },
    { key: "spend", label: "Spend", right: true, money: run.currency, cell: (r) => <Money value={r.spend} currency={run.currency} hidden={hidden} />, sort: (r) => fig(r, "spend") ?? 0, csv: (r) => fig(r, "spend") ?? MASK },
    { key: "contribution", label: "Contribution", right: true, money: run.currency, cell: (r) => <Money value={r.contribution} currency={run.currency} hidden={hidden} />, sort: (r) => fig(r, "contribution") ?? 0, csv: (r) => fig(r, "contribution") ?? MASK },
    {
      key: "interval",
      label: `${MMM_CONFIDENCE_PCT}% interval`,
      right: true,
      cell: (r) => hidden
        ? <span data-testid="interval"><Money value={0} currency={run.currency} hidden /></span>
        : <span data-testid="interval" data-low={r.contributionLow} data-high={r.contributionHigh}><Money value={r.contributionLow} currency={run.currency} /> to <Money value={r.contributionHigh} currency={run.currency} /></span>,
      csv: (r) => (hidden ? MASK : `${r.contributionLow} to ${r.contributionHigh}`),
    },
    { key: "share", label: "Share of sales", right: true, cell: (r) => pct(r.sharePct), sort: (r) => r.sharePct, csv: (r) => pct(r.sharePct) },
    { key: "return", label: "Sales per unit of spend", right: true, cell: (r) => (hidden ? MASK : r.returnOnSpend.toFixed(2)), sort: (r) => fig(r, "returnOnSpend") ?? 0, csv: (r) => fig(r, "returnOnSpend") ?? MASK },
    { key: "signal", label: "Reading", cell: (r) => <SignalBadge signal={r.signal} />, sort: (r) => r.signal, csv: (r) => r.signal },
    { key: "label", label: "Label", cell: () => <ConfidenceChip label={label} />, csv: () => label ?? "" },
  ];
  const rows = run.channels.map((c) => ({ ...c, id: c.channelId }));
  const chart = [...run.channels]
    .sort((a, b) => b.contribution - a.contribution)
    .map((c) => ({
      name: env.channelName(c.channelId),
      contribution: c.contribution,
      error: [c.contribution - c.contributionLow, c.contributionHigh - c.contribution],
    }));

  const channel = run.channels.find((c) => c.channelId === pickedChannel) ?? [...run.channels].sort((a, b) => b.contribution - a.contribution)[0];
  const curve = channel ? responseCurve(channel, run.adstockDecay).map((p) => ({ ...p, band: [p.low, p.high] })) : [];
  const current = curve.find((p) => Math.abs(p.multiple - 1) < 1e-9);

  const compareColumns: Column<MtaComparisonRow>[] = [
    { key: "channel", label: "Channel", cell: (r) => <span className="font-medium">{r.name}</span>, sort: (r) => r.name, csv: (r) => r.name },
    { key: "mmm", label: "MMM share", right: true, cell: (r) => (r.mmmSharePct === null ? "Not in model" : pct(r.mmmSharePct)), sort: (r) => r.mmmSharePct ?? -1, csv: (r) => r.mmmSharePct ?? "" },
    { key: "mta", label: "MTA share", right: true, cell: (r) => (r.mtaSharePct === null ? "Not compared" : pct(r.mtaSharePct)), sort: (r) => r.mtaSharePct ?? -1, csv: (r) => r.mtaSharePct ?? "" },
    {
      key: "difference",
      label: "Difference, points",
      right: true,
      cell: (r) => (r.differencePts === null ? "Not compared" : `${r.differencePts >= 0 ? "+" : ""}${r.differencePts.toFixed(1)}`),
      sort: (r) => Math.abs(r.differencePts ?? 0),
      csv: (r) => r.differencePts ?? "",
    },
    {
      key: "flag",
      label: "Status",
      cell: (r) => (r.flagged
        ? <StatusBadge status="At risk"><span data-testid="reconcile-flag" className="inline-flex items-center gap-1"><TriangleAlert className="h-3 w-3" aria-hidden="true" /> Reconcile</span></StatusBadge>
        : r.differencePts === null ? <StatusBadge status="Draft">Not compared</StatusBadge> : <StatusBadge status="Completed">Within level</StatusBadge>),
      sort: (r) => (r.flagged ? 1 : 0),
      csv: (r) => (r.flagged ? "Reconcile" : "Within level"),
    },
    { key: "note", label: "Reconciliation note", cell: (r) => <span className="text-xs">{r.note}</span>, csv: (r) => r.note },
  ];

  return (
    <div className="space-y-4" data-testid="mmm-results" data-run={run.id}>
      <div className="grid gap-3 md:grid-cols-3">
        <SetPicker env={env} value={setId} onChange={(id) => { setPickedRun(""); onSet(id); }} />
        <PickList
          id="attribution-run"
          label="Model run"
          value={run.id}
          onChange={setPickedRun}
          options={ownRuns.map((r) => ({ value: r.id, label: `${fmtStamp(r.ranAt)}, ${r.status.toLowerCase()}` }))}
        />
      </div>

      <Card>
        <CardHeading
          title="Contribution by channel"
          right={
            <>
              <RunStatusBadge run={run} />
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Of {money(run.totalSales)} sales over {run.fit.observations} weeks, the baseline holds {money(run.baseSales)}. An interval that crosses zero means the data cannot tell the channel's effect from none.
          </p>
          <ChartCard
            className={INSET_CHART}
            title="Sales explained by each channel"
            basis={`Modelled sales contribution over ${plural(run.fit.observations, "week")}, largest first. The whisker on each bar is its ${MMM_CONFIDENCE_PCT}% interval.`}
            action={<CountChip>{plural(chart.length, "channel")}</CountChip>}
            legend={[
              { label: "Sales contribution", colour: CHART_PRIMARY },
              { label: `${MMM_CONFIDENCE_PCT}% interval whisker`, colour: CHART_MUTED },
            ]}
          >
            <div className="h-72" aria-label="Contribution by channel with intervals">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }}>
                  <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
                  <XAxis type="number" tick={env.spendHidden ? false : { fontSize: 11 }} tickFormatter={fmtCompact} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={140} />
                  <Tooltip formatter={(value: number) => (env.spendHidden ? MASK : money(value))} />
                  <ReferenceLine x={0} stroke={CHART_MUTED} />
                  <Bar isAnimationActive={false} dataKey="contribution" name="Contribution" fill={CHART_PRIMARY} radius={[0, 6, 6, 0]} barSize={12}>
                    <ErrorBar dataKey="error" width={4} strokeWidth={1.5} stroke={CHART_MUTED} direction="x" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
          <DataList
            id="attribution-contribution"
            rows={rows}
            columns={contributionColumns}
            text={(r) => env.channelName(r.channelId)}
            statusOf={(r) => r.signal}
            statusLabel="readings"
            empty={<p className="text-sm text-muted-foreground">This run used no channels. Check the spend inputs and run it again.</p>}
          />
        </CardContent>
      </Card>

      {channel && (
        <Card data-testid="response-curve">
          <CardHeading title="Response curve" className="pb-2" />
          <CardContent className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <PickList
                id="response-channel"
                label="Channel"
                value={channel.channelId}
                onChange={setPickedChannel}
                options={run.channels.map((c) => ({ value: c.channelId, label: env.channelName(c.channelId) }))}
              />
            </div>
            <ChartCard
              className={INSET_CHART}
              title={`Weekly sales response, ${env.channelName(channel.channelId)}`}
              basis={`Modelled weekly sales at each level of weekly spend on this channel, from the run of ${fmtStamp(run.ranAt)}.`}
              legend={[
                { label: "Weekly sales response", colour: CHART_PRIMARY },
                { label: `${MMM_CONFIDENCE_PCT}% interval band`, colour: CHART_MUTED },
              ]}
            >
              <div className="h-60" aria-label={`Weekly sales response for ${env.channelName(channel.channelId)}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={curve} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="weeklySpend" type="number" domain={["dataMin", "dataMax"]} tick={env.spendHidden ? false : { fontSize: 11 }} tickFormatter={fmtCompact} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtCompact} width={56} />
                    <Tooltip
                      labelFormatter={(value: number) => `Weekly spend ${env.spendMoney(value, run.currency)}`}
                      formatter={(value: number | number[]) => (Array.isArray(value) ? `${money(value[0])} to ${money(value[1])}` : money(value))}
                    />
                    <Area isAnimationActive={false} dataKey="band" name={`${MMM_CONFIDENCE_PCT}% interval`} stroke="none" fill={CHART_MUTED} fillOpacity={0.15} />
                    <Line isAnimationActive={false} type="monotone" dataKey="response" name="Weekly sales response" stroke={CHART_PRIMARY} strokeWidth={2} dot={false} />
                    {current && <ReferenceDot x={current.weeklySpend} y={current.response} r={5} fill={CHART_PRIMARY} stroke="hsl(var(--background))" strokeWidth={2} />}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
            <p className="text-xs text-muted-foreground">
              The dot is the average weekly spend of {env.spendMoney(channel.averageWeeklySpend, run.currency)}. The curve flattens because each extra unit of spend reaches fewer new people.
            </p>
          </CardContent>
        </Card>
      )}

      <Card data-testid="mta-comparison">
        <CardHeading
          title="Comparison with multi-touch attribution, all periods"
          right={
            <>
              {flagged > 0 ? <StatusBadge status="At risk">{flagged} to reconcile</StatusBadge> : <StatusBadge status="Completed">Within level</StatusBadge>}
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">
            MMM share against {modelLabel(defaultKey).toLowerCase()} credit, the brand's default, across the channels in the model. Attribution credit is added up across all periods, whatever period is picked. A difference above {RECONCILIATION_LEVEL_PTS} points is flagged with a note.
          </p>
          <DataList
            id="attribution-mta"
            rows={comparison}
            columns={compareColumns}
            text={(r) => r.name}
            empty={<p className="text-sm text-muted-foreground">There is nothing to compare yet. Rows show once a channel has spend in the model or touch-based credit.</p>}
          />
        </CardContent>
      </Card>
    </div>
  );
}
