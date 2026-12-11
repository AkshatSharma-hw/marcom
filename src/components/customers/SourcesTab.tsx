/** FR-2.2.01. The connectors that feed the CDP, read live from X7. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Clock, Plug, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { connectorAlertId, type Connector, type ConnectorStatus } from "@/data/enterprise/customerData";
import { mappingPath } from "@/data/enterprise/customers";
import type { FeedId } from "@/data/enterprise/externalSources";
import { fmtCompact, fmtStamp } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { SourceBadge } from "./shared";
import type { CustomersEnv } from "./useCustomersEnv";

type SourceFilter = "all" | ConnectorStatus;

/** The seeded X7 connector behind each source, and the outside tool it brings data in from. */
const SOURCE_FEED: Record<string, FeedId> = {
  "CON-001": "m2.2-salesforce-contacts",
  "CON-002": "m2.2-tag-events",
  "CON-003": "m2.2-storefront-orders",
  "CON-004": "m2.2-loyalty",
  "CON-005": "m2.2-consent",
};

export function SourcesTab({ env }: { env: CustomersEnv }) {
  /* Which health the list is narrowed to. View state only: the cards count the
     same scoped sources the list shows, so a card and its rows cannot disagree. */
  const [health, setHealth] = useState<SourceFilter>("all");
  const countOf = (status: ConnectorStatus) => env.scopedSources.filter((c) => c.status === status).length;
  const shown = health === "all" ? env.scopedSources : env.scopedSources.filter((c) => c.status === health);
  const alerted = (c: Connector) => env.notifications.records.some((n) => n.id === connectorAlertId(c));
  const owner = (c: Connector) => (c.ownerStakeholderId ? env.personName(c.ownerStakeholderId) : "No owner");
  /* U-03: a source opens in Integrations only for a role that can open it; for anyone else
     the row is the detail (owner, schedule, last error) and nothing links to a closed page. */
  const opensMapping = canReachPath(env.role, mappingPath(""));

  const columns: Column<Connector>[] = [
    {
      key: "name",
      label: "Source",
      sort: (c) => c.name,
      csv: (c) => c.name,
      cell: (c) => (
        <div className="space-y-0.5">
          {opensMapping ? (
            <Link className="font-medium text-info hover:underline" to={mappingPath(c.id)} aria-label={`Open field mapping for ${c.name}`}>
              {c.name}
            </Link>
          ) : (
            <span className="font-medium">{c.name}</span>
          )}
          <div className="text-xs text-muted-foreground">{c.system}</div>
          {SOURCE_FEED[c.id] && <ExternalDataLabel feed={SOURCE_FEED[c.id]} compact />}
        </div>
      ),
    },
    {
      key: "status",
      label: "Status",
      sort: (c) => c.status,
      csv: (c) => c.status,
      cell: (c) => (
        <div className="space-y-1">
          <SourceBadge status={c.status} />
          {c.status === "Failed" && (
            <div className="max-w-xs text-xs text-muted-foreground">
              <p className="text-destructive">{c.lastError}</p>
              <p>Last successful sync {fmtStamp(c.lastSuccessAt)} UTC.</p>
              {opensMapping ? (
                <Link className="text-info underline" to={mappingPath(c.id)}>Retry in integrations</Link>
              ) : (
                <p>{c.ownerStakeholderId ? `Retried in Integrations by ${owner(c)}.` : "Retried in Integrations."}</p>
              )}
            </div>
          )}
        </div>
      ),
    },
    { key: "lastRun", label: "Last sync", sort: (c) => c.lastRunAt, csv: (c) => c.lastRunAt, cell: (c) => `${fmtStamp(c.lastRunAt)} UTC` },
    { key: "lastSuccess", label: "Last successful sync", sort: (c) => c.lastSuccessAt, csv: (c) => c.lastSuccessAt, cell: (c) => `${fmtStamp(c.lastSuccessAt)} UTC` },
    { key: "rows", label: "Rows", right: true, sort: (c) => c.rowCount, csv: (c) => c.rowCount, cell: (c) => fmtCompact(c.rowCount) },
    { key: "schedule", label: "Schedule", sort: (c) => c.schedule, csv: (c) => c.schedule, cell: (c) => c.schedule },
    {
      key: "owner",
      label: "Data owner",
      sort: owner,
      csv: owner,
      cell: (c) => (
        <div>
          {owner(c)}
          {c.status === "Failed" && alerted(c) && <div className="text-xs text-muted-foreground">Alert sent</div>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip>Simulated feeds</SimulatedChip>
        {opensMapping
          ? "Open a source to see its field mapping in Integrations, which also holds retry and schedule changes."
          : "Field mapping, retry and schedule changes are made in Integrations by each source's data owner."}
      </div>
      {env.scopedSources.length > 0 && (
        <StatusFilterCards<SourceFilter>
          label="Filter sources by health"
          value={health}
          onChange={setHealth}
          options={[
            { value: "all", label: "All sources", count: env.scopedSources.length, icon: <Plug /> },
            { value: "Healthy", label: "Healthy", count: countOf("Healthy"), tone: "success", icon: <CircleCheck /> },
            { value: "Delayed", label: "Delayed", count: countOf("Delayed"), tone: "info", icon: <Clock /> },
            { value: "Failed", label: "Failed", count: countOf("Failed"), tone: "destructive", icon: <TriangleAlert /> },
          ]}
        />
      )}
      <DataList
        id="sources"
        rows={shown}
        outside={{ total: env.scopedSources.length, active: health !== "all", onClear: () => setHealth("all") }}
        columns={columns}
        text={(c) => `${c.name} ${c.system}`}
        statusOf={(c) => c.status}
        defaultHidden={["lastSuccess"]}
        empty={
          env.scopedSources.length > 0 ? (
            <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground" data-testid="sources-none-in-status">
              No source in this scope is {health.toLowerCase()}.{" "}
              <button type="button" className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setHealth("all")}>
                Show all sources
              </button>
            </p>
          ) : (
            <EmptyState icon={Plug} title="No sources feed this scope" hint="Sources are the connectors that load the CDP." actionSlot={<Link className="mt-3 text-sm text-info underline" to="/integrations">Open integrations</Link>} />
          )
        }
      />
    </div>
  );
}
