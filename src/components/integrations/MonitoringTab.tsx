/**
 * FR-X7.03. Failures, latency and row counts against thresholds, with a trend per
 * connector. The failure alert is shown here, not raised: `ConnectorAlertWatcher`
 * in the app shell raises it once.
 */

import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { BAR_LABEL } from "@/components/platform/chartKit";
import { Cable, ChevronRight, Gauge, History } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { DataList, type Column } from "@/components/programs/DataList";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Card, CardContent } from "@/components/ui/card";
import type { Connector } from "@/data/enterprise/customerData";
import {
  integrationTiles, runTrend, thresholdReadings,
  type ConnectorRun, type ConnectorThreshold, type RunTrend, type ThresholdReading,
} from "@/data/enterprise/integrations";
import { CHART_DESTRUCTIVE, CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RunSheet } from "./RunSheet";
import { AlertBadge, ConnectorPicker, ConnectorStatusBadge, FailureNotice, RunOutcomeBadge } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

const CHART_TOOLTIP_STYLE = {
  background: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 6,
  fontSize: 12,
  color: "hsl(var(--popover-foreground))",
} as const;
const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;
const FAILED_FILL = CHART_DESTRUCTIVE;

const tickOf = (at: string): string => `${fmtDateShort(at)} ${at.slice(11, 16)}`;

/* Two charts, not one with two scales: rows and seconds share no axis. The axes
   stretch to the limit, or a limit above every run would never be drawn. */
function RunCharts({ trend, threshold }: { trend: RunTrend; threshold: ConnectorThreshold }) {
  const axis = { dataKey: "at", tickFormatter: tickOf, tick: AXIS_TICK, tickLine: false, axisLine: false, minTickGap: 48 } as const;
  /* Replays are left out of the trend, so the window is the sync runs, not the whole log. */
  const windowChip = <CountChip>{plural(trend.points.length, "sync run")}, oldest first</CountChip>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <ChartCard
        className="shadow-none"
        title="Rows per run"
        basis={`Dashed line: minimum of ${threshold.minRowsPerRun}. A red or missing bar is a failed run.`}
        action={windowChip}
        legend={[
          { label: "Rows handled by the run", colour: CHART_PRIMARY },
          { label: "Failed run", colour: FAILED_FILL },
          { label: "Minimum rows per run", colour: CHART_MUTED, value: threshold.minRowsPerRun },
        ]}
      >
        <div className="h-40" data-testid="rows-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={trend.points} margin={{ top: 18, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis {...axis} />
              <YAxis width={28} tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                labelFormatter={(at) => `${fmtStamp(String(at))} UTC`}
                formatter={(value, _name, item) => [`${value}${item.payload.failed ? ", failed run" : ""}`, "Rows"]}
              />
              <ReferenceLine y={threshold.minRowsPerRun} ifOverflow="extendDomain" stroke={CHART_MUTED} strokeDasharray="4 4" />
              <Bar dataKey="rows" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                {trend.points.map((p) => <Cell key={p.id} fill={p.failed ? FAILED_FILL : CHART_PRIMARY} />)}
                <LabelList dataKey="rows" position="top" {...BAR_LABEL} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>
      <ChartCard
        className="shadow-none"
        title="Latency per run"
        basis={`Dashed line: limit of ${threshold.maxLatencySeconds} seconds.`}
        action={windowChip}
        legend={[
          { label: "Latency in seconds", colour: CHART_PRIMARY },
          { label: "Latency limit", colour: CHART_MUTED, value: `${threshold.maxLatencySeconds}s` },
        ]}
      >
        <div className="h-40" data-testid="latency-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trend.points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis {...axis} />
              <YAxis width={36} tick={AXIS_TICK} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                labelFormatter={(at) => `${fmtStamp(String(at))} UTC`}
                formatter={(value) => [`${value}s`, "Latency"]}
              />
              <ReferenceLine y={threshold.maxLatencySeconds} ifOverflow="extendDomain" stroke={CHART_MUTED} strokeDasharray="4 4" />
              <Line type="monotone" dataKey="latencySeconds" stroke={CHART_PRIMARY} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>
    </div>
  );
}

type HistoryView = "grid" | "log";

/** What a run did, in one line, built from the run's own stored fields. */
const logMessage = (run: ConnectorRun): string =>
  run.outcome === "Failed"
    ? `${run.kind} run ${run.id} failed after ${run.latencySeconds}s: ${run.error ?? "no error recorded"}`
    : `${run.kind} run ${run.id} read ${run.rowsRead} rows in ${run.latencySeconds}s: ${run.rowsWritten} written, ${run.rowsSkipped} skipped as duplicates`;

/** The same runs as the grid, as a log: time, a level tag and a monospace message, newest first. */
function RunLog({ runs, onOpen }: { runs: readonly ConnectorRun[]; onOpen: (runId: string) => void }) {
  if (runs.length === 0) return <p className="text-sm text-muted-foreground">No runs on record for this connector.</p>;
  return (
    <div className="space-y-2">
      <ol className="max-h-96 divide-y overflow-y-auto rounded-md border" data-testid="run-log">
        {runs.map((run) => {
          const failed = run.outcome === "Failed";
          return (
            <li key={run.id} className="flex items-start gap-3 px-3 py-1.5 text-xs transition-colors hover:bg-muted/50">
              <time dateTime={run.startedAt} className="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                {fmtStamp(run.startedAt)} UTC
              </time>
              <span
                className={cn(
                  "w-12 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-medium leading-none",
                  failed ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success",
                )}
              >
                {failed ? "ERROR" : "INFO"}
              </span>
              <span className="min-w-0 flex-1 break-words font-mono">{logMessage(run)}</span>
              <button
                type="button"
                aria-label={`Open run ${run.id}`}
                className="shrink-0 rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpen(run.id)}
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground tabular-nums">Showing {runs.length} of {plural(runs.length, "run")}, newest first.</p>
    </div>
  );
}

function Reading({ reading }: { reading: ThresholdReading }) {
  return (
    <span className={reading.breached ? "text-destructive" : undefined}>
      {reading.valueText}
      <span className="ml-1 text-xs text-muted-foreground">{reading.breached ? "Breached. " : ""}{reading.limitText}</span>
    </span>
  );
}

function ConnectorMonitor({ env, connector }: { env: IntegrationsEnv; connector: Connector }) {
  const runs = env.runsFor(connector.id);
  const threshold = env.thresholdOf(connector.id);
  const trend = runTrend(runs);
  const alert = env.alertOf(connector);
  /* View state only: which shape the history takes, and which run is open. */
  const [view, setView] = useState<HistoryView>("grid");
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const openRun = runs.find((r) => r.id === openRunId);
  const failedRuns = runs.filter((r) => r.outcome === "Failed").length;

  const columns: Column<ConnectorRun>[] = [
    { key: "at", label: "Started", cell: (r) => <span className="whitespace-nowrap text-xs">{fmtStamp(r.startedAt)} UTC</span>, sort: (r) => r.startedAt, csv: (r) => r.startedAt },
    { key: "kind", label: "Kind", cell: (r) => r.kind, sort: (r) => r.kind, csv: (r) => r.kind },
    { key: "outcome", label: "Outcome", cell: (r) => <RunOutcomeBadge outcome={r.outcome} />, sort: (r) => r.outcome, csv: (r) => r.outcome },
    { key: "latency", label: "Latency (s)", cell: (r) => r.latencySeconds, sort: (r) => r.latencySeconds, csv: (r) => r.latencySeconds, right: true },
    { key: "read", label: "Rows read", cell: (r) => r.rowsRead, sort: (r) => r.rowsRead, csv: (r) => r.rowsRead, right: true },
    { key: "written", label: "Rows written", cell: (r) => r.rowsWritten, sort: (r) => r.rowsWritten, csv: (r) => r.rowsWritten, right: true },
    { key: "skipped", label: "Skipped as duplicates", cell: (r) => r.rowsSkipped, sort: (r) => r.rowsSkipped, csv: (r) => r.rowsSkipped, right: true },
    { key: "error", label: "Error", cell: (r) => <span className="text-xs">{r.error ?? ""}</span>, csv: (r) => r.error ?? "" },
    {
      key: "open",
      label: "Open",
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open run ${r.id}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setOpenRunId(r.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <Card data-testid="connector-monitor">
      <CardContent className="space-y-4 p-4">
        {env.needsRecoveryFor(connector) && <FailureNotice env={env} connector={connector} />}

        <div className="space-y-1 text-sm" data-testid="alert-state">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Failure alert:</span>
            <AlertBadge state={alert.state} />
            <span className="text-xs text-muted-foreground">{alert.detail}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {plural(alert.count, "alert")} on record for this connector. A repeat failure adds none. Alerts due now, across all connectors: {env.alertsDue.length}.
          </p>
        </div>

        {/* ADMIN-002: a failed run is simulated from Administration > Demo controls. */}
        <p className="text-xs text-muted-foreground">
          Failed status and the alert need more than {plural(threshold.maxConsecutiveFailures, "failure")} in a row.
        </p>

        <p className="text-sm" data-testid="trend-text">{trend.text}</p>
        <RunCharts trend={trend} threshold={threshold} />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading
            className="min-w-0 flex-1"
            icon={<History />}
            title="Run history"
            tone={failedRuns > 0 ? "destructive" : "neutral"}
            summary={`${plural(runs.length, "run")} on record · ${failedRuns} failed`}
          />
          <SegmentedToggle<HistoryView>
            label="Run history view"
            value={view}
            onChange={setView}
            options={[{ value: "grid", label: "Grid" }, { value: "log", label: "Log" }]}
          />
        </div>
        {view === "log" ? (
          <RunLog runs={runs} onOpen={setOpenRunId} />
        ) : (
          <DataList
            id="runs"
            rows={runs}
            columns={columns}
            text={(r) => [r.kind, r.outcome, r.error ?? ""].join(" ")}
            statusOf={(r) => r.outcome}
            statusLabel="outcomes"
            empty={<p className="text-sm text-muted-foreground">No runs on record for this connector.</p>}
          />
        )}
        {openRun && <RunSheet env={env} run={openRun} onClose={() => setOpenRunId(null)} />}
      </CardContent>
    </Card>
  );
}

export function MonitoringTab(props: {
  env: IntegrationsEnv;
  connector?: Connector;
  onPick: (connectorId: string) => void;
  onOpenTab: (tab: string) => void;
}) {
  const { env, connector, onPick, onOpenTab } = props;
  const readingsOf = (c: Connector) => thresholdReadings(env.runsFor(c.id), env.thresholdOf(c.id));
  const breaches = (c: Connector) => readingsOf(c).filter((r) => r.breached).length;
  const inBreach = env.scoped.filter((c) => breaches(c) > 0).length;

  const reading = (key: string, label: string, index: number): Column<Connector> => ({
    key,
    label,
    cell: (c) => <Reading reading={readingsOf(c)[index]} />,
    sort: (c) => readingsOf(c)[index].value ?? -1,
    csv: (c) => readingsOf(c)[index].valueText,
  });

  const columns: Column<Connector>[] = [
    {
      key: "name",
      label: "Connector",
      cell: (c) => <button type="button" className="text-left text-info underline-offset-2 hover:underline" onClick={() => onPick(c.id)}>{c.name}</button>,
      sort: (c) => c.name,
      csv: (c) => c.name,
    },
    { key: "status", label: "Status", cell: (c) => <ConnectorStatusBadge status={c.status} />, sort: (c) => c.status, csv: (c) => c.status },
    reading("failures", "Consecutive failures", 0),
    reading("latency", "Latency", 1),
    reading("rows", "Rows per run", 2),
    { key: "breaches", label: "Breaches", cell: breaches, sort: breaches, csv: breaches, right: true },
    { key: "alert", label: "Alert", cell: (c) => <AlertBadge state={env.alertOf(c).state} />, sort: (c) => env.alertOf(c).state, csv: (c) => env.alertOf(c).state },
  ];

  if (!connector) {
    return <EmptyState icon={Cable} title="No connector in this scope. Monitoring tracks each connector's runs against its thresholds." action={{ label: "Open the registry", onClick: () => onOpenTab("registry") }} />;
  }

  return (
    <div className="space-y-4">
      {/* Two across until xl: at four across a tile is 163px at 1024px, and
          "Healthy connectors" beside its status pill needs more than that. */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {integrationTiles(env.scoped, env.scopedRuns).map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>
      <SectionHeading
        icon={<Gauge />}
        title="Thresholds by connector"
        tone={inBreach > 0 ? "destructive" : "success"}
        summary={`${inBreach} of ${plural(env.scoped.length, "connector")} in breach`}
      />
      <DataList
        id="thresholds"
        rows={env.scoped}
        columns={columns}
        text={(c) => c.name}
        statusOf={(c) => c.status}
        statusLabel="statuses"
        empty={null}
      />
      <div className="flex flex-wrap items-center gap-2">
        <ConnectorPicker connectors={env.scoped} value={connector.id} onChange={onPick} />
        <span className="text-xs text-muted-foreground">Run history and trend for this connector. The log holds its last 36 runs.</span>
      </div>
      <ConnectorMonitor key={connector.id} env={env} connector={connector} />
    </div>
  );
}
