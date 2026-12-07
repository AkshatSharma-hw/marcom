/**
 * FR-2.2.05. What each destination received, and what consent stopped. Every run
 * is local and simulated; the consent gate it passes through is the real one.
 */

import { useState } from "react";
import { ArrowLeftRight, Send } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { DataList, type Column } from "@/components/programs/DataList";
import { SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  REJECTION_TEXT, audienceMembers, destinationChannel, destinationSummaries, lastSuccessfulRun, rejectionCounts,
  retryRequest, syncBlockers, syncRows,
  type SyncRow, type SyncRun,
} from "@/data/enterprise/customers";
import type { FeedId } from "@/data/enterprise/externalSources";
import { fmtStamp, plural } from "@/lib/format";
import { SyncBadge } from "./shared";
import { customerActions, type CustomersEnv } from "./useCustomersEnv";

const CHANNEL_NOTE: Record<string, string> = { email: "Email consent", ads: "Ads consent", SMS: "SMS consent" };

/** The seeded X7 connector behind each destination, and the results it sends back. */
const DESTINATION_FEED: Record<string, FeedId> = {
  "CON-006": "m2.2-ajo-results",
  "CON-007": "m2.2-meta-results",
  "CON-008": "m2.2-google-results",
};

function RejectionsDialog({ env, run, onClose }: { env: CustomersEnv; run: SyncRun; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Rejected rows, {run.id}</DialogTitle>
          <DialogDescription>{plural(run.rowsRejected, "row")} did not reach the destination.</DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Profile</TableHead>
                <TableHead>Reason code</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {run.rejections.map((r) => (
                <TableRow key={r.individualId} data-testid="rejection-row">
                  <TableCell>{env.profileName(r.individualId)} <span className="text-xs text-muted-foreground">{r.individualId}</span></TableCell>
                  <TableCell className="font-mono text-xs">{r.code}</TableCell>
                  <TableCell className="text-xs">{r.reason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ActivationTab({ env }: { env: CustomersEnv }) {
  const [viewing, setViewing] = useState<SyncRun | null>(null);
  const rows = syncRows(env.scopedAudiences, env.destinations, env.syncRuns.records);
  const summaries = destinationSummaries(env.destinations, rows);
  const actions = customerActions(env);
  const blockersOf = (row: SyncRow) =>
    syncBlockers(row.audience, row.destination, audienceMembers(row.audience.rule, row.audience.brandId, env.ctx).length, env.minimum);

  const send = (row: SyncRow, retry = false) => {
    const run = actions.sync(row.audience, row.destination, retry ? retryRequest(row.latest) : undefined);
    if (run.status === "Failed") toast.error(`${row.destination.name} failed: ${run.failureReason}`);
    else toast.success(`${plural(run.rowsSent, "row")} sent, ${run.removedForConsent} removed for consent (simulated)`);
  };

  const state = (r: SyncRow) => r.latest?.status ?? "Not run";
  const columns: Column<SyncRow>[] = [
    { key: "audience", label: "Audience", sort: (r) => r.audience.name, csv: (r) => r.audience.name, cell: (r) => r.audience.name },
    {
      key: "destination",
      label: "Destination",
      sort: (r) => r.destination.name,
      csv: (r) => r.destination.name,
      cell: (r) => (
        <div>
          {r.destination.name}
          <div className="text-xs text-muted-foreground">{CHANNEL_NOTE[destinationChannel(r.destination)]}</div>
        </div>
      ),
    },
    {
      key: "status",
      label: "Sync status",
      sort: state,
      csv: state,
      cell: (r) => {
        const success = r.latest?.status === "Failed" ? lastSuccessfulRun(env.syncRuns.records, r.audience.id, r.destination.id) : null;
        return (
          <div className="max-w-xs space-y-1">
            <SyncBadge status={state(r)} />
            {r.latest?.status === "Failed" && (
              <div className="text-xs">
                <p className="text-destructive"><span className="font-mono">{r.latest.failureCode}</span>: {r.latest.failureReason}</p>
                <p className="text-muted-foreground">{success ? `Last successful sync ${fmtStamp(success.at)} UTC.` : "No successful sync yet."}</p>
              </div>
            )}
          </div>
        );
      },
    },
    { key: "lastRun", label: "Last run", sort: (r) => r.latest?.at ?? "", csv: (r) => r.latest?.at ?? "", cell: (r) => (r.latest ? `${fmtStamp(r.latest.at)} UTC` : "Not run") },
    { key: "sent", label: "Rows sent", right: true, sort: (r) => r.latest?.rowsSent ?? 0, csv: (r) => r.latest?.rowsSent ?? 0, cell: (r) => r.latest?.rowsSent ?? 0 },
    { key: "rejected", label: "Rows rejected", right: true, sort: (r) => r.latest?.rowsRejected ?? 0, csv: (r) => r.latest?.rowsRejected ?? 0, cell: (r) => r.latest?.rowsRejected ?? 0 },
    {
      key: "codes",
      label: "Reason codes",
      csv: (r) => (r.latest ? rejectionCounts(r.latest).map((c) => `${c.code} ${c.count}`).join("; ") : ""),
      cell: (r) =>
        r.latest && r.latest.rowsRejected > 0 ? (
          <div className="space-y-0.5 text-xs">
            {rejectionCounts(r.latest).map((c) => (
              <div key={c.code} title={REJECTION_TEXT[c.code]}><span className="font-mono">{c.code}</span> {c.count}</div>
            ))}
            <button type="button" className="text-info underline" onClick={() => setViewing(r.latest)}>View rows</button>
          </div>
        ) : <span className="text-xs text-muted-foreground">None</span>,
    },
    {
      key: "actions",
      label: "Run",
      cell: (r) => {
        if (!env.isOps) return <span className="text-xs text-muted-foreground">Read only</span>;
        const blockers = blockersOf(r);
        if (blockers.length > 0) return <span className="text-xs text-muted-foreground" data-testid="sync-blocked">{blockers[0]}</span>;
        return r.latest?.status === "Failed" ? (
          <Button size="sm" aria-label={`Retry ${r.audience.name} to ${r.destination.name}`} onClick={() => send(r, true)}>Retry</Button>
        ) : (
          <Button size="sm" variant="outline" aria-label={`Run ${r.audience.name} to ${r.destination.name}`} onClick={() => send(r)}>Run sync</Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SimulatedChip>Simulated runs</SimulatedChip>
        No row leaves the app. Consent is checked on every run, a retry included, and the count removed goes to the enforcement log.
      </div>
      <SectionHeading
        icon={<Send />}
        title="Destinations"
        tone={summaries.some((s) => s.state === "Failed") ? "destructive" : "neutral"}
        summary={`${plural(summaries.reduce((sum, s) => sum + s.rowsSent, 0), "row")} sent · ${summaries.reduce((sum, s) => sum + s.rowsRejected, 0)} rejected · latest run of each audience`}
      />
      {/* Two across until xl: at four across a card is 163px wide at 1024px, too
          narrow for the status badge beside the name or for the data-source label. */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summaries.map((s) => (
          <Card key={s.id} data-testid="destination-card">
            <CardContent className="space-y-1.5 p-3">
              <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                <span className="min-w-0 text-sm font-medium">{s.destination.name}</span>
                <SyncBadge status={s.state} />
              </div>
              {DESTINATION_FEED[s.destination.id] && <ExternalDataLabel feed={DESTINATION_FEED[s.destination.id]} compact />}
              <dl className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                <dt>Rows sent</dt><dd className="text-right tabular-nums text-foreground">{s.rowsSent}</dd>
                <dt>Rows rejected</dt><dd className="text-right tabular-nums text-foreground">{s.rowsRejected}</dd>
              </dl>
              <p className="text-xs text-muted-foreground">{s.lastRunAt ? `Last run ${fmtStamp(s.lastRunAt)} UTC` : "No audience sends here yet"}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <SectionHeading
        icon={<ArrowLeftRight />}
        title="Audience syncs"
        summary={`${plural(rows.length, "audience and destination pair")} · ${rows.filter((r) => r.latest?.status === "Failed").length} failed · ${rows.filter((r) => !r.latest).length} not run`}
      />
      <DataList
        id="syncs"
        rows={rows}
        columns={columns}
        text={(r) => `${r.audience.name} ${r.destination.name}`}
        statusOf={state}
        empty={<EmptyState icon={Send} title="Nothing to sync in this scope" hint="Rows appear here once an audience names a destination." />}
      />
      {viewing && <RejectionsDialog env={env} run={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
