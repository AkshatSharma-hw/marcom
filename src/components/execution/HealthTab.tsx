/** FR-7.1.04. Health by campaign and by brand, the alerts raised, and the change log. */

import { useState } from "react";
import { Activity, BellRing, Building2, CheckCircle2, Clock, History, Layers, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import {
  HEALTH_RULE_TEXT, HEALTH_RULE_VERSION, MASKED_LABEL, PMO_ROLE, healthByBrand, lateAlertRows,
  type BrandHealth, type HealthLogEntry, type HealthStatus, type LateAlertRow,
} from "@/data/enterprise/execution";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { healthFilterTone } from "./healthTone";
import { HealthBadge, Masked, NoCampaigns, NoneInFilter, ReasonList, Section } from "./shared";
import type { ExecutionEnv, ExecutionRow } from "./useExecutionEnv";

type HealthFilter = "all" | HealthStatus;

export function HealthTab({ env, onOpenBoard }: { env: ExecutionEnv; onOpenBoard: () => void }) {
  const [filter, setFilter] = useState<HealthFilter>("all");
  /* An agency's tiles are masked, so the same totals are not restated to it
     here: it gets the list and its own health filter, and no cards. */
  const showTotals = env.agency === null;
  const withHealth = (status: HealthStatus) => env.rows.filter((r) => r.health.status === status).length;
  const [onTrack, atRisk, late] = [withHealth("On track"), withHealth("At risk"), withHealth("Late")];
  const healthRows = filter === "all" ? env.rows : env.rows.filter((r) => r.health.status === filter);
  const brandRows = healthByBrand(env.rows);
  const visible = new Set(env.rows.map((r) => r.id));
  const alerts = lateAlertRows(env.healthLog.records, env.notifications.records).filter((a) => visible.has(a.campaignId));
  const changes = env.healthLog.records.filter((e) => visible.has(e.campaignId));
  /* EXEC-007: people are named by who they are, with no "(PMO)". */
  const recipient = (id: string) => env.personName(id);

  const budgetText = (r: ExecutionRow) => (r.health.variancePct === null ? "No plan" : `${r.health.variancePct.toFixed(1)}%`);

  const columns: Column<ExecutionRow>[] = [
    { key: "name", label: "Campaign", sort: (r) => r.campaign.name, csv: (r) => r.campaign.name, cell: (r) => <span className="font-medium">{r.campaign.name}</span> },
    { key: "health", label: "Health", sort: (r) => r.health.status, csv: (r) => r.health.status, cell: (r) => <HealthBadge status={r.health.status} /> },
    {
      key: "reasons", label: "Why",
      csv: (r) => r.health.reasons.filter((x) => env.budgetVisible(r.campaign) || x.kind !== "budget").map((x) => x.text).join(" "),
      cell: (r) => <ReasonList reasons={r.health.reasons} budgetVisible={env.budgetVisible(r.campaign)} />,
    },
    {
      key: "next", label: "Next milestone", sort: (r) => r.health.next?.dueOn ?? "", csv: (r) => r.health.next?.name ?? "",
      cell: (r) => (r.health.next ? <span className="text-xs">{r.health.next.name}, {fmtDateShort(r.health.next.dueOn)}</span> : null),
    },
    {
      key: "budget", label: "Forecast over plan", right: true,
      sort: (r) => (env.budgetVisible(r.campaign) ? (r.health.variancePct ?? 0) : 0),
      csv: (r) => (env.budgetVisible(r.campaign) ? budgetText(r) : MASKED_LABEL),
      cell: (r) => (env.budgetVisible(r.campaign) ? budgetText(r) : <Masked />),
    },
    { key: "owner", label: "Owner", sort: (r) => env.personName(r.campaign.ownerStakeholderId), csv: (r) => env.personName(r.campaign.ownerStakeholderId), cell: (r) => env.personName(r.campaign.ownerStakeholderId) },
  ];

  const logColumns: Column<HealthLogEntry>[] = [
    { key: "campaign", label: "Campaign", sort: (e) => env.campaignName(e.campaignId), csv: (e) => env.campaignName(e.campaignId), cell: (e) => env.campaignName(e.campaignId) },
    { key: "from", label: "From", csv: (e) => e.from, cell: (e) => <HealthBadge status={e.from} /> },
    { key: "to", label: "To", sort: (e) => e.to, csv: (e) => e.to, cell: (e) => <HealthBadge status={e.to} /> },
    { key: "reason", label: "Reason", csv: (e) => e.reason, cell: (e) => <span className="text-xs">{e.reason}</span> },
    { key: "at", label: "When", sort: (e) => e.at, csv: (e) => e.at, cell: (e) => <span className="whitespace-nowrap text-xs">{fmtStamp(e.at)} UTC</span> },
  ];

  /* EXEC-007: "Sent to <owner>, <Brand Manager>, <ABM>, <regional manager> and Chief Executive". */
  const RANK: Partial<Record<string, number>> = { "Brand Manager": 1, "Assistant Brand Manager": 2, "Regional Retail Manager": 3, [PMO_ROLE]: 9 };
  const rankOf = (alert: LateAlertRow, id: string) =>
    id === env.campaignOf(alert.campaignId)?.ownerStakeholderId ? 0 : RANK[env.db.stakeholders.find((s) => s.id === id)?.role ?? ""] ?? 5;
  const sentTo = (alert: LateAlertRow) => {
    const names = [...alert.recipientIds].sort((a, b) => rankOf(alert, a) - rankOf(alert, b)).map(recipient);
    return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names.join("");
  };
  const alertColumns: Column<LateAlertRow>[] = [
    { key: "campaign", label: "Campaign", sort: (a) => env.campaignName(a.campaignId), csv: (a) => env.campaignName(a.campaignId), cell: (a) => env.campaignName(a.campaignId) },
    { key: "message", label: "Alert", csv: (a) => a.message, cell: (a) => <span className="text-xs">{a.message}</span> },
    { key: "sent", label: "Sent to", csv: sentTo, cell: (a) => <span className="text-xs">{sentTo(a)}</span> },
    { key: "at", label: "When", sort: (a) => a.at, csv: (a) => a.at, cell: (a) => <span className="whitespace-nowrap text-xs">{fmtStamp(a.at)} UTC</span> },
  ];

  const share = (b: BrandHealth) => (b.onTrackPct === null ? "None" : `${b.onTrackPct.toFixed(1)}%`);
  const brandColumns: Column<BrandHealth>[] = [
    { key: "brand", label: "Brand", sort: (b) => env.brandName(b.id), csv: (b) => env.brandName(b.id), cell: (b) => env.brandName(b.id) },
    { key: "onTrack", label: "On track", right: true, sort: (b) => b.onTrack, csv: (b) => b.onTrack, cell: (b) => b.onTrack },
    { key: "atRisk", label: "At risk", right: true, sort: (b) => b.atRisk, csv: (b) => b.atRisk, cell: (b) => b.atRisk },
    { key: "late", label: "Late", right: true, sort: (b) => b.late, csv: (b) => b.late, cell: (b) => b.late },
    { key: "share", label: "On track share", right: true, sort: (b) => b.onTrackPct ?? 0, csv: share, cell: share },
  ];

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">Health rule v{HEALTH_RULE_VERSION}. {HEALTH_RULE_TEXT}</p>

      <Section
        title="Campaign health"
        icon={<Activity />}
        tone={!showTotals ? "neutral" : late + atRisk > 0 ? "warning" : "success"}
        summary={showTotals ? `${onTrack} on track · ${atRisk} at risk · ${late} late` : undefined}
        hint="Each campaign in view against the health rule, with the reasons behind its reading."
        actions={<SimulatedChip>The clock is fixed, so a missed date is simulated</SimulatedChip>}
      >
        {showTotals && env.rows.length > 0 && (
          <StatusFilterCards<HealthFilter>
            label="Filter campaigns by health"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: env.rows.length, icon: <Layers /> },
              { value: "On track", label: "On track", count: onTrack, tone: healthFilterTone("On track"), icon: <CheckCircle2 /> },
              { value: "At risk", label: "At risk", count: atRisk, tone: healthFilterTone("At risk"), icon: <TriangleAlert /> },
              { value: "Late", label: "Late", count: late, tone: healthFilterTone("Late"), icon: <Clock /> },
            ]}
          />
        )}
        {env.rows.length > 0 && healthRows.length === 0 ? (
          <NoneInFilter what={`campaigns are ${filter.toLowerCase()}`} onClear={() => setFilter("all")} />
        ) : (
          <DataList
            id="execution-health"
            rows={healthRows}
            outside={{ total: env.rows.length, active: filter !== "all", onClear: () => setFilter("all") }}
            columns={columns}
            text={(r) => r.campaign.name}
            statusOf={(r) => r.health.status}
            statusLabel="health"
            empty={<NoCampaigns env={env} hint="Each campaign's health shows here. Widen the scope to see more." />}
          />
        )}
      </Section>

      <Section
        title="Late alerts"
        icon={<BellRing />}
        tone={alerts.length > 0 ? "warning" : "neutral"}
        summary={showTotals ? plural(alerts.length, "alert") : undefined}
        hint="One alert per campaign each time it changes to late, sent to its owner, the Brand Manager, the Assistant Brand Manager, the regional retail manager and the Chief Executive, however many tasks are behind."
        actions={<SimulatedChip>In-app bell only, simulated delivery</SimulatedChip>}
      >
        <DataList
          id="execution-alerts"
          rows={alerts}
          columns={alertColumns}
          text={(a) => `${env.campaignName(a.campaignId)} ${a.message}`}
          empty={<EmptyState icon={BellRing} title="No campaign has gone late" hint="An alert appears here when a campaign changes to late." action={{ label: "Open the board", onClick: onOpenBoard }} />}
        />
      </Section>

      <Section
        title="Health by brand"
        icon={<Building2 />}
        summary={plural(brandRows.length, "brand")}
        hint={`Lead brands side by side, all on health rule v${HEALTH_RULE_VERSION}.`}
      >
        <DataList
          id="execution-brands"
          rows={brandRows}
          columns={brandColumns}
          text={(b) => env.brandName(b.id)}
          empty={<NoCampaigns env={env} hint="Lead brands compare here once campaigns are in view." />}
        />
      </Section>

      <Section
        title="Health changes"
        icon={<History />}
        summary={plural(changes.length, "change")}
        hint="Every change in a campaign's health, with the reason the rule gave for it."
      >
        <DataList
          id="execution-health-log"
          rows={changes}
          columns={logColumns}
          text={(e) => `${env.campaignName(e.campaignId)} ${e.reason}`}
          statusOf={(e) => e.to}
          statusLabel="new health"
          empty={<EmptyState icon={Activity} title="No health changes yet" hint="This list records every change in a campaign's health." action={{ label: "Open the board", onClick: onOpenBoard }} />}
        />
      </Section>
    </div>
  );
}
