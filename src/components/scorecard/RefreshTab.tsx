/**
 * FR-8.3.05. Daily for operational KPIs, weekly for pipeline, quarterly for
 * brand health. Every run is logged here. No connector exists, so the log is
 * seeded and a retry writes a local, simulated run.
 */

import { useMemo } from "react";
import { History } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { ExternalDataLabel } from "@/components/marcomm/ExternalData";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  canRetryRefresh,
  refreshFeeds,
  refreshStateFor,
  type RefreshRun,
} from "@/data/enterprise/scorecard";
import { fmtStamp } from "@/lib/format";

import { ScorecardList, type ListColumn } from "./ScorecardList";
import { useRetryRefresh, type ScorecardModel } from "./useScorecard";

const COLUMNS: ListColumn<RefreshRun>[] = [
  { key: "scheduled", label: "Scheduled", value: (r) => r.scheduledFor, cell: (r) => fmtStamp(r.scheduledFor) },
  { key: "source", label: "Source", value: (r) => r.source },
  { key: "cadence", label: "Schedule", value: (r) => r.cadence, cell: (r) => <span className="capitalize">{r.cadence}</span> },
  { key: "status", label: "Result", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status === "Missed" ? "Failed" : "Succeeded"}>{r.status}</StatusBadge> },
  { key: "ran", label: "Ran at", value: (r) => r.ranAt ?? "", cell: (r) => (r.ranAt ? fmtStamp(r.ranAt) : "Did not run") },
  { key: "records", label: "Records", value: (r) => r.recordsLoaded, optional: true },
  { key: "note", label: "Note", value: (r) => r.note },
];

export function RefreshTab({ model }: { model: ScorecardModel }) {
  const { ctx, refreshLog, role } = model;
  const feeds = useMemo(() => refreshFeeds(ctx.dictionary), [ctx.dictionary]);
  const retry = useRetryRefresh(model);
  const canRetry = canRetryRefresh(role);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ExternalDataLabel feed="m8.3-refresh-runs" />
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Feed</TableHead>
              <TableHead>KPI class</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead>Last refresh</TableHead>
              <TableHead>Next due</TableHead>
              <TableHead>State</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {feeds.map((feed) => {
              const state = refreshStateFor({ source: feed.source, refresh: feed.cadence }, ctx.refreshLog);
              return (
                <TableRow key={feed.id} data-testid={`feed-${feed.id}`}>
                  <TableCell className="font-medium">{feed.source}</TableCell>
                  <TableCell>{feed.kind}</TableCell>
                  <TableCell className="capitalize">{feed.cadence}</TableCell>
                  <TableCell>{state.lastRefreshAt ? fmtStamp(state.lastRefreshAt) : "Not refreshed yet"}</TableCell>
                  <TableCell>{state.nextDueAt ? fmtStamp(state.nextDueAt) : "Not scheduled"}</TableCell>
                  <TableCell>
                    {state.stale ? <StatusBadge status="Failed">Stale</StatusBadge> : <StatusBadge status="On track">Current</StatusBadge>}
                  </TableCell>
                  <TableCell>
                    {state.stale && canRetry && (
                      <Button size="sm" variant="outline" aria-label={`Retry ${feed.source}`} onClick={() => retry(feed)}>Retry (simulated)</Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ScorecardList
        listId="refresh-log"
        rows={refreshLog.records}
        columns={COLUMNS}
        pageSize={20}
        defaultSort={{ key: "scheduled", dir: "desc" }}
        empty={
          <EmptyState
            icon={History}
            title="No refresh runs yet"
            hint="Every scheduled refresh is logged here, whether it ran or was missed."
          />
        }
      />
    </div>
  );
}
