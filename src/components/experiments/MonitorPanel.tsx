/**
 * FR-8.2.03. This panel is handed a `MonitorView`, which holds no conversions
 * and no rate per arm, so nothing here can put the effect in the DOM while it
 * is hidden.
 */

import { useState, type ReactNode } from "react";
import { EyeOff } from "lucide-react";
import { toast } from "sonner";
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { ChartCard } from "@/components/platform/ChartCard";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import {
  canApproveEarlyStop, canClose, fmtCount, fmtRate, hiddenLabel, monitorSeries, monitorView,
  validateStopReason,
} from "@/data/enterprise/experiments";
import type { LoopTest } from "@/data/enterprise/loop";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, fmtDateShort, plural } from "@/lib/format";
import { ErrorSummary, Field } from "./parts";
import type { ExperimentsEnv } from "./useExperiments";

const CHART_TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "hsl(var(--popover-foreground))",
} as const;

const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;

function Reading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-normal tabular-nums">{children}</div>
    </div>
  );
}

/** One measure per chart, so neither needs a second axis. */
function TrendChart(props: {
  title: string;
  /** What the line is, for the legend. */
  series: string;
  data: { date: string; value: number | null }[];
  format: (value: number) => string;
}) {
  const first = props.data[0]?.date;
  const last = props.data[props.data.length - 1]?.date;
  return (
    <ChartCard
      className="min-w-0 shadow-none"
      title={props.title}
      basis={`${plural(props.data.length, "weekly reading")}${first && last ? `, ${fmtDateShort(first)} to ${fmtDateShort(last)}` : ""}. Both arms together, so the line shows no effect.`}
      legend={[{ label: props.series, colour: CHART_PRIMARY }]}
    >
      <div className="h-36">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={props.data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="date" tick={AXIS_TICK} tickFormatter={fmtDateShort} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis tick={AXIS_TICK} tickFormatter={props.format} tickLine={false} axisLine={false} width={44} />
            <Tooltip
              contentStyle={CHART_TOOLTIP_STYLE}
              labelFormatter={(label) => fmtDateShort(String(label))}
              formatter={(value) => [props.format(Number(value)), props.title]}
            />
            <Line type="monotone" dataKey="value" stroke={CHART_PRIMARY} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function StopDialog(props: { test: LoopTest; env: ExperimentsEnv; request?: boolean; onClose: () => void }) {
  const { test, env, request, onClose } = props;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const submit = (): void => {
    const problem = request ? env.requestStop(test, reason) : env.stop(test, reason);
    setError(problem);
    if (problem) return;
    toast.success(request
      ? `Stop requested for ${test.id}. The owner and the CMO are told.`
      : `${test.id} stopped. Its partial results stay on the record.`);
    onClose();
  };
  if (request) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request a stop of {test.name}</DialogTitle>
            <DialogDescription>
              Only the test owner and the CMO stop a test. Your reason goes to both, and the test keeps running until one of them stops it.
            </DialogDescription>
          </DialogHeader>
          {error && <ErrorSummary messages={[error]} />}
          <Field id="stop-reason" label="Why stop it early" error={error}>
            <Textarea id="stop-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={submit}>Request stop</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Stop {test.name}</DialogTitle>
          <DialogDescription>
            Stopping ends the test for good. Exposure so far stays on the record with your reason. The estimate stays
            hidden until {fmtDateShort(test.endDate)}, unless the CMO approves the early stop.
          </DialogDescription>
        </DialogHeader>
        {error && <ErrorSummary messages={[error]} />}
        <Field id="stop-reason" label="Stop reason" error={error}>
          <Textarea id="stop-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep running
          </Button>
          <Button variant="destructive" onClick={submit}>
            Stop test
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MonitorPanel({ test, env }: { test: LoopTest; env: ExperimentsEnv }) {
  const [stopping, setStopping] = useState<"stop" | "request" | null>(null);
  const view = monitorView(test);
  const series = monitorSeries(test);
  const measure = env.kpiName(test.primaryKpiId);
  const canAct = env.canRun(test);

  return (
    <div className="space-y-3" data-testid="monitor-panel">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Reading label="Exposure, control">{fmtCount(view.controlExposed)}</Reading>
        <Reading label="Exposure, treatment">{fmtCount(view.treatmentExposed)}</Reading>
        <Reading label={`${measure}, both arms pooled`}>
          {view.keyMeasurePct === null ? "No exposure yet" : fmtRate(view.keyMeasurePct)}
        </Reading>
        <Reading label="Test day">
          {view.dayOfTest} of {view.lengthDays}
        </Reading>
      </div>

      <div className="space-y-1">
        <Progress value={view.progressPct} aria-label="Share of planned sample reached" />
        <p className="text-xs text-muted-foreground">
          {fmtCount(view.exposed)} of {fmtCount(view.plannedExposed)} planned, {fmtRate(view.progressPct)} of the sample
        </p>
      </div>

      {view.hiddenUntil && (
        <div data-testid="effect-hidden" className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="font-medium">Effect estimate: {hiddenLabel(test)}</p>
            <p className="text-xs text-muted-foreground">
              It stays hidden until the planned end date or an approved early stop, so nobody acts on a result part way
              through. The key measure pools both arms for the same reason.
            </p>
          </div>
        </div>
      )}

      {series.length > 1 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TrendChart
            title="Cumulative exposure, simulated feed"
            series="People exposed so far"
            data={series.map((p) => ({ date: p.date, value: p.exposed }))}
            format={fmtCompact}
          />
          <TrendChart
            title={`${measure}, both arms pooled, simulated feed`}
            series="Pooled rate to date"
            data={series.map((p) => ({ date: p.date, value: p.keyMeasurePct }))}
            format={fmtRate}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {env.mayStop(test) && (
          <Button size="sm" variant="outline" onClick={() => setStopping("stop")}>
            Stop test
          </Button>
        )}
        {env.mayRequestStop(test) && (
          <Button size="sm" variant="outline" onClick={() => setStopping("request")}>
            Request stop
          </Button>
        )}
        {canClose(test) && canAct && (
          <Button
            size="sm"
            onClick={() => {
              env.close(test);
              toast.success(`${test.id} is complete. Its result is now visible.`);
            }}
          >
            Close as complete
          </Button>
        )}
        {canApproveEarlyStop(test, env.role) && (
          <Button
            size="sm"
            onClick={() => {
              env.approveEarlyStop(test);
              toast.success(`Early stop approved for ${test.id}. The estimate is now visible.`);
            }}
          >
            Approve early stop
          </Button>
        )}
      </div>
      {test.status === "Stopped" && test.stopReason && (
        <p className="text-sm">
          <span className="text-muted-foreground">Stop reason: </span>
          {test.stopReason}
        </p>
      )}
      {stopping && <StopDialog test={test} env={env} request={stopping === "request"} onClose={() => setStopping(null)} />}
    </div>
  );
}
