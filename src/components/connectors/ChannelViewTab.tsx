/** FR-5.3.05. Every channel a brand may use, and the way into each channel's own view. */

import { MASKED_FIELD } from "@/lib/restricted";
import type { ReactNode } from "react";
import { Radio } from "lucide-react";

import { ChannelStatusBadge } from "@/components/channels/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import type { ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { MIX_PERIODS, fmtShare, kindLabel, registerRows } from "@/data/enterprise/channels";
import {
  brandPeople, channelTotals, consentChannelOf, consentCoverage, type ChannelTotals, type ConsentCoverage,
} from "@/data/enterprise/connectors";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { ATTRIBUTION_MODELS, type AttributionModelKey } from "@/services/attribution";
import { ChannelDetail } from "./ChannelDetail";
import { Masked, Money } from "./shared";
import type { ConnectorsEnv } from "./useConnectorsEnv";

export const DEFAULT_MODEL: AttributionModelKey = "linear";

interface ChannelRow {
  id: string;
  channel: ChannelRegisterEntry;
  totals: ChannelTotals;
  coverage: ConsentCoverage;
}

const num = (value: number): string => Math.round(value).toLocaleString(DEFAULT_LOCALE);

export function ChannelViewTab(props: {
  env: ConnectorsEnv;
  channelId: string;
  periodId: string;
  modelKey: AttributionModelKey;
  onOpen: (channelId: string) => void;
  onParam: (key: string, value: string) => void;
}) {
  const { env, channelId, periodId, modelKey, onOpen, onParam } = props;
  const campaignIds = env.campaigns.filter((c) => c.brandId === env.brandId).map((c) => c.id);
  const people = brandPeople(env.individuals.records, env.relationships.records, env.brandId, env.regionId);

  /* The consent rule is the slow part, and channels share three answers between them. */
  const coverageByChannel = new Map<string, ConsentCoverage>();
  const coverageOf = (kind: string) => {
    const key = consentChannelOf(kind) ?? "none";
    const known = coverageByChannel.get(key);
    if (known) return known;
    const coverage = consentCoverage({
      kind, brandId: env.brandId, people, consent: env.consent.records, notices: env.notices.records, relationships: env.relationships.records,
    });
    coverageByChannel.set(key, coverage);
    return coverage;
  };

  const rows = registerRows(env.channels.records, env.model).map((channel): ChannelRow => ({
    id: channel.id,
    channel,
    coverage: coverageOf(channel.kind),
    totals: channelTotals({
      db: env.db,
      channel,
      brandId: env.brandId,
      periodId,
      modelKey,
      campaignIds,
      lines: env.lines.records,
      facts: env.facts,
      results: env.results.records,
      retailRows: env.retailRows.records,
      conversions: env.conversions.records,
    }),
  }));

  const open = rows.find((r) => r.id === channelId);
  const figure = (value: ReactNode) => (env.canSeeFigures ? value : <Masked />);

  const columns: Column<ChannelRow>[] = [
    {
      key: "channel",
      label: "Channel",
      cell: (r) => (
        <span>
          <span className="font-medium">{r.channel.name}</span>
          <span className="block text-xs text-muted-foreground">{kindLabel(r.channel.kind)}</span>
        </span>
      ),
      sort: (r) => r.channel.name,
      csv: (r) => r.channel.name,
    },
    { key: "status", label: "Status", cell: (r) => <ChannelStatusBadge status={r.channel.status} />, sort: (r) => r.channel.status, csv: (r) => r.channel.status },
    { key: "owner", label: "Owner", cell: (r) => env.personName(r.channel.ownerStakeholderId), sort: (r) => env.personName(r.channel.ownerStakeholderId), csv: (r) => env.personName(r.channel.ownerStakeholderId) },
    {
      key: "budget",
      label: "Budget",
      right: true,
      money: env.currency,
      cell: (r) => (env.canSeeCost ? <Money env={env} value={r.totals.budgetPlanned} /> : <Masked />),
      sort: (r) => (env.canSeeCost ? r.totals.budgetPlanned : 0),
      csv: (r) => (env.canSeeCost ? r.totals.budgetPlanned : MASKED_FIELD),
    },
    {
      key: "consent",
      label: "Consent coverage",
      right: true,
      cell: (r) => figure(r.coverage.pct === null ? "Not applicable" : fmtShare(r.coverage.pct)),
      sort: (r) => (env.canSeeFigures ? r.coverage.pct ?? -1 : 0),
      csv: (r) => (env.canSeeFigures ? (r.coverage.pct === null ? "Not applicable" : fmtShare(r.coverage.pct)) : MASKED_FIELD),
    },
    {
      key: "executions",
      label: "Executions",
      right: true,
      cell: (r) => r.totals.touches + r.totals.connectorRows,
      sort: (r) => r.totals.touches + r.totals.connectorRows,
      csv: (r) => r.totals.touches + r.totals.connectorRows,
    },
    {
      key: "credited",
      label: "Conversions credited",
      right: true,
      cell: (r) => figure(r.totals.covered ? num(r.totals.credited) : "No attribution source"),
      sort: (r) => (env.canSeeFigures ? r.totals.credited : 0),
      csv: (r) => (env.canSeeFigures ? r.totals.credited : MASKED_FIELD),
    },
    {
      key: "reported",
      label: "Connector results",
      right: true,
      cell: (r) => figure(num(r.totals.connectorConversions)),
      sort: (r) => (env.canSeeFigures ? r.totals.connectorConversions : 0),
      csv: (r) => (env.canSeeFigures ? r.totals.connectorConversions : MASKED_FIELD),
    },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => <Button size="sm" variant="ghost" onClick={() => onOpen(r.id)} aria-label={`Open ${r.channel.name}`}>Open</Button>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <PickList
          id="view-brand"
          label="Brand"
          value={env.brandId}
          onChange={(value) => onParam("brand", value)}
          options={env.brandOptions.map((id) => ({ value: id, label: env.brandName(id) }))}
          hint={`${env.model === "mixed" ? "Mixed" : env.model} brand, reporting in ${env.currency}.`}
        />
        <PickList
          id="view-period"
          label="Period"
          value={periodId}
          onChange={(value) => onParam("period", value)}
          options={MIX_PERIODS.map((p) => ({ value: p.id, label: p.label }))}
        />
        <PickList
          id="view-model"
          label="Attribution model"
          value={modelKey}
          onChange={(value) => onParam("model", value)}
          options={ATTRIBUTION_MODELS.map((m) => ({ value: m.key, label: m.label }))}
        />
      </div>
      {open ? (
        <ChannelDetail
          env={env}
          channel={open.channel}
          totals={open.totals}
          coverage={open.coverage}
          campaignIds={campaignIds}
          periodId={periodId}
          modelKey={modelKey}
          onBack={() => onOpen("")}
        />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Connector results come in from</span>
            <ExternalDataLabel feed="m5.3-partner-results" compact />
            {rows.some((r) => r.channel.kind === "retail-media") && <ExternalDataLabel feed="m5.3-retail-media" compact />}
          </div>
          <DataList
            id="connector-channels"
            rows={rows}
            columns={columns}
            text={(r) => `${r.channel.name} ${kindLabel(r.channel.kind)}`}
            statusOf={(r) => r.channel.status}
            defaultHidden={["owner"]}
            empty={<EmptyState icon={Radio} title="No channels for this brand" hint="The channel register decides which channels a brand can use." />}
          />
        </div>
      )}
    </div>
  );
}
