/** FR-5.3.05. One channel's own view: owner, budget, consent, executions and performance. */

import { MASKED_FIELD } from "@/lib/restricted";
import { ArrowLeft, Check, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ChannelStatusBadge, PesoBadge, ReviewBadge } from "@/components/channels/shared";
import { ListCardHeader } from "@/components/automation/detailKit";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import { kindLabel } from "@/data/enterprise/channels";
import {
  attributionTotals, channelTiles, compareWithAttribution, costReviewState, periodLabel, reviewableCost, templateFor,
  type ChannelCampaignRow, type ChannelTotals, type ConsentCoverage, type ExecutionRow,
} from "@/data/enterprise/connectors";
import { fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import type { AttributionModelKey } from "@/services/attribution";
import { Masked, Money, SetupStatusBadge } from "./shared";
import type { ConnectorsEnv } from "./useConnectorsEnv";

const num = (value: number): string => Math.round(value).toLocaleString(DEFAULT_LOCALE);
const exact = (value: number): string => value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 });

interface DetailProps {
  env: ConnectorsEnv;
  channel: ChannelRegisterEntry;
  totals: ChannelTotals;
  coverage: ConsentCoverage;
  campaignIds: string[];
  periodId: string;
  modelKey: AttributionModelKey;
  onBack: () => void;
}

function AttributionCheckCard({ env, channel, totals, campaignIds, periodId, modelKey }: Omit<DetailProps, "coverage" | "onBack">) {
  const attribution = totals.covered
    ? attributionTotals({
        db: env.db, channel, campaignIds, periodId, modelKey,
        results: env.results.records, retailRows: env.retailRows.records, conversions: env.conversions.records,
      })
    : null;
  const check = compareWithAttribution(totals, attribution);
  return (
    <Card data-testid="attribution-check">
      <CardHeading
        title={<>Check against attribution, {periodLabel(periodId)}</>}
        right={
          <>
            {check.covered
              ? <StatusBadge status={check.matches ? "Completed" : "Failed"}>{check.matches ? "Totals match" : "Totals differ"}</StatusBadge>
              : <StatusBadge status="Planned">No attribution source</StatusBadge>}
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-2">
        {check.covered && (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Measure</TableHead>
                  <TableHead className="text-right">Channel page</TableHead>
                  <TableHead className="text-right">Attribution page</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {check.rows.map((row) => (
                  <TableRow key={row.measure} data-testid="attribution-row" data-page={row.page} data-attribution={row.attribution}>
                    <TableCell>{row.measure}</TableCell>
                    <TableCell className="text-right tabular-nums">{env.canSeeFigures ? exact(row.page) : <Masked />}</TableCell>
                    <TableCell className="text-right tabular-nums">{env.canSeeFigures ? exact(row.attribution) : <Masked />}</TableCell>
                    <TableCell>
                      {row.matches
                        ? <span className="inline-flex items-center gap-1 text-xs text-success"><Check className="h-3 w-3" aria-hidden="true" /> Match</span>
                        : <span className="inline-flex items-center gap-1 text-xs text-destructive"><TriangleAlert className="h-3 w-3" aria-hidden="true" /> Differs</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
          {check.notCompared.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </CardContent>
    </Card>
  );
}

/* Finance reviews the whole brand's cost, so the scope switcher cannot change what was signed. */
function CostReviewCard({ env, channel, totals, periodId }: Pick<DetailProps, "env" | "channel" | "totals" | "periodId">) {
  const amount = reviewableCost({ channel, brandId: env.brandId, periodId, results: env.results.records, retailRows: env.retailRows.records });
  const review = env.costReviews.records.find((r) => r.brandId === env.brandId && r.channelId === channel.id && r.periodId === periodId);
  const state = costReviewState(amount, review);
  return (
    <Card data-testid="cost-review">
      <CardHeading
        title="Cost review"
        right={
          <>
            <ReviewBadge state={state} />
          </>
        }
        className="pb-2"
      />
      <CardContent className="space-y-2 text-sm">
        <dl className="grid gap-2 sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Connector cost, whole brand</dt><dd data-testid="review-amount"><Money env={env} value={amount} /></dd></div>
          <div><dt className="text-xs text-muted-foreground">Spend from the mix plan</dt><dd><Money env={env} value={totals.spend} /></dd></div>
          <div>
            <dt className="text-xs text-muted-foreground">Last review</dt>
            <dd>{review ? `${env.money(review.reviewedAmount)} by ${env.personName(review.reviewerStakeholderId)}, ${fmtDateShort(review.reviewedOn)}` : "None"}</dd>
          </div>
        </dl>
        {env.canReview ? (
          <Button
            size="sm"
            disabled={amount === 0 || state === "Reviewed"}
            onClick={() => {
              env.reviewCost(channel.id, env.brandId, periodId, amount);
              toast.success("Cost marked as reviewed");
            }}
          >
            Mark cost reviewed
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">Finance reviews cost here. A change after review shows until it is reviewed again.</p>
        )}
      </CardContent>
    </Card>
  );
}

export function ChannelDetail(props: DetailProps) {
  const { env, channel, totals, coverage, periodId, onBack } = props;
  const template = templateFor(channel.kind);
  const setups = env.visibleSetups.filter((s) => s.channelId === channel.id && s.brandId === env.brandId);
  const conversionLabel = template ? template.fields.find((f) => f.key === template.conversionKey)?.label.toLowerCase() ?? "conversions" : "no connector on this channel";
  const tiles = channelTiles({ totals, coverage, currency: env.currency, masked: !env.canSeeFigures, moneyMasked: !env.canSeeCost, conversionLabel });

  const campaignColumns: Column<ChannelCampaignRow>[] = [
    { key: "campaign", label: "Campaign", cell: (r) => env.campaignName(r.id), sort: (r) => env.campaignName(r.id), csv: (r) => env.campaignName(r.id) },
    { key: "touches", label: "Touches", right: true, cell: (r) => r.touches, sort: (r) => r.touches, csv: (r) => r.touches },
    {
      key: "credited",
      label: "Conversions credited",
      right: true,
      cell: (r) => (env.canSeeFigures ? exact(r.credited) : <Masked />),
      sort: (r) => (env.canSeeFigures ? r.credited : 0),
      csv: (r) => (env.canSeeFigures ? r.credited : MASKED_FIELD),
    },
    { key: "rows", label: "Connector rows", right: true, cell: (r) => r.connectorRows, sort: (r) => r.connectorRows, csv: (r) => r.connectorRows },
    { key: "reach", label: "Reported reach", right: true, cell: (r) => num(r.reach), sort: (r) => r.reach, csv: (r) => r.reach },
    { key: "conversions", label: "Reported conversions", right: true, cell: (r) => num(r.conversions), sort: (r) => r.conversions, csv: (r) => r.conversions },
    {
      key: "cost",
      label: "Cost",
      right: true,
      money: env.currency,
      cell: (r) => (env.canSeeCost ? <Money env={env} value={r.cost} /> : <Masked />),
      sort: (r) => (env.canSeeCost ? r.cost : 0),
      csv: (r) => (env.canSeeCost ? r.cost : MASKED_FIELD),
    },
  ];

  const executionColumns: Column<ExecutionRow>[] = [
    { key: "at", label: "Date", cell: (r) => fmtDateShort(r.at), sort: (r) => r.at, csv: (r) => r.at },
    { key: "campaign", label: "Campaign", cell: (r) => env.campaignName(r.campaignId), sort: (r) => env.campaignName(r.campaignId), csv: (r) => env.campaignName(r.campaignId) },
    { key: "label", label: "Execution", cell: (r) => r.label, sort: (r) => r.label, csv: (r) => r.label },
    { key: "source", label: "Source", cell: (r) => r.source, sort: (r) => r.source, csv: (r) => r.source },
    { key: "status", label: "Status", cell: (r) => <StatusBadge status={r.status === "Reported" ? "Completed" : r.status}>{r.status}</StatusBadge>, sort: (r) => r.status, csv: (r) => r.status },
  ];

  return (
    <div className="space-y-4" data-testid="channel-detail" data-channel-id={channel.id}>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="mr-1 h-3 w-3" aria-hidden="true" /> All channels</Button>
        <h2 className="text-lg font-medium">{channel.name}</h2>
        <ChannelStatusBadge status={channel.status} />
        <PesoBadge peso={channel.peso} />
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">Owner</dt><dd data-testid="channel-owner">{env.personName(channel.ownerStakeholderId)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Kind</dt><dd>{kindLabel(channel.kind)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Applies to</dt><dd>{channel.applies === "both" ? "B2B and B2C" : channel.applies}</dd></div>
        <div>
          <dt className="text-xs text-muted-foreground">Connectors for this brand</dt>
          <dd className="flex flex-wrap items-center gap-1">
            {setups.length === 0 && <span className="text-muted-foreground">{template ? "None set up" : "No template for this kind"}</span>}
            {setups.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1 text-xs">{env.productName(s.productId)} <SetupStatusBadge status={s.status} /></span>
            ))}
          </dd>
        </div>
      </dl>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="channel-tiles">
        {tiles.map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>
      {env.scope.regionId || env.scope.businessUnitId ? (
        <p className="text-xs text-muted-foreground">Budget and spend are held per brand, so business unit and region narrow the campaigns and consent below, not those two figures.</p>
      ) : null}

      {env.canSeeFigures && coverage.consentChannel && (
        <Card data-testid="consent-panel">
          <CardHeading title="Consent coverage" className="pb-2" />
          <CardContent className="space-y-1 text-sm">
            <p>{coverage.allowed} of {coverage.people} people may be reached on {coverage.consentChannel} consent, the nearest of email, SMS and ads for this channel.</p>
            {coverage.reasons.length > 0 && (
              <ul className="list-disc pl-4 text-xs text-muted-foreground">
                {coverage.reasons.map((r) => <li key={r.reason}>{r.reason} {r.count}</li>)}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <AttributionCheckCard {...props} />
      {env.canSeeCost && template && <CostReviewCard env={env} channel={channel} totals={totals} periodId={periodId} />}

      <Card>
        <ListCardHeader
          title="Performance by campaign"
          description={`What each campaign did on this channel in ${periodLabel(periodId)}: deliveries, credit and connector results.`}
          right={
            <>
              {/* Reported reach, conversions and cost arrive only on a channel with a connector template. */}
              {template && <ExternalDataLabel feed={channel.kind === "retail-media" ? "m5.3-retail-media" : "m5.3-partner-results"} compact />}
              <CountChip>{plural(totals.campaigns.length, "campaign")}</CountChip>
            </>
          }
        />
        <CardContent>
          <DataList
            id="channel-campaigns"
            rows={totals.campaigns}
            columns={campaignColumns}
            text={(r) => env.campaignName(r.id)}
            empty={<p className="text-sm text-muted-foreground">Nothing recorded on this channel for this period. Results appear here once a campaign runs on it.</p>}
          />
        </CardContent>
      </Card>
      <Card>
        <ListCardHeader
          title="Executions"
          description={`Deliveries and connector results dated in ${periodLabel(periodId)}.`}
          right={<CountChip>{plural(totals.executions.length, "execution")}</CountChip>}
        />
        <CardContent>
          <DataList
            id="channel-executions"
            rows={totals.executions}
            columns={executionColumns}
            text={(r) => `${r.label} ${env.campaignName(r.campaignId)}`}
            statusOf={(r) => r.source}
            statusLabel="sources"
            empty={<p className="text-sm text-muted-foreground">No executions in this period. Deliveries and connector results both list here.</p>}
          />
        </CardContent>
      </Card>
    </div>
  );
}
