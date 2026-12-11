/** FR-5.3.04. Retailer sources, weekly exports, and unmatched rows mapped by hand. */

import { MASKED_FIELD } from "@/lib/restricted";
import { useState } from "react";
import { Link2, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, ListCardHeader } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { PickList, SimulatedChip } from "@/components/programs/shared";
import { GovernedKpiTile } from "@/components/scorecard/GovernedKpiTile";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  RETAIL_COLUMNS, RETAIL_SALES_UNIT, checkRetailRows, parseRetailCsv, resolveCampaignCode, retailSalesByRetailerWeek, retailTiles, sampleRetailCsv,
  type ResultsPreview, type RetailRow, type RetailSource, type RetailSourceStatus,
} from "@/data/enterprise/connectors";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { Masked, Money, SourceBadge, StagedRowsTable } from "./shared";
import { SOURCE_TONE } from "./tones";
import type { ConnectorsEnv } from "./useConnectorsEnv";

const num = (value: number): string => value.toLocaleString(DEFAULT_LOCALE);

const SOURCE_STATUSES = Object.keys(SOURCE_TONE) as RetailSourceStatus[];
type SourceFilter = "all" | RetailSourceStatus;

function SourcesCard({ env }: { env: ConnectorsEnv }) {
  const [status, setStatus] = useState<SourceFilter>("all");
  const sources = env.visibleRetailSources;
  const shown = status === "all" ? sources : sources.filter((s) => s.status === status);
  const retailChannelId = env.channels.records.find((c) => c.kind === "retail-media")?.id ?? "";

  const pull = (source: RetailSource) => {
    const { week, rows, refused } = env.pullPortal(source);
    if (refused) return;
    if (week) toast.success(`${source.retailer}: ${plural(rows, "row")} for the week of ${fmtDateShort(week)}`);
    else toast.info(`${source.retailer} is up to date.`);
  };

  const columns: Column<RetailSource>[] = [
    {
      key: "retailer",
      label: "Retailer",
      cell: (s) => (
        <span>
          {s.retailer}
          {s.failure && <span className="block text-xs text-destructive">{s.failure}</span>}
        </span>
      ),
      sort: (s) => s.retailer,
      csv: (s) => s.retailer,
    },
    { key: "brand", label: "Brand", cell: (s) => env.brandName(s.brandId), sort: (s) => env.brandName(s.brandId), csv: (s) => env.brandName(s.brandId) },
    { key: "mode", label: "How it arrives", cell: (s) => (s.mode === "Portal" ? "Retailer portal" : "Weekly export"), sort: (s) => s.mode, csv: (s) => s.mode },
    { key: "status", label: "Status", cell: (s) => <SourceBadge status={s.status} />, sort: (s) => s.status, csv: (s) => s.status },
    { key: "sync", label: "Last successful sync", cell: (s) => <span className="text-xs">{fmtStamp(s.lastSuccessAt)} UTC</span>, sort: (s) => s.lastSuccessAt, csv: (s) => s.lastSuccessAt },
    {
      key: "actions",
      label: "Actions",
      cell: (s) => s.mode === "Portal" && env.canEdit(retailChannelId, s.brandId) && (
        <Button size="sm" variant="outline" onClick={() => pull(s)} aria-label={`${s.status === "Failed" ? "Retry" : "Pull"} ${s.retailer} ${s.id}`}>
          {s.status === "Failed" ? "Retry" : "Pull latest week"}
        </Button>
      ),
    },
  ];

  return (
    <Card>
      <ListCardHeader
        title="Retailer sources"
        description="Where each retailer's weekly figures come from, and when each last arrived."
        right={
          <>
            <ExternalDataLabel feed="m5.3-retail-status" />
            <CountChip>{plural(sources.length, "source")}</CountChip>
            <SimulatedChip>Portals are simulated</SimulatedChip>
          </>
        }
      />
      <CardContent className="space-y-3">
        <StatusFilterCards<SourceFilter>
          label="Filter retailer sources by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All sources", count: sources.length },
            ...SOURCE_STATUSES.map((value) => ({
              value,
              label: value,
              count: sources.filter((s) => s.status === value).length,
              // The card takes the colour of the status pill in the grid.
              tone: filterTone(SOURCE_TONE[value]),
            })),
          ]}
        />
        <DataList
          id="retail-sources"
          rows={shown}
          outside={{ total: sources.length, active: status !== "all", onClear: () => setStatus("all") }}
          columns={columns}
          text={(s) => `${s.retailer} ${env.brandName(s.brandId)}`}
          statusOf={(s) => s.status}
          empty={<FilteredEmpty onClear={() => setStatus("all")}>No retailer source in this scope has that status.</FilteredEmpty>}
        />
      </CardContent>
    </Card>
  );
}

/** CONN-007: the VP of Retail reads sales by retailer and week. */
const RETAIL_SUMMARY_ROLE = "VP of Retail";

function RetailerSalesCard({ rows, retailerOf, scopeLabel }: { rows: readonly RetailRow[]; retailerOf: (r: RetailRow) => string; scopeLabel: string }) {
  const summary = retailSalesByRetailerWeek(rows, retailerOf);
  return (
    <Card data-testid="retailer-sales">
      <ListCardHeader
        title="Retailer sales"
        description={`Sales by retailer and week, matched and unmatched together. Unit: ${RETAIL_SALES_UNIT}. Your scope: ${scopeLabel}.`}
        right={<CountChip>{plural(summary.length, "week")}</CountChip>}
      />
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Retailer</TableHead>
              <TableHead>Week</TableHead>
              <TableHead className="text-right">Sales (count)</TableHead>
              <TableHead className="text-right">Rows</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.map((s) => (
              <TableRow key={`${s.retailer}-${s.week}`}>
                <TableCell>{s.retailer}</TableCell>
                <TableCell className="tabular-nums">{fmtDateShort(s.week)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(s.sales)}</TableCell>
                <TableCell className="text-right tabular-nums">{s.rows}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function ExportCard({ env }: { env: ConnectorsEnv }) {
  const retailChannelId = env.channels.records.find((c) => c.kind === "retail-media")?.id ?? "";
  const sources = env.visibleRetailSources.filter((s) => s.mode === "Weekly export" && env.canUpload(retailChannelId, s.brandId));
  const [sourceId, setSourceId] = useState("");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("weekly-export.csv");
  const [preview, setPreview] = useState<ResultsPreview | null>(null);
  const [editable, setEditable] = useState<ReadonlySet<number>>(new Set());
  const source = sources.find((s) => s.id === sourceId) ?? sources[0];
  const sample = source && env.campaigns.find((c) => c.brandId === source.brandId);
  if (!source) return null;

  const context = env.retailContext(source);
  const rejected = preview?.rows.filter((r) => r.error) ?? [];
  const unmatched = (preview?.rows ?? []).filter(
    (r) => !r.error && !resolveCampaignCode(r.cells.campaign_code ?? "", source.brandId, context.campaigns, context.codes),
  );

  const load = (next: string, name: string) => {
    setText(next);
    setFileName(name);
    setPreview(null);
  };
  const check = () => {
    const read = parseRetailCsv(text, context);
    setPreview(read);
    setEditable(new Set(read.rows.filter((r) => r.error).map((r) => r.row)));
  };
  const correct = (row: number, column: string, value: string) => {
    if (!preview) return;
    const rows = preview.rows.map((r) => (r.row === row ? { ...r, cells: { ...r.cells, [column]: value } } : r));
    setPreview({ rows: checkRetailRows(rows, context) });
  };
  const commit = () => {
    if (!preview || rejected.length > 0 || preview.rows.length === 0) return;
    const added = env.importExport(preview.rows, source, fileName);
    const waiting = added.filter((r) => !r.campaignId).length;
    toast.success(`${plural(added.length, "row")} imported${waiting > 0 ? `, ${waiting} waiting for manual mapping` : ""}`);
    setText("");
    setPreview(null);
  };

  return (
    <Card>
      <ListCardHeader
        title="Upload a weekly export"
        description="For retailers that send a file each week. Every row is checked before anything is saved."
        right={<ExternalDataLabel feed="m5.3-retail-media" compact />}
      />
      <CardContent className="space-y-3">
        <div className="max-w-md">
          <PickList
            id="export-source"
            label="Retailer"
            value={source.id}
            onChange={(value) => { setSourceId(value); setPreview(null); }}
            options={sources.map((s) => ({ value: s.id, label: `${s.retailer}, ${env.brandName(s.brandId)}` }))}
          />
        </div>
        <p className="text-xs text-muted-foreground">Columns: <span className="font-mono">{RETAIL_COLUMNS.join(", ")}</span></p>
        <Textarea
          aria-label="Weekly export CSV"
          className="min-h-20 font-mono text-xs"
          value={text}
          onChange={(e) => { setText(e.target.value); setPreview(null); }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="file"
            accept=".csv,text/csv"
            className="w-64"
            aria-label="Upload weekly export"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) load(await file.text(), file.name);
            }}
          />
          {sample && <Button variant="outline" size="sm" onClick={() => load(sampleRetailCsv(sample.id), "sample-weekly-export.csv")}>Use sample file</Button>}
          <Button size="sm" disabled={!text.trim()} onClick={check}>Check export</Button>
        </div>
        {preview?.fileError && <p role="alert" className="text-sm text-destructive">{preview.fileError}</p>}
        {preview && preview.rows.length > 0 && (
          <>
            <StagedRowsTable columns={RETAIL_COLUMNS} rows={preview.rows} editable={editable} onChange={correct} />
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={rejected.length > 0} onClick={commit}>Import {plural(preview.rows.length, "row")}</Button>
              <span className="text-xs text-muted-foreground">
                {rejected.length > 0
                  ? `Correct ${plural(rejected.length, "row")} first, so no line of the export is lost.`
                  : `${plural(unmatched.length, "row")} will wait for manual mapping.`}
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MapControl({ env, row }: { env: ConnectorsEnv; row: RetailRow }) {
  const [campaignId, setCampaignId] = useState("");
  const options = env.campaigns.filter((c) => c.brandId === row.brandId);
  return (
    <div className="flex items-center gap-2">
      <Select value={campaignId} onValueChange={setCampaignId}>
        <SelectTrigger className="h-8 w-56" aria-label={`Campaign for ${row.id}`}><SelectValue placeholder="Choose a campaign" /></SelectTrigger>
        <SelectContent>
          {options.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button
        size="sm"
        disabled={!campaignId}
        aria-label={`Map ${row.id}`}
        onClick={() => {
          env.mapRow(row.id, campaignId);
          toast.success("Row mapped and added to the matched totals");
        }}
      >
        Map
      </Button>
    </div>
  );
}

export function RetailTab({ env }: { env: ConnectorsEnv }) {
  const retailChannelId = env.channels.records.find((c) => c.kind === "retail-media")?.id ?? "";
  if (env.visibleRetailSources.length === 0) {
    return <EmptyState icon={ShoppingCart} title="No retail media feed in this scope" hint="Retail media is a B2C channel, so it does not show for a B2B-only brand." />;
  }

  const rows = env.visibleRetailRows;
  const sourceName = (r: RetailRow) => env.retailSources.records.find((s) => s.id === r.sourceId)?.retailer ?? r.sourceId;
  const codeText = (r: RetailRow) => r.campaignCode || "No code";

  const shared: Column<RetailRow>[] = [
    { key: "retailer", label: "Retailer", cell: sourceName, sort: sourceName, csv: sourceName },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "week", label: "Week", cell: (r) => fmtDateShort(r.week), sort: (r) => r.week, csv: (r) => r.week },
    { key: "code", label: "Campaign code", cell: (r) => <span className="font-mono text-xs">{codeText(r)}</span>, sort: codeText, csv: codeText },
    { key: "impressions", label: "Impressions", right: true, cell: (r) => num(r.impressions), sort: (r) => r.impressions, csv: (r) => r.impressions },
    { key: "sales", label: "Sales", right: true, cell: (r) => num(r.sales), sort: (r) => r.sales, csv: (r) => r.sales },
    {
      key: "cost",
      label: "Cost",
      right: true,
      money: (r) => env.currencyOf(r.brandId),
      cell: (r) => (env.canSeeCost ? <Money env={env} value={r.cost} brandId={r.brandId} /> : <Masked />),
      sort: (r) => (env.canSeeCost ? r.cost : 0),
      csv: (r) => (env.canSeeCost ? r.cost : MASKED_FIELD),
    },
  ];
  const unmatchedColumns: Column<RetailRow>[] = [
    ...shared,
    {
      key: "map",
      label: "Map to a campaign",
      cell: (r) => (env.canEdit(retailChannelId, r.brandId) ? <MapControl env={env} row={r} /> : <span className="text-xs text-muted-foreground">The channel owner maps this row</span>),
    },
  ];
  const matchedColumns: Column<RetailRow>[] = [
    ...shared,
    { key: "campaign", label: "Campaign", cell: (r) => env.campaignName(r.campaignId), sort: (r) => env.campaignName(r.campaignId), csv: (r) => env.campaignName(r.campaignId) },
    { key: "matched", label: "Matched by", cell: (r) => r.matchedBy, sort: (r) => r.matchedBy, csv: (r) => r.matchedBy },
    {
      key: "actions",
      label: "Actions",
      cell: (r) => r.matchedBy === "Manual" && env.canEdit(retailChannelId, r.brandId) && (
        <Button size="sm" variant="ghost" aria-label={`Clear mapping of ${r.id}`} onClick={() => env.clearMatch(r.id)}>Clear mapping</Button>
      ),
    },
  ];

  const unmatched = rows.filter((r) => !r.campaignId);
  const matched = rows.filter((r) => r.campaignId);
  return (
    <div className="space-y-4">
      <ExternalDataLabel feed="m5.3-retail-media" />
      <div className="grid gap-3 sm:grid-cols-3" data-testid="retail-tiles">
        {retailTiles(rows, env.scopeLabel).map((tile) => <GovernedKpiTile key={tile.name} {...tile} />)}
      </div>
      {env.role === RETAIL_SUMMARY_ROLE && <RetailerSalesCard rows={rows} retailerOf={sourceName} scopeLabel={env.scopeLabel} />}
      <SourcesCard env={env} />
      <Card>
        <ListCardHeader
          title={<>Unmatched rows ({unmatched.length})</>}
          description="Rows whose campaign code matched nothing. They stay out of the matched totals until mapped by hand."
          right={<ExternalDataLabel feed="m5.3-retail-media" compact />}
        />
        <CardContent>
          <DataList
            id="retail-unmatched"
            rows={unmatched}
            columns={unmatchedColumns}
            text={(r) => `${codeText(r)} ${sourceName(r)}`}
            defaultHidden={["cost"]}
            empty={<EmptyState icon={Link2} title="No unmatched rows" hint="A row whose campaign code matches nothing waits here for manual mapping." />}
          />
        </CardContent>
      </Card>
      <Card>
        <ListCardHeader
          title="Matched rows"
          description="Retailer lines tied to a campaign, by its code or by hand."
          right={
            <>
              <ExternalDataLabel feed="m5.3-retail-media" compact />
              <CountChip>{plural(matched.length, "row")}</CountChip>
            </>
          }
        />
        <CardContent>
          <DataList
            id="retail-matched"
            rows={matched}
            columns={matchedColumns}
            text={(r) => `${codeText(r)} ${sourceName(r)} ${env.campaignName(r.campaignId)}`}
            statusOf={(r) => r.matchedBy}
            statusLabel="matches"
            empty={<EmptyState icon={ShoppingCart} title="No matched rows in this scope" hint="Rows match a campaign by the campaign code." />}
          />
        </CardContent>
      </Card>
      <ExportCard env={env} />
    </div>
  );
}
