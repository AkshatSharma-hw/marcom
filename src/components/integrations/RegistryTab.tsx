/** FR-X7.01. Every connector with its source, target, owner, schedule, status and last error. */

import { useState } from "react";
import { Cable, ChevronRight, CircleAlert, CircleCheck, Clock, Database, GitPullRequest, RotateCw, UserX } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { KpiTile } from "@/components/marcomm/KpiTile";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import type { Connector, ConnectorStatus } from "@/data/enterprise/customerData";
import type { FeedId } from "@/data/enterprise/externalSources";
import { connectorFocus, coverageLabel } from "@/data/enterprise/integrations";
import { fmtCompact, fmtStamp, plural } from "@/lib/format";
import { useScope } from "@/lib/scope";
import { ConnectorPanel } from "./ConnectorPanel";
import { ConnectorStatusBadge } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

type StatusFilter = "all" | ConnectorStatus;

/** Connectors that bring data in. The rest send data out of the CDP, so carry no label. */
const INBOUND_FEED_OF: Record<string, FeedId> = {
  "CON-001": "x7-salesforce",
  "CON-002": "x7-tag-manager",
  "CON-003": "x7-storefront",
  "CON-004": "x7-loyalty",
  "CON-005": "x7-consent",
  "CON-009": "x7-sap",
  "CON-010": "x7-qualtrics",
};

export function RegistryTab(props: {
  env: IntegrationsEnv;
  picked?: Connector;
  onOpen: (connectorId: string) => void;
  onClose: () => void;
  onOpenTab: (tab: string) => void;
  onProposeSchedule: (connectorId: string) => void;
}) {
  const { env, picked, onOpen, onClose, onOpenTab, onProposeSchedule } = props;
  const { setScope } = useScope();
  /* Which health card is chosen. View state only: it narrows the rows handed to the list. */
  const [status, setStatus] = useState<StatusFilter>("all");
  const ownerText = (c: Connector) => (c.ownerStakeholderId === "" ? "No owner" : env.personName(c.ownerStakeholderId));
  const brands = (c: Connector) => coverageLabel(c, env.brandName);

  const total = env.scoped.length;
  const countOf = (s: ConnectorStatus) => env.scoped.filter((c) => c.status === s).length;
  const rows = status === "all" ? env.scoped : env.scoped.filter((c) => c.status === status);
  const enabled = env.scoped.filter((c) => c.enabled).length;
  const unowned = env.scoped.filter((c) => c.ownerStakeholderId === "").length;
  const waiting = env.scopedChanges.filter((c) => c.status === "Pending approval").length;
  const rowsHeld = env.scoped.reduce((sum, c) => sum + c.rowCount, 0);
  const feedsCdp = env.scoped.filter((c) => c.feedsCdp).length;

  const columns: Column<Connector>[] = [
    {
      key: "name",
      label: "Connector",
      cell: (c) => <button type="button" className="text-left text-info underline-offset-2 hover:underline" onClick={() => onOpen(c.id)}>{c.name}</button>,
      sort: (c) => c.name,
      csv: (c) => c.name,
    },
    {
      key: "source",
      label: "Source",
      cell: (c) => (INBOUND_FEED_OF[c.id] ? <ExternalDataLabel feed={INBOUND_FEED_OF[c.id]} compact /> : c.source),
      sort: (c) => c.source,
      csv: (c) => c.source,
    },
    { key: "target", label: "Target", cell: (c) => c.target, sort: (c) => c.target, csv: (c) => c.target },
    {
      key: "owner",
      label: "Owner",
      cell: (c) => <span className={c.ownerStakeholderId === "" ? "text-destructive" : undefined}>{ownerText(c)}</span>,
      sort: ownerText,
      csv: ownerText,
    },
    { key: "schedule", label: "Schedule", cell: (c) => c.schedule, sort: (c) => c.schedule, csv: (c) => c.schedule },
    {
      key: "status",
      label: "Status",
      cell: (c) => <ConnectorStatusBadge status={c.status} />,
      sort: (c) => c.status,
      csv: (c) => c.status,
    },
    {
      key: "error",
      label: "Last error",
      cell: (c) => <span className="text-xs">{env.lastErrorFor(c) ?? "None"}</span>,
      csv: (c) => env.lastErrorFor(c) ?? "",
    },
    {
      key: "lastSuccess",
      label: "Last successful sync",
      cell: (c) => <span className="whitespace-nowrap text-xs">{fmtStamp(c.lastSuccessAt)} UTC</span>,
      sort: (c) => c.lastSuccessAt,
      csv: (c) => c.lastSuccessAt,
    },
    { key: "brands", label: "Brands", cell: brands, sort: brands, csv: brands },
    { key: "focus", label: "Business model", cell: connectorFocus, sort: connectorFocus, csv: connectorFocus },
    {
      key: "enabled",
      label: "Enabled",
      cell: (c) => (c.enabled ? "Yes" : "No"),
      sort: (c) => (c.enabled ? "Yes" : "No"),
      csv: (c) => (c.enabled ? "Yes" : "No"),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (c) =>
        env.needsRecoveryFor(c) ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Retry ${c.name}`}
            disabled={env.retryBlockersFor(c).length > 0}
            title={env.retryBlockersFor(c)[0]}
            onClick={() => env.write.retry(c)}
          >
            <RotateCw className="mr-1 h-3 w-3" aria-hidden="true" /> Retry
          </Button>
        ) : null,
    },
    {
      key: "open",
      label: "Open",
      cell: (c) => (
        <button
          type="button"
          aria-label={`Open ${c.name}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onOpen(c.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {total > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile
            label="Connectors in scope"
            value={total}
            icon={<Cable />}
            sub={`${enabled} enabled · ${total - enabled} disabled`}
          />
          <KpiTile
            label="Rows held"
            value={fmtCompact(rowsHeld)}
            icon={<Database />}
            sub={`Across ${plural(total, "connector")} · ${feedsCdp} feed the CDP`}
          />
          <KpiTile
            label="Changes waiting"
            value={waiting}
            tone={waiting > 0 ? "warning" : "neutral"}
            icon={<GitPullRequest />}
            sub={`Of ${plural(env.scopedChanges.length, "change request")} in scope`}
          />
          <KpiTile
            label="Without an owner"
            value={unowned}
            tone={unowned > 0 ? "destructive" : "neutral"}
            alert={unowned > 0}
            icon={<UserX />}
            sub={unowned > 0 ? "Cannot be enabled until an owner is assigned" : "Every connector has an owner"}
          />
        </div>
      )}
      {picked && (
        <ConnectorPanel
          key={picked.id}
          env={env}
          connector={picked}
          onClose={onClose}
          onOpenTab={onOpenTab}
          onProposeSchedule={onProposeSchedule}
        />
      )}
      {total > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<StatusFilter>
            label="Filter connectors by health"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All connectors", count: total, icon: <Cable /> },
              { value: "Healthy", label: "Healthy", count: countOf("Healthy"), tone: "success", icon: <CircleCheck /> },
              /* Delayed is machine lateness, not something a person has to act on,
                 so it takes the information tone its status pill uses, not amber. */
              { value: "Delayed", label: "Delayed", count: countOf("Delayed"), tone: "info", icon: <Clock /> },
              { value: "Failed", label: "Failed", count: countOf("Failed"), tone: "destructive", icon: <CircleAlert /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {rows.length} of {plural(total, "connector")} in scope. Open one to see its record, owner and coverage.
          </p>
        </div>
      )}
      {total > 0 && rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No connector in this scope is {status.toLowerCase()}.{" "}
          <button type="button" className="text-info hover:underline" onClick={() => setStatus("all")}>
            Show all connectors
          </button>
        </p>
      ) : (
        <DataList
          id="connectors"
          rows={rows}
          outside={{ total: env.scoped.length, active: status !== "all", onClear: () => setStatus("all") }}
          columns={columns}
          text={(c) => [c.name, c.system, c.category, c.source, c.target, ownerText(c), connectorFocus(c), brands(c)].join(" ")}
          statusOf={(c) => c.status}
          statusLabel="statuses"
          defaultHidden={["focus"]}
          empty={
            <EmptyState
              icon={Cable}
              title="No connector covers this brand. The registry lists the feeds in and out of the app."
              action={{ label: "Show all brands", onClick: () => setScope({ brandId: undefined }) }}
            />
          }
        />
      )}
    </div>
  );
}
