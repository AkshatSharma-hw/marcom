/** FR-7.5.01. Every storefront, marketplace, retailer and partner feed with its status, sync and rows. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { RotateCw } from "lucide-react";

import { FilteredEmpty, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { ConnectorStatusBadge } from "@/components/integrations/shared";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { STOREFRONT_CONNECTOR_ID, feedTiles, sourceWord, type FeedStatusRow } from "@/data/enterprise/commerce";
import type { ConnectorStatus } from "@/data/enterprise/customerData";
import { fmtCount } from "@/data/enterprise/personas";
import { fmtCompact, fmtStamp } from "@/lib/format";
import { FeedDetailSheet } from "./FeedDetailSheet";
import { FailedFeedNotice, ScopeEmpty, TileGrid } from "./shared";
import { FEED_TONE } from "./tones";
import type { CommerceEnv } from "./useCommerceEnv";

const stamp = (iso: string) => <span className="whitespace-nowrap text-xs">{fmtStamp(iso)} UTC</span>;

/* Failed first, as the list itself is ordered: it is what someone opens this tab to find. */
const STATUSES: readonly ConnectorStatus[] = ["Failed", "Delayed", "Healthy"];
type StatusFilter = "all" | ConnectorStatus;

export function FeedsTab({ env }: { env: CommerceEnv }) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState("");
  const feeds = env.feedRows;
  const shown = status === "all" ? feeds : feeds.filter((r) => r.status === status);
  /* Read from the live rows by id, so the sheet follows a retry made behind it. */
  const opened = feeds.find((r) => r.id === openId);
  const brand = (r: FeedStatusRow) => (r.brandId ? env.brandName(r.brandId) : "All consumer brands");
  const product = (r: FeedStatusRow) => (r.productId ? env.productName(r.productId) : "All products");
  const region = (r: FeedStatusRow) => (r.regionId ? env.regionName(r.regionId) : "All regions");
  const kinds = new Set(env.feedRows.map((r) => r.kind));

  const columns: Column<FeedStatusRow>[] = [
    {
      key: "name",
      label: "Feed",
      cell: (r) => (
        <span>
          {r.name}
          {r.retriedBy && <span className="block text-xs text-muted-foreground">Retried by {env.personName(r.retriedBy)} (simulated)</span>}
        </span>
      ),
      sort: (r) => r.name,
      csv: (r) => r.name,
    },
    { key: "kind", label: "Kind", cell: (r) => r.kind, sort: (r) => r.kind, csv: (r) => r.kind },
    { key: "brand", label: "Brand", cell: brand, sort: brand, csv: brand },
    { key: "product", label: "Product", cell: product, sort: product, csv: product },
    { key: "region", label: "Region", cell: region, sort: region, csv: region },
    { key: "status", label: "Status", cell: (r) => <ConnectorStatusBadge status={r.status} />, sort: (r) => r.status, csv: (r) => r.status },
    { key: "schedule", label: "Schedule", cell: (r) => r.schedule, sort: (r) => r.schedule, csv: (r) => r.schedule },
    { key: "lastRun", label: "Last sync", cell: (r) => stamp(r.lastRunAt), sort: (r) => r.lastRunAt, csv: (r) => r.lastRunAt },
    { key: "lastSuccess", label: "Last successful sync", cell: (r) => stamp(r.lastSuccessAt), sort: (r) => r.lastSuccessAt, csv: (r) => r.lastSuccessAt },
    { key: "rows", label: "Rows", right: true, cell: (r) => fmtCompact(r.rowCount), sort: (r) => r.rowCount, csv: (r) => r.rowCount },
    { key: "lastRows", label: "Rows last run", right: true, cell: (r) => fmtCount(r.lastRunRows), sort: (r) => r.lastRunRows, csv: (r) => r.lastRunRows },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => (
        <div className="flex items-center gap-2">
          {r.status !== "Healthy" && (
            <Button
              size="sm"
              variant="outline"
              aria-label={`Retry ${r.name} ${r.id}`}
              disabled={env.retryBlockersFor(r).length > 0}
              title={env.retryBlockersFor(r)[0]}
              onClick={() => env.write.retry(r)}
            >
              <RotateCw className="mr-1 h-3 w-3" aria-hidden="true" /> Retry
            </Button>
          )}
          {r.id === STOREFRONT_CONNECTOR_ID && env.canOpenIntegrations && (
            <Link className="whitespace-nowrap text-xs text-info underline" to={`/integrations?connector=${r.id}`}>Open in Integrations</Link>
          )}
          {/* CMRC-001: a role that cannot open Integrations names the owner and tells them instead. */}
          {r.id === STOREFRONT_CONNECTOR_ID && !env.canOpenIntegrations && (
            <span className="flex flex-wrap items-center gap-2 text-xs">
              {env.feedOwnerOf(r) && <span className="whitespace-nowrap text-muted-foreground" data-testid="feed-owner">Owner: {env.feedOwnerOf(r)}</span>}
              {r.status !== "Healthy" && (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Notify connector owner of ${r.name} ${r.id}`}
                  disabled={env.notifyOwnerBlockFor(r) !== null}
                  title={env.notifyOwnerBlockFor(r) ?? undefined}
                  onClick={() => env.notifyOwner(r)}
                >
                  Notify connector owner
                </Button>
              )}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "details",
      label: "Details",
      cell: (r) => <OpenRowButton label={`Open details of ${r.name} ${r.id}`} onClick={() => setOpenId(r.id)} />,
    },
  ];

  return (
    <div className="space-y-4">
      <TileGrid tiles={feedTiles(env.feedRows)} />

      {!env.view.consumer && env.brandIds.length > 0 && (
        <p data-testid="partner-note" className="text-sm text-muted-foreground">
          This scope has no consumer model, so it shows CRM and partner orders rather than a storefront.
        </p>
      )}

      {env.failed.map((row) => <FailedFeedNotice key={row.id} env={env} row={row} />)}

      {feeds.length > 0 && (
        <StatusFilterCards<StatusFilter>
          label="Filter feeds by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All feeds", count: feeds.length },
            ...STATUSES.map((value) => ({
              value,
              label: value,
              count: feeds.filter((r) => r.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(FEED_TONE[value]),
            })),
          ]}
        />
      )}

      <DataList
        id="commerce-feeds"
        rows={shown}
        outside={{ total: feeds.length, active: status !== "all", onClear: () => setStatus("all") }}
        columns={columns}
        text={(r) => [r.name, r.kind, brand(r), product(r), region(r)].join(" ")}
        statusOf={(r) => r.status}
        statusLabel="statuses"
        defaultHidden={["region", "schedule"]}
        empty={
          feeds.length > 0 ? (
            <FilteredEmpty onClear={() => setStatus("all")}>No feed in this scope is {status.toLowerCase()}.</FilteredEmpty>
          ) : (
            <ScopeEmpty title="No sales feed covers this scope. This list shows each feed's status, last sync and rows." />
          )
        }
      />
      {opened && <FeedDetailSheet env={env} feed={opened} onClose={() => setOpenId("")} />}

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {kinds.has("Storefront") && <ExternalDataLabel feed="m7.5-storefront-status" />}
        {(kinds.has("Retailer") || kinds.has("Marketplace")) && <ExternalDataLabel feed="m7.5-retailer-status" />}
        {kinds.has("Partner orders") && <ExternalDataLabel feed="m7.5-partner-status" />}
        {kinds.has("CRM orders") && <ExternalDataLabel feed="m7.5-crm-status" />}
        <SimulatedChip>Retailer retries are simulated</SimulatedChip>
        <span>
          {sourceWord(env.view)} feeds are held here, per brand and product. The storefront is the platform connector in{" "}
          <Link className="text-info underline" to="/integrations">Integrations</Link>, which holds its mapping, run log and schedule.
          Retail media results are in <Link className="text-info underline" to="/connectors?tab=retail">Channel connectors</Link>.
        </span>
      </div>
    </div>
  );
}
