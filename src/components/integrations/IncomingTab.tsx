/**
 * Every place data comes into the app from an outside tool, module by module, as the
 * pages label it. Read from `src/data/enterprise/externalSources`.
 */

import { Link } from "react-router-dom";
import { PlugZap } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import {
  EXTERNAL_TOOLS, MODULES, feedFieldsText, feedRequestText, incomingRows, modulesWithoutFeeds, packFeeds,
  type FeedId, type IncomingRow,
} from "@/data/enterprise/externalSources";
import { fmtStamp } from "@/lib/format";
import { canSeeNav, type NavKey } from "@/lib/rbac";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

export function IncomingTab({ env }: { env: IntegrationsEnv }) {
  const rows = incomingRows();
  const feeds = packFeeds();
  const tools = new Set(feeds.map((f) => f.tool));
  const fedModules = new Set(feeds.map((f) => f.module));
  const without = modulesWithoutFeeds();
  const connectorOf = (row: IncomingRow) =>
    row.tool.connectorId ? env.connectors.records.find((c) => c.id === row.tool.connectorId) : undefined;
  const connectorText = (row: IncomingRow) => {
    const c = connectorOf(row);
    return c ? `${c.id}, ${c.status}, last successful sync ${fmtStamp(c.lastSuccessAt)} UTC` : "No connector yet";
  };
  /* INTEG-003 (partly): how often a feed is asked for, and who owns the connection, from its connector. */
  const frequencyText = (row: IncomingRow) => connectorOf(row)?.schedule ?? "Not scheduled";
  const ownerText = (row: IncomingRow) => {
    const owner = connectorOf(row)?.ownerStakeholderId;
    return owner ? env.personName(owner) : "No owner yet";
  };

  const columns: Column<IncomingRow>[] = [
    {
      key: "module",
      label: "Module",
      sort: (r) => r.module,
      csv: (r) => `${r.module} ${r.moduleName}`,
      cell: (r) =>
        canSeeNav(env.role, r.navKey as NavKey) ? (
          <Link to={r.route} className="text-info underline-offset-2 hover:underline">{r.module} {r.moduleName}</Link>
        ) : (
          <span>{r.module} {r.moduleName}</span>
        ),
    },
    { key: "tool", label: "From", sort: (r) => r.tool.name, csv: (r) => r.tool.name, cell: (r) => <ExternalDataLabel feed={r.id as FeedId} compact /> },
    { key: "data", label: "What comes in", sort: (r) => r.data.join(", "), csv: (r) => r.data.join("; "), cell: (r) => r.data.join(", ") },
    { key: "shown", label: "Shown in", sort: (r) => r.shownIn.join(", "), csv: (r) => r.shownIn.join("; "), cell: (r) => r.shownIn.join(", ") },
    { key: "connector", label: "Connector", sort: connectorText, csv: connectorText, cell: (r) => <span className="text-xs">{connectorText(r)}</span> },
    /* INTEG-003: the request (query, period, filters) and field list, "Not recorded" until the integration records them. */
    { key: "request", label: "Request", sort: feedRequestText, csv: feedRequestText, cell: (r) => <span className="text-xs">{feedRequestText(r)}</span> },
    { key: "fields", label: "Fields", sort: feedFieldsText, csv: feedFieldsText, cell: (r) => <span className="text-xs">{feedFieldsText(r)}</span> },
    { key: "frequency", label: "Frequency", sort: frequencyText, csv: frequencyText, cell: (r) => <span className="text-xs">{frequencyText(r)}</span> },
    { key: "owner", label: "Connection owner", sort: ownerText, csv: ownerText, cell: (r) => <span className="text-xs">{ownerText(r)}</span> },
    { key: "spec", label: "Requirement", sort: (r) => r.spec ?? "", csv: (r) => r.spec ?? "", cell: (r) => <span className="font-mono text-xs">{r.spec ?? ""}</span> },
  ];

  return (
    <div className="space-y-3">
      <p className="text-sm">
        {feeds.length} feeds from {tools.size} outside tools come into {fedModules.size} of {Object.keys(MODULES).length} modules.
        Each page labels them in blue under its header and on the panel where the data shows.
      </p>
      <p className="text-xs text-muted-foreground">
        No outside tool feeds {without.map((m) => `${m} ${MODULES[m].name}`).join(", ")}. Their data is entered in the app or read from other modules.
      </p>
      <DataList
        id="integrations-incoming"
        rows={rows}
        columns={columns}
        text={(r) => `${r.module} ${r.moduleName} ${r.tool.name} ${r.data.join(" ")} ${r.shownIn.join(" ")}`}
        statusOf={(r) => r.tool.name}
        statusLabel="tools"
        defaultHidden={["spec"]}
        empty={<EmptyState icon={PlugZap} title="No incoming data" hint={`Data from ${Object.keys(EXTERNAL_TOOLS).length} known tools lists here once a module reads it.`} />}
      />
    </div>
  );
}
