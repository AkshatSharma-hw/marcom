/** FR-2.2.06. Four measures against their thresholds, with one alert per crossing. */

import { useState } from "react";
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { CircleCheck, Gauge, ListChecks, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import {
  DATA_OWNER_ROLE, QUALITY_METRICS, dataOwnerId, fmtQuality, qualityAlertId, qualityReadings, qualityTile, qualityTrend,
  thresholdText,
  type QualityIncident, type QualityKey, type QualityMetric, type TrendPoint,
} from "@/data/enterprise/customers";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDate, plural } from "@/lib/format";
import { customerActions, type CustomersEnv } from "./useCustomersEnv";

function TrendLine({ metric, points }: { metric: QualityMetric; points: TrendPoint[] }) {
  const values = [...points.map((p) => p.value), metric.threshold];
  const pad = (Math.max(...values) - Math.min(...values)) * 0.15 || 1;
  return (
    <div className="h-16" role="img" aria-label={`${metric.name} trend, ${points.length} readings, threshold ${thresholdText(metric)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
          <YAxis hide domain={[Math.min(...values) - pad, Math.max(...values) + pad]} />
          <Tooltip
            formatter={(value: number) => [fmtQuality(metric.key, value), metric.name]}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ""}
            contentStyle={{ fontSize: 12 }}
          />
          <ReferenceLine y={metric.threshold} stroke={CHART_MUTED} strokeDasharray="4 4" />
          <Line type="monotone" dataKey="value" stroke={CHART_PRIMARY} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

type IncidentFilter = "all" | QualityIncident["status"];

export function QualityTab({ env }: { env: CustomersEnv }) {
  /* Which incidents the list is narrowed to. View state only. */
  const [incidentFilter, setIncidentFilter] = useState<IncidentFilter>("all");
  const lastRun = env.qualityRuns.records[0];
  const readings = qualityReadings({
    individuals: env.scoped.individuals,
    relationships: env.scoped.relationships,
    rules: env.rules.records,
    merges: env.merges.records,
    sources: env.scopedSources,
    pack: env.pack,
  });
  const ownerId = dataOwnerId(env.db.stakeholders);
  const metricName = (key: QualityKey) => QUALITY_METRICS.find((m) => m.key === key)?.name ?? key;
  const alerted = (i: QualityIncident) => env.notifications.records.some((n) => n.id === qualityAlertId(i.id));

  const refresh = () => {
    customerActions(env).refreshQuality();
    toast.success("Refreshed. A standing breach adds no new alert.");
  };

  const breached = readings.filter((r) => r.breached).length;
  const openCount = env.incidents.records.filter((i) => i.status === "Open").length;
  const closedCount = env.incidents.records.length - openCount;
  const shownIncidents =
    incidentFilter === "all" ? env.incidents.records : env.incidents.records.filter((i) => i.status === incidentFilter);

  const columns: Column<QualityIncident>[] = [
    { key: "metric", label: "Measure", sort: (i) => metricName(i.metric), csv: (i) => metricName(i.metric), cell: (i) => metricName(i.metric) },
    {
      key: "status",
      label: "Status",
      sort: (i) => i.status,
      csv: (i) => i.status,
      cell: (i) => <StatusBadge status={i.status === "Open" ? "Off track" : "Resolved"}>{i.status}</StatusBadge>,
    },
    { key: "value", label: "Reading", right: true, sort: (i) => i.value, csv: (i) => fmtQuality(i.metric, i.value), cell: (i) => fmtQuality(i.metric, i.value) },
    { key: "threshold", label: "Threshold", right: true, csv: (i) => fmtQuality(i.metric, i.threshold), cell: (i) => fmtQuality(i.metric, i.threshold) },
    { key: "opened", label: "Opened", sort: (i) => i.openedAt, csv: (i) => i.openedAt, cell: (i) => fmtDate(i.openedAt) },
    { key: "closed", label: "Closed", sort: (i) => i.closedAt ?? "", csv: (i) => i.closedAt ?? "", cell: (i) => (i.closedAt ? fmtDate(i.closedAt) : "Open") },
    {
      key: "alert",
      label: "Alert",
      csv: (i) => (alerted(i) ? `Sent to ${env.personName(ownerId)}` : "Not sent"),
      cell: (i) => (alerted(i) ? `Sent to ${env.personName(ownerId)}` : "Not sent"),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip>Simulated refresh</SimulatedChip>
        <span className="min-w-0 flex-1">
          Tiles follow the active scope. Alerts read the whole graph and go to the {DATA_OWNER_ROLE}, who stands in for the data owner.
          {env.qualityRuns.records.length > 0 && ` ${plural(env.qualityRuns.records.length, "refresh", "refreshes")} so far.`}
        </span>
        <Button size="sm" variant="outline" onClick={refresh}>
          <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" /> Refresh now
        </Button>
      </div>
      <SectionHeading
        icon={<Gauge />}
        title="Measures against their thresholds"
        tone={breached > 0 ? "destructive" : "success"}
        summary={`${readings.length - breached} of ${readings.length} within threshold · active scope`}
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {QUALITY_METRICS.map((metric) => {
          const reading = readings.find((r) => r.key === metric.key);
          if (!reading) return null;
          const points = qualityTrend(metric.key, reading.value, env.qualityRuns.records, env.pack);
          return (
            <GovernedKpiTile
              key={metric.key}
              {...qualityTile(metric, reading, points, lastRun?.at ?? DEMO_NOW_ISO)}
              footer={<TrendLine metric={metric} points={points} />}
            />
          );
        })}
      </div>
      <SectionHeading
        icon={<ListChecks />}
        title="Threshold incidents"
        tone={openCount > 0 ? "destructive" : "neutral"}
        summary={`${openCount} open · ${closedCount} closed · whole graph`}
      />
      {env.incidents.records.length > 0 && (
        <StatusFilterCards<IncidentFilter>
          label="Filter incidents by status"
          value={incidentFilter}
          onChange={setIncidentFilter}
          options={[
            { value: "all", label: "All incidents", count: env.incidents.records.length, icon: <ListChecks /> },
            { value: "Open", label: "Open", count: openCount, tone: "destructive", icon: <TriangleAlert /> },
            { value: "Closed", label: "Closed", count: closedCount, tone: "success", icon: <CircleCheck /> },
          ]}
        />
      )}
      <DataList
        id="quality-incidents"
        rows={shownIncidents}
        outside={{ total: env.incidents.records.length, active: incidentFilter !== "all", onClear: () => setIncidentFilter("all") }}
        columns={columns}
        text={(i) => metricName(i.metric)}
        statusOf={(i) => i.status}
        empty={
          env.incidents.records.length > 0 ? (
            <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              No incident is {incidentFilter.toLowerCase()}.{" "}
              <button type="button" className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setIncidentFilter("all")}>
                Show all incidents
              </button>
            </p>
          ) : (
            <EmptyState icon={ShieldCheck} title="No threshold has been crossed" hint="Each crossing is listed here, with the one alert it raised." />
          )
        }
      />
    </div>
  );
}
