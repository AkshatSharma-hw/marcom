/** FR-5.3.01. Connectors by brand and product, and the templates they follow. */

import { useState } from "react";
import { Plug, Plus } from "lucide-react";

import { FilteredEmpty, ListCardHeader } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { kindLabel } from "@/data/enterprise/channels";
import {
  connectorChannels, liveBlockers, missingTrackingFields, templateFor, type ConnectorSetup, type SetupStatus,
} from "@/data/enterprise/connectors";
import { fmtDateShort, plural } from "@/lib/format";
import { DISTRIBUTOR_FEED_ROLE, distributorFeedsFor, type DistributorFeed } from "@/data/enterprise/distributorFeeds";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SetupDialog } from "./SetupDialog";
import { SetupStatusBadge } from "./shared";
import { SETUP_TONE } from "./tones";
import type { ConnectorsEnv } from "./useConnectorsEnv";

function TemplatesCard({ env }: { env: ConnectorsEnv }) {
  /* SC-09: with one brand in scope, only the channels that brand may use. */
  const rows = connectorChannels(env.channels.records, env.scope.brandId ? env.modelOf(env.scope.brandId) : undefined);
  const fieldsOf = (channel: ChannelRegisterEntry) => templateFor(channel.kind)?.fields ?? [];
  const required = (channel: ChannelRegisterEntry) => fieldsOf(channel).filter((f) => f.required).map((f) => f.label).join(", ");
  const optional = (channel: ChannelRegisterEntry) => fieldsOf(channel).filter((f) => !f.required).map((f) => f.label).join(", ") || "None";
  const applies = (channel: ChannelRegisterEntry) => (channel.applies === "both" ? "B2B and B2C" : channel.applies);

  const columns: Column<ChannelRegisterEntry>[] = [
    { key: "kind", label: "Channel type", cell: (c) => kindLabel(c.kind), sort: (c) => kindLabel(c.kind), csv: (c) => kindLabel(c.kind) },
    { key: "applies", label: "Applies to", cell: applies, sort: applies, csv: applies },
    { key: "required", label: "Required fields", cell: (c) => <span className="text-xs">{required(c)}</span>, csv: required },
    { key: "optional", label: "Optional fields", cell: (c) => <span className="text-xs text-muted-foreground">{optional(c)}</span>, csv: optional },
  ];

  return (
    <Card>
      <ListCardHeader
        title="Tracking templates"
        description="The fields each channel type must report before its connector can go live."
        right={<CountChip>{plural(rows.length, "channel type")}</CountChip>}
      />
      <CardContent>
        <DataList
          id="connector-templates"
          rows={rows}
          columns={columns}
          text={(c) => `${kindLabel(c.kind)} ${required(c)} ${optional(c)}`}
          statusOf={applies}
          statusLabel="channels"
          empty={null}
        />
      </CardContent>
    </Card>
  );
}

const STATUSES: readonly SetupStatus[] = ["Live", "Draft", "Paused"];
type StatusFilter = "all" | SetupStatus;

const FEED_TONE: Record<DistributorFeed["status"], string> = { Receiving: "Active", Proposed: "Requested", "Not connected": "Draft" };

/** CONN-004: a Distributor Account Lead sees its distributor's feeds, and no media connectors. */
function DistributorFeedsCard({ feeds }: { feeds: readonly DistributorFeed[] }) {
  return (
    <Card data-testid="distributor-feeds">
      <ListCardHeader
        title={feeds[0] ? `Distributor feeds: ${feeds[0].distributor}` : "Distributor feeds"}
        description="What your distributor sends in. Media connectors are run by the channel owners, so they are not listed for your role."
        right={<CountChip>{plural(feeds.length, "feed")}</CountChip>}
      />
      <CardContent className="p-0">
        {feeds.length === 0 ? (
          <EmptyState icon={Plug} title="No distributor feed for you" hint="Your title names no distributor account, so there is no feed to show." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feed</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Latest</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feeds.map((f) => (
                <TableRow key={f.id} data-testid="distributor-feed-row" data-row-id={f.id}>
                  <TableCell className="font-medium">{f.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{f.data}</TableCell>
                  <TableCell><StatusBadge status={FEED_TONE[f.status]}>{f.status}</StatusBadge></TableCell>
                  <TableCell className="text-sm">{f.latest}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function SetupTab({ env }: { env: ConnectorsEnv }) {
  const [open, setOpen] = useState<ConnectorSetup | "new" | null>(null);
  const [status, setStatus] = useState<StatusFilter>("all");
  const setups = env.visibleSetups;
  const shown = status === "all" ? setups : setups.filter((s) => s.status === status);
  const canAdd = env.brandOptions.some((id) => env.addableChannels(id).length > 0);
  if (env.role === DISTRIBUTOR_FEED_ROLE) return <DistributorFeedsCard feeds={distributorFeedsFor(env.me)} />;

  const blockersOf = (setup: ConnectorSetup) => {
    const channel = env.channelOf(setup.channelId);
    return channel ? liveBlockers(setup, channel) : [];
  };
  const fieldsSet = (setup: ConnectorSetup) => {
    const template = env.templateOf(setup.channelId);
    if (!template) return { set: 0, required: 0 };
    const required = template.fields.filter((f) => f.required).length;
    return { set: required - missingTrackingFields(template, setup.values).length, required };
  };

  const columns: Column<ConnectorSetup>[] = [
    {
      key: "channel",
      label: "Channel",
      cell: (s) => (
        <span>
          <span className="font-medium">{env.channelName(s.channelId)}</span>
          <span className="block text-xs text-muted-foreground">{s.id}</span>
        </span>
      ),
      sort: (s) => env.channelName(s.channelId),
      csv: (s) => env.channelName(s.channelId),
    },
    { key: "brand", label: "Brand", cell: (s) => env.brandName(s.brandId), sort: (s) => env.brandName(s.brandId), csv: (s) => env.brandName(s.brandId) },
    { key: "product", label: "Product", cell: (s) => env.productName(s.productId), sort: (s) => env.productName(s.productId), csv: (s) => env.productName(s.productId) },
    { key: "status", label: "Status", cell: (s) => <SetupStatusBadge status={s.status} />, sort: (s) => s.status, csv: (s) => s.status },
    {
      key: "fields",
      label: "Required fields set",
      right: true,
      cell: (s) => {
        const { set, required } = fieldsSet(s);
        return `${set} of ${required}`;
      },
      sort: (s) => fieldsSet(s).required - fieldsSet(s).set,
      csv: (s) => `${fieldsSet(s).set} of ${fieldsSet(s).required}`,
    },
    {
      key: "readiness",
      label: "Ready to go live",
      cell: (s) => {
        const blockers = blockersOf(s);
        if (s.status === "Live") return <span className="text-xs text-muted-foreground">Live since {fmtDateShort(s.liveSince)}</span>;
        return blockers.length === 0
          ? <Badge variant="outline" className="font-normal">Ready</Badge>
          : <StatusBadge status="Blocked" className="whitespace-normal text-left">{blockers.join(" ")}</StatusBadge>;
      },
      csv: (s) => blockersOf(s).join(" ") || "Ready",
    },
    {
      key: "owner",
      label: "Channel owner",
      cell: (s) => env.personName(env.channelOf(s.channelId)?.ownerStakeholderId ?? ""),
      sort: (s) => env.personName(env.channelOf(s.channelId)?.ownerStakeholderId ?? ""),
      csv: (s) => env.personName(env.channelOf(s.channelId)?.ownerStakeholderId ?? ""),
    },
    {
      key: "actions",
      label: "Actions",
      /* Planned figures stay out of an agency's view, so it has no way in. */
      cell: (s) => env.canSeeFigures && (
        <Button size="sm" variant="ghost" onClick={() => setOpen(s)} aria-label={`Open connector ${s.id}`}>
          {env.canEdit(s.channelId, s.brandId) ? "Edit" : "View"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {setups.length > 0 && (
        <StatusFilterCards<StatusFilter>
          label="Filter connectors by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All connectors", count: setups.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: setups.filter((s) => s.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(SETUP_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="connector-setups"
        rows={shown}
        outside={{ total: setups.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(s) => `${env.channelName(s.channelId)} ${env.brandName(s.brandId)} ${env.productName(s.productId)} ${s.id}`}
        statusOf={(s) => s.status}
        defaultHidden={["owner"]}
        empty={
          setups.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No connector in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={Plug}
              title="No connectors in this scope"
              hint="A connector tracks one channel for one brand and product."
              action={canAdd ? { label: "Set up a connector", onClick: () => setOpen("new") } : undefined}
            />
          )
        }
        actions={canAdd && <Button size="sm" onClick={() => setOpen("new")}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> New connector</Button>}
      />
      <TemplatesCard env={env} />
      {open && <SetupDialog env={env} setup={open === "new" ? undefined : open} onClose={() => setOpen(null)} />}
    </div>
  );
}
