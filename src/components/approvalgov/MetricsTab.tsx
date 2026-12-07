/** FR-X3.05. Cycle time, fast-track share and escalations by month, for the PMO. */

import { useMemo } from "react";
import { BarChart3, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Section } from "@/components/execution/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { fmtHours, fmtShare, type EscalationRecord, type MonthlyMetric } from "@/data/enterprise/approvalGov";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtStamp, plural } from "@/lib/format";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";

const SURFACE = "hsl(var(--background))";

function CycleTip({ active, payload }: { active?: boolean; payload?: { payload: MonthlyMetric }[] }) {
  const m = payload?.[0]?.payload;
  if (!active || !m) return null;
  return (
    <div className="rounded-md border bg-popover px-2 py-1.5 text-xs text-popover-foreground shadow-sm">
      <p className="font-medium">{m.label}</p>
      <p className="tabular-nums">{fmtHours(m.netHours)} excluding the requester's wait</p>
      <p className="tabular-nums text-muted-foreground">{fmtHours(m.grossHours)} including it</p>
      <p className="tabular-nums text-muted-foreground">{m.decided} decided</p>
    </div>
  );
}

function CycleChart({ monthly }: { monthly: readonly MonthlyMetric[] }) {
  const data = useMemo(() => monthly.map((m) => ({ ...m, net: Number(m.netHours.toFixed(1)), gross: Number(m.grossHours.toFixed(1)) })), [monthly]);
  const [first, last] = [monthly[0], monthly[monthly.length - 1]];
  const decided = monthly.reduce((sum, m) => sum + m.decided, 0);
  return (
    <div data-testid="cycle-chart">
      <ChartCard
        title="Approval cycle time by month, in mean hours"
        basis={`Raised to decided, by the month of the decision. ${first.label}${last.id !== first.id ? ` to ${last.label}` : ""}, ${decided} decided in this scope.`}
        action={<CountChip>{plural(monthly.length, "month")}</CountChip>}
        legend={[
          { label: "Excluding the requester's wait", colour: CHART_PRIMARY },
          { label: "Including it", colour: CHART_MUTED },
        ]}
        footnote="Hover a bar for the exact hours and the number decided that month."
      >
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: CHART_MUTED }} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis width={36} tick={{ fontSize: 11, fill: CHART_MUTED }} tickLine={false} axisLine={false} />
              <Tooltip content={<CycleTip />} cursor={{ fill: CHART_MUTED, fillOpacity: 0.08 }} />
              <Bar dataKey="net" name="Excluding the requester's wait" fill={CHART_PRIMARY} radius={[6, 6, 0, 0]} maxBarSize={22} stroke={SURFACE} isAnimationActive={false} />
              <Bar dataKey="gross" name="Including it" fill={CHART_MUTED} fillOpacity={0.45} radius={[6, 6, 0, 0]} maxBarSize={22} stroke={SURFACE} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>
    </div>
  );
}

export function MetricsTab({ env, onOpenQueue }: { env: ApprovalGovEnv; onOpenQueue: () => void }) {
  const { gov } = env;
  const monthly = [...env.monthly].reverse();

  const months: Column<MonthlyMetric>[] = [
    { key: "month", label: "Month", sort: (m) => m.id, csv: (m) => m.label, cell: (m) => <span className="font-medium">{m.label}</span> },
    { key: "decided", label: "Decided", right: true, sort: (m) => m.decided, csv: (m) => m.decided, cell: (m) => m.decided },
    { key: "net", label: "Cycle time", right: true, sort: (m) => m.netHours, csv: (m) => m.netHours.toFixed(1), cell: (m) => fmtHours(m.netHours) },
    { key: "gross", label: "With the requester's wait", right: true, sort: (m) => m.grossHours, csv: (m) => m.grossHours.toFixed(1), cell: (m) => fmtHours(m.grossHours) },
    { key: "fast", label: "On the fast track", right: true, sort: (m) => m.fastTrack, csv: (m) => m.fastTrack, cell: (m) => m.fastTrack },
    { key: "share", label: "Fast-track share", right: true, sort: (m) => m.fastTrackShare, csv: (m) => fmtShare(m.fastTrackShare), cell: (m) => fmtShare(m.fastTrackShare) },
    { key: "escalations", label: "Escalations", right: true, sort: (m) => m.escalations, csv: (m) => m.escalations, cell: (m) => m.escalations },
  ];

  const escalations: Column<EscalationRecord>[] = [
    { key: "title", label: "Item", sort: (e) => e.title, csv: (e) => e.title, cell: (e) => <><span className="block font-medium">{e.title}</span><span className="font-mono text-xs text-muted-foreground">{e.rowId}</span></> },
    { key: "brand", label: "Brand", sort: (e) => gov.brandName(e.brandId), csv: (e) => gov.brandName(e.brandId), cell: (e) => gov.brandName(e.brandId) },
    { key: "from", label: "Reviewer", sort: (e) => gov.personName(e.fromStakeholderId), csv: (e) => gov.personName(e.fromStakeholderId), cell: (e) => gov.personName(e.fromStakeholderId) },
    { key: "to", label: "Escalated to", sort: (e) => gov.personName(e.toStakeholderId), csv: (e) => gov.personName(e.toStakeholderId), cell: (e) => gov.personName(e.toStakeholderId) },
    { key: "raised", label: "Past deadline", sort: (e) => e.raisedAt, csv: (e) => e.raisedAt, cell: (e) => <span className="whitespace-nowrap text-xs tabular-nums">{fmtStamp(e.raisedAt)} UTC</span> },
  ];

  return (
    <div className="space-y-4">
      <Section title="Monthly report" hint="Time an item spent waiting for the requester is left out of the cycle time. The second column keeps it in, so the difference can be seen. Each governed item counts once, not once per reviewer.">
        {env.monthly.length > 0 && <CycleChart monthly={env.monthly} />}
        <DataList
          id="approvalgov-monthly"
          rows={monthly}
          columns={months}
          text={(m) => m.label}
          empty={<EmptyState icon={BarChart3} title="No approvals decided in this scope" hint="The monthly report starts when the first approval here is decided." action={{ label: "Open the queue", onClick: onOpenQueue }} />}
        />
      </Section>
      <Section title="Escalations" hint="Each reviewer who did not respond by the deadline, and the manager it went to. The manager can then decide in their place.">
        <DataList
          id="approvalgov-escalations"
          rows={env.scopedEscalations}
          columns={escalations}
          text={(e) => `${e.title} ${gov.personName(e.fromStakeholderId)}`}
          empty={<EmptyState icon={TrendingUp} title="No escalations in this scope" hint="A reviewer who misses a deadline is listed here with the manager it went to." action={{ label: "Open the queue", onClick: onOpenQueue }} />}
        />
      </Section>
    </div>
  );
}
