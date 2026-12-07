/**
 * FR-6.4.04. Content items by market. A cell shows published only when a live-version
 * record exists, whatever the task says. A vendor's other cells are masked.
 */

import { useState } from "react";
import { Flag, Lock, Table2 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  MARKET_STATUSES, MASKED_LABEL, type MatrixCell, type MatrixRow,
} from "@/data/enterprise/localization";

import { MarketStatusBadge } from "./shared";
import type { LocalizationActions, LocalizationEnv } from "./useLocalizationEnv";

const ANY = "any";

interface Row extends MatrixRow {
  brand: string;
}

function CellView(props: { cell: MatrixCell; entryId: string; onOpen: (taskId: string) => void; onRequest?: () => void }) {
  const { cell, entryId, onOpen, onRequest } = props;
  const data = { "data-testid": "matrix-cell", "data-entry": entryId, "data-market": cell.marketId, "data-status": cell.masked ? MASKED_LABEL : cell.status };
  if (cell.masked) {
    return (
      <span {...data} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Lock className="h-3 w-3" aria-hidden="true" /> {MASKED_LABEL}
      </span>
    );
  }
  const badge = <MarketStatusBadge status={cell.status} />;
  return (
    <div {...data} className="space-y-0.5">
      {cell.taskId && <button type="button" aria-label={`Open task, ${cell.status}`} onClick={() => onOpen(cell.taskId as string)}>{badge}</button>}
      {!cell.taskId && onRequest && <button type="button" aria-label="Request a translation" onClick={onRequest}>{badge}</button>}
      {!cell.taskId && !onRequest && badge}
      {cell.note && <p className="text-[11px] text-muted-foreground">{cell.note}</p>}
      {cell.flagged && (
        <p className="flex items-center gap-1 text-[11px] text-warning" data-testid="matrix-flag">
          <Flag className="h-3 w-3" aria-hidden="true" /> Field on fallback
        </p>
      )}
    </div>
  );
}

export function StatusTab({ env, actions }: { env: LocalizationEnv; actions: LocalizationActions }) {
  const [only, setOnly] = useState(ANY);

  const rows = env.matrix
    .filter((row) => only === ANY || Object.values(row.cells).some((cell) => !cell.masked && cell.status === only))
    .map((row): Row => ({ ...row, brand: env.brandName(row.entry.brandId) }));

  const columns: Column<Row>[] = [
    { key: "title", label: "Content item", sort: (r) => r.entry.title, csv: (r) => r.entry.title, cell: (r) => <span className="font-medium">{r.entry.title}</span> },
    { key: "brand", label: "Brand", sort: (r) => r.brand, csv: (r) => r.brand, cell: (r) => r.brand },
    ...env.scopedMarkets.map((market): Column<Row> => ({
      key: market.id,
      label: market.name,
      sort: (r) => (r.cells[market.id].masked ? -1 : MARKET_STATUSES.indexOf(r.cells[market.id].status)),
      csv: (r) => (r.cells[market.id].masked ? MASKED_LABEL : r.cells[market.id].status),
      cell: (r) => (
        <CellView
          cell={r.cells[market.id]}
          entryId={r.id}
          onOpen={(taskId) => actions.openTask("editor", taskId)}
          onRequest={env.requestableEntries.some((e) => e.id === r.id) ? () => actions.newRequest(r.id) : undefined}
        />
      ),
    })),
  ];

  const statusPicker = (
    <Select value={only} onValueChange={setOnly}>
      <SelectTrigger className="h-8 w-44" aria-label="Filter by market status"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>Any market status</SelectItem>
        {MARKET_STATUSES.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <Card>
      <CardHeading
        title="Market status"
        beside={
          <>
            <ExternalDataLabel feed="m6.4-contentful-live" />
          </>
        }
        description="Published means the locale version is live. An approved or delivered translation stays approved until it is."
        className="pb-2"
      />
      <CardContent>
        {env.matrix.length > 0 && rows.length === 0 ? (
          <div className="space-y-2">
            {statusPicker}
            <p className="text-sm text-muted-foreground">No content item has a market at this status.</p>
          </div>
        ) : (
          <DataList
            id="loc-matrix"
            rows={rows}
            columns={columns}
            text={(r) => `${r.entry.title} ${r.brand}`}
            statusOf={(r) => r.brand}
            statusLabel="brands"
            actions={statusPicker}
            empty={
              <EmptyState
                icon={Table2}
                title="Content items show here, market by market"
                hint="Nothing is in this scope yet."
                action={env.canRequest ? { label: "New translation request", onClick: () => actions.newRequest() } : undefined}
              />
            }
          />
        )}
      </CardContent>
    </Card>
  );
}
