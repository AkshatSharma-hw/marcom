/** FR-7.1.01. Every campaign record in view, with the gate that stops activation. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { MASKED_LABEL, focusAreaMissing, isCrossBrand, uncoveredPersonas } from "@/data/enterprise/execution";
import { fmtCurrency, fmtDateShort } from "@/lib/format";
import { CampaignWindows } from "./CampaignWindows";
import { HealthBadge, Masked, NoCampaigns } from "./shared";
import type { ExecutionEnv, ExecutionRow } from "./useExecutionEnv";

/** The records as a grid, or the same campaigns laid out on a calendar axis. */
type Layout = "list" | "timeline";

const LAYOUTS = [
  { value: "list", label: "List" },
  { value: "timeline", label: "Timeline" },
] as const;

export function CampaignsTab({ env, onOpen }: { env: ExecutionEnv; onOpen: (campaignId: string) => void }) {
  const [layout, setLayout] = useState<Layout>("list");
  const noFocus = (row: ExecutionRow) => focusAreaMissing(row.id, env.records.records, env.focusAreas);
  const reached = (row: ExecutionRow) => row.record.milestones.filter((m) => m.reachedOn).length;

  const columns: Column<ExecutionRow>[] = [
    {
      key: "name", label: "Campaign",
      sort: (r) => r.campaign.name, csv: (r) => r.campaign.name,
      cell: (r) => (
        <button type="button" className="rounded text-left font-medium transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(r.id)}>{r.campaign.name}</button>
      ),
    },
    {
      key: "brand", label: "Brand",
      sort: (r) => env.brandName(r.campaign.brandId),
      csv: (r) => [env.brandName(r.campaign.brandId), ...r.record.partnerBrandIds.map(env.brandName)].join("; "),
      cell: (r) => (
        <div className="space-y-0.5">
          <div>{env.brandName(r.campaign.brandId)}</div>
          {isCrossBrand(r.record) && (
            <div className="text-xs text-muted-foreground">Lead brand, with {r.record.partnerBrandIds.map(env.brandName).join(", ")}</div>
          )}
        </div>
      ),
    },
    {
      key: "status", label: "Status",
      sort: (r) => r.campaign.status, csv: (r) => r.campaign.status,
      cell: (r) => <StatusBadge status={r.campaign.status} />,
    },
    {
      key: "focus", label: "Focus area",
      sort: (r) => env.focusName(r.record.focusAreaId), csv: (r) => env.focusName(r.record.focusAreaId) || "None",
      cell: (r) => noFocus(r)
        ? <span className="text-xs text-destructive">No focus area: cannot go live</span>
        : env.focusName(r.record.focusAreaId),
    },
    {
      key: "goal", label: "Goal",
      sort: (r) => (env.agency ? "" : env.goalText(r.record.goalId)),
      csv: (r) => (env.agency ? MASKED_LABEL : env.goalText(r.record.goalId) || "None"),
      cell: (r) => (env.agency ? <Masked /> : <span className="text-xs">{env.goalText(r.record.goalId) || "None"}</span>),
    },
    {
      key: "owner", label: "Owner",
      sort: (r) => env.personName(r.campaign.ownerStakeholderId), csv: (r) => env.personName(r.campaign.ownerStakeholderId),
      cell: (r) => env.personName(r.campaign.ownerStakeholderId),
    },
    {
      key: "budget", label: "Budget link", right: true, money: HELD_CURRENCY,
      sort: (r) => (env.budgetVisible(r.campaign) ? r.health.planned : 0),
      csv: (r) => (env.budgetVisible(r.campaign) ? r.health.planned : MASKED_LABEL),
      cell: (r) => {
        if (!env.budgetVisible(r.campaign)) return <Masked />;
        if (!env.budgetLinked(r.id)) return <span className="text-xs text-muted-foreground">No budget line</span>;
        return <Link className="text-info underline" to="/planning">{fmtCurrency(r.health.planned)}</Link>;
      },
    },
    {
      key: "channels", label: "Channels",
      csv: (r) => env.channelsOf(r.id).join("; "),
      cell: (r) => <span className="text-xs">{env.channelsOf(r.id).join(", ") || "None yet"}</span>,
    },
    {
      key: "dates", label: "Dates",
      sort: (r) => r.campaign.startDate, csv: (r) => `${r.campaign.startDate} to ${r.campaign.endDate}`,
      cell: (r) => <span className="whitespace-nowrap text-xs">{fmtDateShort(r.campaign.startDate)} to {fmtDateShort(r.campaign.endDate)}</span>,
    },
    {
      key: "milestones", label: "Milestones",
      sort: reached, csv: (r) => `${reached(r)} of ${r.record.milestones.length}`,
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div>{reached(r)} of {r.record.milestones.length} reached</div>
          {r.record.milestones[0] && <Badge variant="outline" className="font-normal">{r.record.milestones[0].calendar}</Badge>}
        </div>
      ),
    },
    {
      key: "personas", label: "Persona cover",
      sort: (r) => uncoveredPersonas(r.record, env.tasks.records).length,
      csv: (r) => uncoveredPersonas(r.record, env.tasks.records).map(env.personaName).join("; ") || "All covered",
      cell: (r) => {
        const gaps = uncoveredPersonas(r.record, env.tasks.records);
        return gaps.length > 0
          ? <span className="text-xs text-warning">No task owner for {gaps.map(env.personaName).join(", ")}</span>
          : <span className="text-xs text-muted-foreground">All covered</span>;
      },
    },
    {
      key: "health", label: "Health",
      sort: (r) => r.health.status, csv: (r) => r.health.status,
      cell: (r) => <HealthBadge status={r.health.status} />,
    },
  ];

  return (
    <div className="space-y-3">
      {env.rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {layout === "list"
              ? "The working record of each campaign in view. Open one for its focus area, goal, personas and milestones."
              : "Each campaign's window, coloured by its status, with a diamond at every milestone: green once reached, amber while open. Select a bar to open the record."}
          </p>
          <SegmentedToggle<Layout> label="Campaign records layout" options={LAYOUTS} value={layout} onChange={setLayout} />
        </div>
      )}
      {/* Hidden, not unmounted, so a search or a sort survives a look at the timeline. */}
      <div hidden={layout !== "list"}>
        <DataList
          id="execution-campaigns"
          rows={env.rows}
          columns={columns}
          text={(r) => `${r.campaign.name} ${env.brandName(r.campaign.brandId)} ${env.focusName(r.record.focusAreaId)}`}
          statusOf={(r) => r.campaign.status}
          defaultHidden={["channels", "personas"]}
          empty={<NoCampaigns env={env} hint="This list holds the working record of each campaign. Widen the scope to see more." />}
        />
      </div>
      {layout === "timeline" && <CampaignWindows env={env} onOpen={onOpen} />}
    </div>
  );
}
