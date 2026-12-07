/**
 * One import run, opened from the history: who brought it, what it carried and
 * the rows it left behind, accepted or rejected. A row's cost follows the same
 * rule as the results list: no figure reaches a role that may not see cost.
 */

import { Code, DetailSection, Fact, FactGrid } from "@/components/automation/detailKit";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { rowCost, type ImportBatch } from "@/data/enterprise/connectors";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { BatchBadge, Masked, Money, ResultBadge } from "./shared";
import type { ConnectorsEnv } from "./useConnectorsEnv";

export function BatchDetailSheet({ env, batch, onClose }: { env: ConnectorsEnv; batch: ImportBatch; onClose: () => void }) {
  /* Retail rows are kept on their own tab, so a retail run lists none here. */
  const rows = env.visibleResults.filter((r) => r.batchId === batch.id).sort((a, b) => a.rowNumber - b.rowNumber);
  const template = env.templateOf(batch.channelId);

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="batch-detail">
        <SheetHeader>
          <SheetTitle className="break-all">{batch.fileName}</SheetTitle>
          <SheetDescription>
            <Code>{batch.id}</Code> · {batch.source}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-4">
          <BatchBadge status={batch.status} />

          <FactGrid>
            <Fact label="Channel">{env.channelName(batch.channelId)}</Fact>
            <Fact label="Brand">{env.brandName(batch.brandId)}</Fact>
            <Fact label="Connector">{batch.setupId ? <Code>{batch.setupId}</Code> : "Retail source"}</Fact>
            <Fact label="Imported by">{env.personName(batch.importedBy)}</Fact>
            <Fact label="When">{fmtStamp(batch.importedAt)} UTC</Fact>
            <Fact label="Rows">
              <span className="tabular-nums">{batch.accepted}</span> accepted, <span className="tabular-nums">{batch.rejected}</span> rejected
            </Fact>
            {batch.fileError && (
              <Fact label="Why refused" wide><span className="text-destructive">{batch.fileError}</span></Fact>
            )}
          </FactGrid>

          <DetailSection title="Rows from this import" chip={plural(rows.length, "row")}>
            {rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {batch.setupId
                  ? "No row from this run is in this scope. A refused file saves no rows."
                  : "Retail media rows are listed on the Retail media feed tab."}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-right">Row</TableHead>
                      <TableHead>Campaign</TableHead>
                      <TableHead>Week</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="text-right tabular-nums">{row.rowNumber}</TableCell>
                        <TableCell>
                          {env.campaignName(row.campaignId) || "No campaign"}
                          {row.reason && <span className="block text-xs text-destructive">{row.reason}</span>}
                        </TableCell>
                        <TableCell>{row.week ? fmtDateShort(row.week) : ""}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {env.canSeeCost
                            ? template ? <Money env={env} value={rowCost(template, row.values)} brandId={row.brandId} /> : ""
                            : <Masked />}
                        </TableCell>
                        <TableCell><ResultBadge status={row.status} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </DetailSection>
        </div>
      </SheetContent>
    </Sheet>
  );
}
