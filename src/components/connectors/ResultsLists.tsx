/** FR-5.3.03. Rejected rows to correct inline, accepted results and the import history. */

import { MASKED_FIELD } from "@/lib/restricted";
import { useState } from "react";
import { Inbox, Table2 } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty, ListCardHeader, OpenRowButton } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  cellsOf, resultColumns, rowCost, type BatchStatus, type ImportBatch, type ResultRow,
} from "@/data/enterprise/connectors";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { BatchDetailSheet } from "./BatchDetailSheet";
import { BatchBadge, Masked, Money } from "./shared";
import { BATCH_TONE } from "./tones";
import type { ConnectorsEnv } from "./useConnectorsEnv";

/** Keeps what was typed if the correction fails, and asks the rule again on each try. */
function CorrectionForm({ env, row }: { env: ConnectorsEnv; row: ResultRow }) {
  const [cells, setCells] = useState(cellsOf(row));
  const template = env.templateOf(row.channelId);
  if (!template) return null;
  const allowed = env.canUpload(row.channelId, row.brandId);

  const save = () => {
    const status = env.applyCorrection(row, cells);
    if (status === "Accepted") toast.success(`Row ${row.rowNumber} accepted`);
    else toast.error(`Row ${row.rowNumber} is still rejected`);
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      {resultColumns(template).map((column) => (
        <label key={column} className="space-y-0.5 text-xs text-muted-foreground">
          <span className="block font-mono">{column}</span>
          <Input
            className="h-7 w-28 text-foreground"
            aria-label={`${row.id} ${column}`}
            value={cells[column] ?? ""}
            disabled={!allowed}
            onChange={(e) => setCells((c) => ({ ...c, [column]: e.target.value }))}
          />
        </label>
      ))}
      {allowed && <Button size="sm" onClick={save} aria-label={`Correct row ${row.id}`}>Correct</Button>}
    </div>
  );
}

const count = (value: string | undefined): string => {
  const parsed = Number((value ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(parsed) ? parsed.toLocaleString(DEFAULT_LOCALE) : "";
};

const BATCH_STATUSES = Object.keys(BATCH_TONE) as BatchStatus[];
type BatchFilter = "all" | BatchStatus;

export function ResultsLists({ env }: { env: ConnectorsEnv }) {
  const [batchStatus, setBatchStatus] = useState<BatchFilter>("all");
  const [openBatchId, setOpenBatchId] = useState("");
  const rejected = env.visibleResults.filter((r) => r.status === "Rejected");
  const accepted = env.visibleResults.filter((r) => r.status === "Accepted");
  const newestFirst = [...env.visibleBatches].sort((a, b) => b.importedAt.localeCompare(a.importedAt, DEFAULT_LOCALE));
  const fileOf = (r: ResultRow) => env.batchOf(r.batchId)?.fileName ?? r.batchId;
  const shownBatches = batchStatus === "all" ? newestFirst : newestFirst.filter((b) => b.status === batchStatus);
  const openBatch = env.visibleBatches.find((b) => b.id === openBatchId);

  const reach = (r: ResultRow) => r.values[env.templateOf(r.channelId)?.reachKey ?? ""];
  const conversions = (r: ResultRow) => r.values[env.templateOf(r.channelId)?.conversionKey ?? ""];
  const cost = (r: ResultRow) => {
    const template = env.templateOf(r.channelId);
    return template ? rowCost(template, r.values) : 0;
  };

  const rejectedColumns: Column<ResultRow>[] = [
    {
      key: "where",
      label: "Where",
      cell: (r) => (
        <span>
          <span className="font-medium">{env.channelName(r.channelId)}</span>
          <span className="block text-xs text-muted-foreground">{env.brandName(r.brandId)}</span>
          <span className="block text-xs text-muted-foreground">{fileOf(r)}, row {r.rowNumber}</span>
        </span>
      ),
      sort: (r) => env.channelName(r.channelId),
      csv: (r) => `${env.channelName(r.channelId)}, ${fileOf(r)}, row ${r.rowNumber}`,
    },
    { key: "reason", label: "Reason", cell: (r) => <span className="text-xs text-destructive">{r.reason}</span>, sort: (r) => r.reason, csv: (r) => r.reason },
    { key: "correct", label: "Correct inline", cell: (r) => <CorrectionForm env={env} row={r} /> },
  ];

  const acceptedColumns: Column<ResultRow>[] = [
    { key: "campaign", label: "Campaign", cell: (r) => env.campaignName(r.campaignId), sort: (r) => env.campaignName(r.campaignId), csv: (r) => env.campaignName(r.campaignId) },
    { key: "channel", label: "Channel", cell: (r) => env.channelName(r.channelId), sort: (r) => env.channelName(r.channelId), csv: (r) => env.channelName(r.channelId) },
    { key: "brand", label: "Brand", cell: (r) => env.brandName(r.brandId), sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId) },
    { key: "product", label: "Product", cell: (r) => env.productName(r.productId), sort: (r) => env.productName(r.productId), csv: (r) => env.productName(r.productId) },
    { key: "week", label: "Week", cell: (r) => fmtDateShort(r.week), sort: (r) => r.week, csv: (r) => r.week },
    { key: "reach", label: "Reach", right: true, cell: (r) => count(reach(r)), sort: (r) => Number(reach(r)), csv: (r) => reach(r) },
    { key: "conversions", label: "Conversions", right: true, cell: (r) => count(conversions(r)), sort: (r) => Number(conversions(r)), csv: (r) => conversions(r) },
    {
      key: "cost",
      label: "Cost",
      right: true,
      money: (r) => env.currencyOf(r.brandId),
      cell: (r) => (env.canSeeCost ? <Money env={env} value={cost(r)} brandId={r.brandId} /> : <Masked />),
      sort: (r) => (env.canSeeCost ? cost(r) : 0),
      csv: (r) => (env.canSeeCost ? cost(r) : MASKED_FIELD),
    },
    { key: "file", label: "Source", cell: (r) => <span className="text-xs">{fileOf(r)}</span>, sort: fileOf, csv: fileOf },
  ];

  const batchColumns: Column<ImportBatch>[] = [
    { key: "file", label: "File or feed", cell: (b) => b.fileName, sort: (b) => b.fileName, csv: (b) => b.fileName },
    { key: "source", label: "Source", cell: (b) => <span className="text-xs">{b.source}</span>, sort: (b) => b.source, csv: (b) => b.source },
    { key: "channel", label: "Channel", cell: (b) => env.channelName(b.channelId), sort: (b) => env.channelName(b.channelId), csv: (b) => env.channelName(b.channelId) },
    { key: "brand", label: "Brand", cell: (b) => env.brandName(b.brandId), sort: (b) => env.brandName(b.brandId), csv: (b) => env.brandName(b.brandId) },
    { key: "by", label: "Imported by", cell: (b) => env.personName(b.importedBy), sort: (b) => env.personName(b.importedBy), csv: (b) => env.personName(b.importedBy) },
    { key: "at", label: "When", cell: (b) => <span className="text-xs">{fmtStamp(b.importedAt)}</span>, sort: (b) => b.importedAt, csv: (b) => b.importedAt },
    { key: "status", label: "Status", cell: (b) => <BatchBadge status={b.status} />, sort: (b) => b.status, csv: (b) => b.status },
    { key: "accepted", label: "Accepted", right: true, cell: (b) => b.accepted, sort: (b) => b.accepted, csv: (b) => b.accepted },
    { key: "rejected", label: "Rejected", right: true, cell: (b) => b.rejected, sort: (b) => b.rejected, csv: (b) => b.rejected },
    {
      key: "error",
      label: "Why refused",
      cell: (b) => b.fileError && <span className="text-xs text-destructive" data-testid="batch-file-error">{b.fileError}</span>,
      sort: (b) => b.fileError,
      csv: (b) => b.fileError,
    },
    {
      key: "details",
      label: "Details",
      cell: (b) => <OpenRowButton label={`Open details of ${b.fileName}`} onClick={() => setOpenBatchId(b.id)} />,
    },
  ];

  return (
    <>
      <Card>
        <ListCardHeader
          title={<>Rejected rows ({rejected.length})</>}
          description="Rows that failed their template. Each is corrected where it stands and joins the results once it passes."
          right={<ExternalDataLabel feed="m5.3-partner-results" compact />}
        />
        <CardContent>
          <DataList
            id="connector-rejected"
            rows={rejected}
            columns={rejectedColumns}
            text={(r) => `${env.channelName(r.channelId)} ${fileOf(r)} ${r.reason}`}
            empty={<p className="text-sm text-muted-foreground">No rejected rows here. A row that fails its template waits in this list to be corrected.</p>}
          />
        </CardContent>
      </Card>
      <Card>
        <ListCardHeader
          title="Accepted results"
          description="One row per campaign, connector and week. Only these rows reach the channel totals."
          right={
            <>
              <ExternalDataLabel feed="m5.3-partner-results" />
              <CountChip>{plural(accepted.length, "row")}</CountChip>
            </>
          }
        />
        <CardContent>
          <DataList
            id="connector-results"
            rows={accepted}
            columns={acceptedColumns}
            text={(r) => `${env.campaignName(r.campaignId)} ${env.channelName(r.channelId)} ${env.brandName(r.brandId)}`}
            empty={<EmptyState icon={Table2} title="No accepted results in this scope" hint="Results land here once a file or a feed passes its template." />}
          />
        </CardContent>
      </Card>
      <Card>
        <ListCardHeader
          title="Import history"
          description="Every file and feed run, newest first. Open a run to see the rows it brought."
          right={<CountChip>{plural(newestFirst.length, "run")}</CountChip>}
        />
        <CardContent className="space-y-3">
          {newestFirst.length > 0 && (
            <StatusFilterCards<BatchFilter>
              label="Filter import runs by outcome"
              value={batchStatus}
              onChange={setBatchStatus}
              options={[
                { value: "all", label: "All runs", count: newestFirst.length },
                ...BATCH_STATUSES.map((value) => ({
                  value,
                  label: value,
                  count: newestFirst.filter((b) => b.status === value).length,
                  // The card takes the colour of the outcome pill in the grid.
                  tone: filterTone(BATCH_TONE[value]),
                })),
              ]}
            />
          )}
          <DataList
            id="connector-batches"
            rows={shownBatches}
            outside={{ total: newestFirst.length, active: batchStatus !== "all", onClear: () => setBatchStatus("all") }}
            columns={batchColumns}
            text={(b) => `${b.fileName} ${env.channelName(b.channelId)} ${b.fileError}`}
            statusOf={(b) => b.status}
            statusLabel="outcomes"
            defaultHidden={["by"]}
            empty={
              newestFirst.length > 0 ? (
                <FilteredEmpty onClear={() => setBatchStatus("all")}>No import run in this scope has that outcome.</FilteredEmpty>
              ) : (
                <EmptyState icon={Inbox} title="No imports yet" hint="Every file and feed run is listed here, accepted or refused." />
              )
            }
          />
        </CardContent>
      </Card>
      {openBatch && <BatchDetailSheet env={env} batch={openBatch} onClose={() => setOpenBatchId("")} />}
    </>
  );
}
