/** FR-X1.01 and SC-12: coverage per brand and market, the register and the notices. */

import { useMemo, useState } from "react";
import { FileCheck2, Plus } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ChartCard, type ChartLegendItem } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { CONSENT_CHANNELS, MARKET_RULES, type ConsentChannel, type ConsentNotice } from "@/data/enterprise/customerData";
import {
  DPO_ROLE, MARKETING_OPS_ROLE, canCaptureConsent, fmtPct1, registerRows, registerSearchText,
  type CoverageRow, type RegisterRow,
} from "@/data/enterprise/privacy";
import { CHART_SERIES } from "@/lib/chartPalette";
import { fmtDate, plural } from "@/lib/format";
import { ConsentDialog } from "./ConsentDialog";
import { ConsentStateBadge, GateBadge, MaskedText } from "./shared";
import type { PrivacyEnv } from "./usePrivacyEnv";

const channelOf = (row: CoverageRow, channel: ConsentChannel) =>
  row.channels.find((c) => c.channel === channel) ?? { covered: 0, byConsent: 0, byNotice: 0, byMarketRule: 0, pct: 0 };

const sumOf = (row: CoverageRow, field: "byNotice" | "byMarketRule"): number =>
  row.channels.reduce((n, c) => n + c[field], 0);

function channelColumn(channel: ConsentChannel, label: string): Column<CoverageRow> {
  return {
    key: channel,
    label,
    right: true,
    sort: (row) => channelOf(row, channel).pct,
    csv: (row) => fmtPct1(channelOf(row, channel).pct),
    cell: (row) => {
      const line = channelOf(row, channel);
      return (
        <div>
          <div>{fmtPct1(line.pct)}</div>
          <div className="text-xs text-muted-foreground">{line.covered} of {row.population}</div>
        </div>
      );
    },
  };
}

function coverageColumns(env: PrivacyEnv): Column<CoverageRow>[] {
  const { brandName, marketName } = env.names;
  const b2b: Column<CoverageRow>[] = [
    { key: "rule", label: "B2B market rule", cell: (r) => MARKET_RULES[r.market] ?? "opt-in", csv: (r) => MARKET_RULES[r.market] ?? "opt-in" },
    { key: "byRule", label: "By market rule", right: true, cell: (r) => sumOf(r, "byMarketRule"), sort: (r) => sumOf(r, "byMarketRule"), csv: (r) => sumOf(r, "byMarketRule") },
  ];
  return [
    { key: "brand", label: "Brand", cell: (r) => brandName(r.brandId), sort: (r) => brandName(r.brandId), csv: (r) => brandName(r.brandId) },
    { key: "market", label: "Market", cell: (r) => marketName(r.market), sort: (r) => marketName(r.market), csv: (r) => marketName(r.market) },
    { key: "people", label: "People", right: true, cell: (r) => r.population, sort: (r) => r.population, csv: (r) => r.population },
    channelColumn("email", "Email"),
    channelColumn("SMS", "SMS"),
    channelColumn("ads", "Ads"),
    { key: "byNotice", label: "Through a shared notice", right: true, cell: (r) => sumOf(r, "byNotice"), sort: (r) => sumOf(r, "byNotice"), csv: (r) => sumOf(r, "byNotice") },
    ...(env.showsB2b ? b2b : []),
    { key: "valid", label: "Valid records", right: true, cell: (r) => r.validRecords, sort: (r) => r.validRecords, csv: (r) => r.validRecords },
    { key: "notValid", label: "Not valid", right: true, cell: (r) => r.notValidRecords, sort: (r) => r.notValidRecords, csv: (r) => r.notValidRecords },
  ];
}

const CHANNEL_LABEL: Record<ConsentChannel, string> = { email: "Email", SMS: "SMS", ads: "Ads" };

/* What lets the gate say yes, in the order the coverage table lists them. */
const COVER_SOURCES = [
  { field: "byConsent", label: "Own consent record", colour: CHART_SERIES[0] },
  { field: "byNotice", label: "Through a shared notice", colour: CHART_SERIES[1] },
  { field: "byMarketRule", label: "B2B market rule", colour: CHART_SERIES[2] },
] as const;

/**
 * Coverage per channel, the table's rows added up. Each bar is one channel; its
 * segments are what covers the people on it, so the bar's length is the same
 * percentage the headline tile averages.
 */
function CoverageChart({ env }: { env: PrivacyEnv }) {
  const people = env.coverage.reduce((n, row) => n + row.population, 0);
  /* SC-01: a B2C-only view shows no market rule, in the chart as in the table. */
  const sources = COVER_SOURCES.filter((s) => env.showsB2b || s.field !== "byMarketRule");
  const totals = CONSENT_CHANNELS.map((channel) => {
    const lines = env.coverage.map((row) => channelOf(row, channel));
    return {
      channel,
      covered: lines.reduce((n, line) => n + line.covered, 0),
      parts: sources.map((source) => ({ ...source, count: lines.reduce((n, line) => n + line[source.field], 0) })),
    };
  });
  const share = (count: number): number => (people === 0 ? 0 : (count / people) * 100);
  const legend: ChartLegendItem[] = sources.map((source) => ({
    label: source.label,
    colour: source.colour,
    value: totals.reduce((n, t) => n + (t.parts.find((p) => p.field === source.field)?.count ?? 0), 0),
  }));

  return (
    <ChartCard
      title="Coverage by channel"
      basis={`Share of each brand's audience the consent gate allows, by what covers them. As of ${fmtDate(env.clock.today)}, across ${plural(env.coverage.length, "brand and market pair")}.`}
      action={<CountChip>{people} people in these audiences</CountChip>}
      legend={legend}
      footnote="The table below gives the same figures for each brand and market."
    >
      <ul className="space-y-3" data-testid="coverage-chart">
        {totals.map((total) => (
          <li key={total.channel}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium">{CHANNEL_LABEL[total.channel]}</span>
              <span className="tabular-nums text-muted-foreground">
                <span className="text-foreground">{fmtPct1(share(total.covered))}</span> · {total.covered} of {people}
              </span>
            </div>
            <div
              className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`${CHANNEL_LABEL[total.channel]}: ${fmtPct1(share(total.covered))} covered, ${total.covered} of ${people}`}
            >
              {total.parts.map((part) => (
                <span
                  key={part.field}
                  className="h-full"
                  style={{ width: `${share(part.count)}%`, backgroundColor: part.colour }}
                  title={`${part.label}: ${part.count}`}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

const REGISTER_COLUMNS: Column<RegisterRow>[] = [
  { key: "id", label: "Record", cell: (r) => <span className="font-mono text-xs">{r.id}</span>, sort: (r) => r.id, csv: (r) => r.id },
  { key: "person", label: "Person", cell: (r) => r.person, sort: (r) => r.person, csv: (r) => r.person },
  { key: "contact", label: "Email", cell: (r) => <MaskedText value={r.contact} />, csv: (r) => r.contact.text },
  { key: "brand", label: "Brand", cell: (r) => r.brand, sort: (r) => r.brand, csv: (r) => r.brand },
  { key: "market", label: "Market", cell: (r) => r.market, sort: (r) => r.market, csv: (r) => r.market },
  { key: "channel", label: "Channel", cell: (r) => r.record.channel, sort: (r) => r.record.channel, csv: (r) => r.record.channel },
  { key: "state", label: "State", cell: (r) => <ConsentStateBadge state={r.state} />, sort: (r) => r.state, csv: (r) => r.state },
  { key: "gate", label: "Gate", cell: (r) => <GateBadge allowed={r.gate.allowed} />, sort: (r) => (r.gate.allowed ? 1 : 0), csv: (r) => (r.gate.allowed ? "Allowed" : "Blocked") },
  { key: "purpose", label: "Purpose", cell: (r) => r.record.purpose, csv: (r) => r.record.purpose },
  { key: "date", label: "Date", cell: (r) => fmtDate(r.record.date), sort: (r) => r.record.date, csv: (r) => r.record.date },
  {
    key: "source",
    label: "Source",
    sort: (r) => r.record.source,
    csv: (r) => r.record.source,
    cell: (r) => r.record.source || <span className="text-destructive">No source</span>,
  },
  { key: "notice", label: "Notice", cell: (r) => r.notice, sort: (r) => r.notice, csv: (r) => r.notice },
  { key: "basis", label: "Basis", cell: (r) => r.basis, sort: (r) => r.basis, csv: (r) => r.basis },
  { key: "persona", label: "Persona", cell: (r) => r.persona, sort: (r) => r.persona, csv: (r) => r.persona },
];

export function RegisterTab({ env }: { env: PrivacyEnv }) {
  const [capturing, setCapturing] = useState(false);
  const { scopedConsent, input, names, role } = env;
  const rows = useMemo(() => registerRows(scopedConsent, input, names, role), [scopedConsent, input, names, role]);
  const canCapture = canCaptureConsent(role);

  const noticeColumns: Column<ConsentNotice>[] = [
    { key: "name", label: "Notice", cell: (n) => n.name, sort: (n) => n.name, csv: (n) => n.name },
    { key: "version", label: "Version", right: true, cell: (n) => n.version, sort: (n) => n.version, csv: (n) => n.version },
    {
      key: "brands",
      label: "Brands it names",
      cell: (n) => n.brandIds.map(names.brandName).join(", "),
      csv: (n) => n.brandIds.map(names.brandName).join(", "),
    },
    { key: "purpose", label: "Purpose", cell: (n) => n.purpose, csv: (n) => n.purpose },
    { key: "from", label: "Effective from", cell: (n) => fmtDate(n.effectiveFrom), sort: (n) => n.effectiveFrom, csv: (n) => n.effectiveFrom },
  ];
  const notices = env.notices.records.filter((n) => n.brandIds.some((id) => env.brandIds.includes(id)));

  return (
    <div className="space-y-4">
      {env.coverage.length > 0 && <CoverageChart env={env} />}

      <Card>
        <CardHeading
          title="Coverage by brand and market"
          description="Each figure is the consent gate run per person, so consent for one brand counts for another only where the notice names it. A record with no source counts for nothing."
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-coverage"
            rows={env.coverage}
            columns={coverageColumns(env)}
            text={(r) => `${names.brandName(r.brandId)} ${names.marketName(r.market)}`}
            statusOf={(r) => names.marketName(r.market)}
            statusLabel="markets"
            empty={<EmptyState icon={FileCheck2} title="No one to cover in this scope" hint="Coverage shows how many people each brand may contact in each market. Widen the scope to see it." />}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          title="Consent register"
          beside={
            <>
              <ExternalDataLabel feed="x1-consent-records" />
            </>
          }
          description={
            <>
              One record per person, brand, channel and market. Recording consent is for marketing operations ({MARKETING_OPS_ROLE}) and the data protection officer ({DPO_ROLE}).
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-register"
            rows={rows}
            columns={REGISTER_COLUMNS}
            text={registerSearchText}
            statusOf={(r) => r.state}
            statusLabel="states"
            defaultHidden={["id", "purpose", "persona"]}
            actions={canCapture ? (
              <Button size="sm" onClick={() => setCapturing(true)}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Record consent
              </Button>
            ) : undefined}
            empty={
              <EmptyState
                icon={FileCheck2}
                title="No consent records in this scope"
                hint="The register holds what each person agreed to, per channel."
                action={canCapture ? { label: "Record consent", onClick: () => setCapturing(true) } : undefined}
              />
            }
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeading
          title="Notices"
          description="A brand a notice does not name gets nothing from consent given under it."
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-notices"
            rows={notices}
            columns={noticeColumns}
            text={(n) => `${n.name} ${n.purpose}`}
            empty={<EmptyState icon={FileCheck2} title="No notices in this scope" hint="A notice sets what people agree to and which brands it covers." />}
          />
        </CardContent>
      </Card>

      {capturing && <ConsentDialog env={env} onClose={() => setCapturing(false)} />}
    </div>
  );
}
