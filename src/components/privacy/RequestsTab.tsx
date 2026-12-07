/** FR-X1.04: the request list with its timers. */

import { useState } from "react";
import { CircleCheck, Hourglass, Inbox, ListChecks, Plus, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CountChip } from "@/components/platform/CountChip";
import { StatusFilterCards, type StatusFilterOption } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  DPO_ROLE, DSR_NEAR_DAYS, canLogRequest, personName, requestTimer,
  type DataSubjectRequest, type RequestStatus, type RequestTimer, type TimerState,
} from "@/data/enterprise/privacy";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RequestDetailDialog } from "./RequestDetailDialog";
import { RequestFormDialog } from "./RequestFormDialog";
import { SimulatedClock, TimerBadge } from "./shared";
import type { PrivacyEnv } from "./usePrivacyEnv";

interface RequestRow extends DataSubjectRequest {
  person: string;
  timer: RequestTimer;
}

const TIMER_TEXT: Partial<Record<RequestTimer["state"], string>> = {
  "Near deadline": "text-warning",
  Overdue: "text-destructive",
};

type TimerFilter = "all" | TimerState;

/* The badge's tone map is fixed, so each status borrows the one with its meaning. */
const STATUS_TONE: Record<RequestStatus, string> = { Open: "In progress", Completed: "Completed", Refused: "Archived" };

export function RequestsTab({ env }: { env: PrivacyEnv }) {
  const [logging, setLogging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<TimerFilter>("all");
  const { brandName, marketName } = env.names;
  const canLog = canLogRequest(env.role);

  const people = new Map(env.input.individuals.map((p) => [p.id, p]));
  const rows: RequestRow[] = env.scopedRequests.map((r) => ({
    ...r,
    person: personName(people.get(r.individualId)),
    timer: requestTimer(r, env.clock.nowMs),
  }));
  const open = env.requests.records.find((r) => r.id === openId);
  const countOf = (state: TimerState) => rows.filter((r) => r.timer.state === state).length;
  const shown = filter === "all" ? rows : rows.filter((r) => r.timer.state === filter);
  const options: StatusFilterOption<TimerFilter>[] = [
    { value: "all", label: "All requests", count: rows.length, icon: <ListChecks /> },
    // Blue, like the pill in the rows under it: a request inside its deadline is
    // still in progress. The card was green while its own rows were not.
    { value: "Within deadline", label: "Within deadline", count: countOf("Within deadline"), tone: "info", icon: <CircleCheck /> },
    { value: "Near deadline", label: "Near deadline", count: countOf("Near deadline"), tone: "warning", icon: <Hourglass /> },
    { value: "Overdue", label: "Overdue", count: countOf("Overdue"), tone: "destructive", icon: <TriangleAlert /> },
    { value: "Closed", label: "Closed", count: countOf("Closed"), icon: <Inbox /> },
  ];

  const columns: Column<RequestRow>[] = [
    {
      key: "id",
      label: "Request",
      sort: (r) => r.id,
      csv: (r) => r.id,
      cell: (r) => (
        <button
          type="button"
          className="rounded-sm font-mono text-xs text-info underline transition-colors hover:text-info/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setOpenId(r.id)}
        >
          {r.id}
        </button>
      ),
    },
    { key: "type", label: "Type", cell: (r) => r.type, sort: (r) => r.type, csv: (r) => r.type },
    { key: "person", label: "Person", cell: (r) => r.person, sort: (r) => r.person, csv: (r) => r.person },
    { key: "brand", label: "Brand", cell: (r) => brandName(r.brandId), sort: (r) => brandName(r.brandId), csv: (r) => brandName(r.brandId) },
    { key: "market", label: "Market", cell: (r) => marketName(r.market), sort: (r) => marketName(r.market), csv: (r) => marketName(r.market) },
    { key: "received", label: "Received", cell: (r) => fmtDate(r.receivedOn), sort: (r) => r.receivedOn, csv: (r) => r.receivedOn },
    { key: "due", label: "Deadline", cell: (r) => fmtDate(r.dueOn), sort: (r) => r.dueOn, csv: (r) => r.dueOn },
    {
      key: "timer",
      label: "Timer",
      sort: (r) => r.timer.daysLeft,
      csv: (r) => r.timer.text,
      cell: (r) => (
        <div className="space-y-0.5" data-testid="request-timer">
          <TimerBadge timer={r.timer} status={r.status} />
          <div className={cn("text-xs text-muted-foreground", TIMER_TEXT[r.timer.state])}>{r.timer.text}</div>
        </div>
      ),
    },
    { key: "identity", label: "Identity check", cell: (r) => r.identityCheck, sort: (r) => r.identityCheck, csv: (r) => r.identityCheck },
    { key: "status", label: "Status", cell: (r) => <StatusBadge status={STATUS_TONE[r.status]}>{r.status}</StatusBadge>, sort: (r) => r.status, csv: (r) => r.status },
  ];

  return (
    <div className="space-y-4">
      <SimulatedClock env={env} />
      {rows.length > 0 && (
        <StatusFilterCards
          label="Filter requests by timer"
          options={options}
          value={filter}
          onChange={(value) => setFilter(value)}
        />
      )}
      <Card>
        <CardHeading
          title="Data subject requests"
          description={
            <>
              A request turns amber {DSR_NEAR_DAYS} days before its deadline. Once overdue it turns red and notifies the data protection officer ({DPO_ROLE}) once. A request id opens its steps.
            </>
          }
          right={
            <>
              <CountChip className="shrink-0">Showing {shown.length} of {rows.length}</CountChip>
            </>
          }
          className="pb-2"
        />
        <CardContent>
          <DataList
            id="privacy-requests"
            rows={shown}
            outside={{ total: rows.length, active: filter !== "all", onClear: () => setFilter("all") }}
            columns={columns}
            text={(r) => `${r.id} ${r.type} ${r.person} ${brandName(r.brandId)} ${marketName(r.market)}`}
            statusOf={(r) => r.timer.state}
            statusLabel="timers"
            actions={canLog ? (
              <Button size="sm" onClick={() => setLogging(true)}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Log request
              </Button>
            ) : undefined}
            empty={
              rows.length > 0 ? (
                <EmptyState
                  icon={Inbox}
                  title={`No request is ${filter === "Closed" ? "closed" : filter.toLowerCase()}`}
                  hint="The other cards hold the rest of the requests in this scope."
                  action={{ label: "Show all requests", onClick: () => setFilter("all") }}
                />
              ) : (
                <EmptyState
                  icon={Inbox}
                  title="No requests in this scope"
                  hint="People can ask to see, correct or erase their data. Each request is timed here."
                  action={canLog ? { label: "Log request", onClick: () => setLogging(true) } : undefined}
                />
              )
            }
          />
        </CardContent>
      </Card>

      {logging && <RequestFormDialog env={env} onClose={() => setLogging(false)} />}
      {open && <RequestDetailDialog key={open.id} env={env} request={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}
