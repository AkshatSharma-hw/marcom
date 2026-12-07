/** One queue: seed approvals, M7.1's approvals and governed steps, read live. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Hourglass, Inbox, ListChecks, Pause, Play, TriangleAlert } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards, type StatusFilterOption } from "@/components/platform/StatusFilterCards";
import { ganttTone } from "@/components/platform/tones";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RISK_TIERS } from "@/data/enterprise/execution";
import { effectiveDueIso, isMine, pauseBlockReason, rowOverdue, type QueueRow, type StepDecision } from "@/data/enterprise/approvalGov";
import { fmtStamp, plural } from "@/lib/format";
import { DecisionButtons, RowStatus, SourceChip, TierCell } from "./shared";
import type { ApprovalGovEnv } from "./useApprovalGovEnv";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";

function PauseDialog({ env, row, onClose }: { env: ApprovalGovEnv; row: QueueRow; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const save = () => {
    const refused = env.pause(row, reason);
    if (refused) setError(refused);
    else onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Wait on the requester: {row.title}</DialogTitle>
          <DialogDescription>The deadline stops until you resume, and the wait is left out of the cycle time.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={error ? { reason: error } : {}} />
        <Field id="pause-reason" label="What the requester needs to answer" error={error || undefined}>
          <Textarea id="pause-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Wait on requester</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* The three ways an open row can stand against its deadline, for the cards above the list. */
type Standing = "within" | "paused" | "overdue";
type QueueFilter = "all" | Standing;
type QueueView = "list" | "timeline";

const STANDING_LABEL: Record<Standing, string> = {
  within: "Within deadline",
  paused: "Waiting on requester",
  overdue: "Overdue",
};

/**
 * What the Status column shows for a row, as words and as the status its colour
 * comes from. `RowStatus` draws the same three cases, so a timeline bar and the
 * row's pill always agree.
 */
function shownStatus(row: QueueRow, overdue: boolean): { label: string; status: string } {
  if (row.paused) return { label: "Waiting on requester", status: "Changes Requested" };
  if (overdue && row.status !== "Escalated") return { label: "Overdue", status: "SLA breached" };
  return { label: row.status, status: row.status };
}

const VIEWS: readonly { value: QueueView; label: string }[] = [
  { value: "list", label: "List" },
  { value: "timeline", label: "Timeline" },
];

const ROUTE_ORDER: readonly QueueRow["route"][] = ["Fast track", "Full review", "Single approver"];

export function QueueTab(props: { env: ApprovalGovEnv; onDecide: (row: QueueRow, status: StepDecision) => void; onRaise?: () => void }) {
  const { env, onDecide, onRaise } = props;
  /* A row's title is its subject's name, resolved for the whole queue without
     knowing who reads it. An approval on a Restricted communication is masked here. */
  const redact = useRestrictedRedactor();
  const { gov } = env;
  const [mineOnly, setMineOnly] = useState(false);
  const [pausing, setPausing] = useState<QueueRow | null>(null);
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [view, setView] = useState<QueueView>("list");

  const openRows = env.rows.filter((r) => r.open && (!mineOnly || isMine(r, env.actor.stakeholderId)));
  const standingOf = (r: QueueRow): Standing =>
    r.paused ? "paused" : rowOverdue(r, gov.pauses.records, gov.nowMs) ? "overdue" : "within";
  const countOf = (standing: Standing) => openRows.filter((r) => standingOf(r) === standing).length;
  const rows = filter === "all" ? openRows : openRows.filter((r) => standingOf(r) === filter);
  const deadline = (r: QueueRow) => effectiveDueIso(r, gov.pauses.records, gov.nowMs);
  const approverText = (r: QueueRow) =>
    r.escalatedToStakeholderId ? `${gov.personName(r.approverStakeholderId)}, escalated to ${gov.personName(r.escalatedToStakeholderId)}` : gov.personName(r.approverStakeholderId);

  const columns: Column<QueueRow>[] = [
    {
      key: "subject", label: "Subject", sort: (r) => redact(r.title), csv: (r) => redact(r.title),
      cell: (r) => (
        <div className="min-w-[10rem]">
          {/* AGOV-005: a subject routed to someone else is plain text with its approver. */}
          {env.opensRecord(r)
            ? <Link to={r.href} className="font-medium text-info hover:underline">{redact(r.title)}</Link>
            : <span className="font-medium" data-testid="queue-subject-text">{redact(r.title)} · with {approverText(r)}</span>}
          <div className="font-mono text-xs text-muted-foreground">{r.id}</div>
        </div>
      ),
    },
    { key: "source", label: "Raised from", sort: (r) => r.source, csv: (r) => r.source, cell: (r) => <SourceChip source={r.source} /> },
    { key: "brand", label: "Brand", sort: (r) => gov.brandName(r.brandId), csv: (r) => gov.brandName(r.brandId), cell: (r) => gov.brandName(r.brandId) },
    { key: "tier", label: "Risk", sort: (r) => (r.tier ? RISK_TIERS.indexOf(r.tier) : -1), csv: (r) => r.tier ?? "Not an asset", cell: (r) => <TierCell row={r} /> },
    { key: "route", label: "Route", sort: (r) => r.route, csv: (r) => r.route, cell: (r) => r.route },
    { key: "approver", label: "Approver", sort: approverText, csv: approverText, cell: (r) => <div className="min-w-[9rem] text-xs">{approverText(r)}</div> },
    { key: "deadline", label: "Deadline", sort: deadline, csv: deadline, cell: (r) => <span className="whitespace-nowrap text-xs tabular-nums">{fmtStamp(deadline(r))} UTC</span> },
    {
      key: "status", label: "Status", sort: (r) => r.status, csv: (r) => (r.paused ? "Waiting on requester" : r.status),
      cell: (r) => <RowStatus row={r} overdue={rowOverdue(r, gov.pauses.records, gov.nowMs)} />,
    },
    {
      key: "actions", label: "Action",
      cell: (r) => {
        const canPause = pauseBlockReason(r, env.actor.stakeholderId) === null;
        return (
          <div className="flex items-center justify-end gap-1.5">
            {env.canDecide(r) && <DecisionButtons compact title={redact(r.title)} onPick={(status) => onDecide(r, status)} approveAndRejectOnly={r.source === "Execution"} />}
            {canPause && (
              <Button size="sm" variant="ghost" className="h-7 px-2" aria-label={`Wait on requester: ${redact(r.title)}`} title="Wait on requester" onClick={() => setPausing(r)}>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
            {r.paused && isMine(r, env.actor.stakeholderId) && (
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => env.resume(r)}>
                <Play className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Resume
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const options: StatusFilterOption<QueueFilter>[] = [
    { value: "all", label: "All open", count: openRows.length, icon: <ListChecks /> },
    { value: "within", label: STANDING_LABEL.within, count: countOf("within"), tone: "success", icon: <CircleCheck /> },
    { value: "paused", label: STANDING_LABEL.paused, count: countOf("paused"), tone: "warning", icon: <Hourglass /> },
    { value: "overdue", label: STANDING_LABEL.overdue, count: countOf("overdue"), tone: "destructive", icon: <TriangleAlert /> },
  ];

  /* Raised to deadline, on the module's own clock: a bar that ends left of the
     line is past its deadline. The window is whatever the rows shown need. */
  const dayOf = (iso: string) => iso.slice(0, 10);
  const today = dayOf(gov.nowIso);
  const days = rows.flatMap((r) => [dayOf(r.requestedAt), dayOf(deadline(r))]).concat(today).sort();
  const groups: GanttGroup[] = ROUTE_ORDER.flatMap((route) => {
    const inRoute = rows.filter((r) => r.route === route);
    if (inRoute.length === 0) return [];
    const late = inRoute.filter((r) => standingOf(r) === "overdue").length;
    return [{
      id: route,
      label: route,
      summary: `${plural(inRoute.length, "approval")}${late > 0 ? ` · ${late} overdue` : ""}`,
      rows: inRoute.map((r) => {
        const shown = shownStatus(r, rowOverdue(r, gov.pauses.records, gov.nowMs));
        return {
          id: r.id,
          label: redact(r.title),
          sub: `${r.id} · ${approverText(r)}`,
          bars: [{
            id: r.id,
            start: r.requestedAt,
            end: deadline(r),
            label: shown.label,
            tone: ganttTone(shown.status),
            detail: `${redact(r.title)}, waiting on ${approverText(r)}`,
            href: env.opensRecord(r) ? r.href : undefined,
          }],
        };
      }),
    }];
  });

  const emptyFilter = filter !== "all" && openRows.length > 0;

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Everything waiting on a person, wherever it was raised. Approvals raised on Campaign execution sit here beside the others, so an approver has one queue.
      </p>
      <StatusFilterCards label="Filter the queue by standing" options={options} value={filter} onChange={(value) => setFilter(value)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CountChip>Showing {rows.length} of {openRows.length} open{mineOnly ? ", waiting on me" : ""}</CountChip>
          <span className="text-xs text-muted-foreground">
            {view === "timeline" ? "Each bar runs from the day the approval was raised to its deadline. Click a bar to open the approval." : "Deadlines include any time spent waiting on the requester."}
          </span>
        </div>
        <SegmentedToggle label="Queue view" options={VIEWS} value={view} onChange={(value) => setView(value)} />
      </div>
      {view === "timeline" ? (
        <GanttChart
          label="Open approvals from raised to deadline"
          rowHeader="Approval"
          start={days[0]}
          end={days[days.length - 1]}
          today={today}
          groups={groups}
          legend={[
            { label: "Waiting on a person", tone: ganttTone("In Review") },
            { label: "Overdue", tone: ganttTone("SLA breached") },
          ]}
          emptyText={emptyFilter ? `No open approval is ${filter === "paused" ? "waiting on its requester" : STANDING_LABEL[filter as Standing].toLowerCase()}.` : "No approvals are open in this scope."}
        />
      ) : (
        <DataList
          id="approvalgov-queue"
          rows={rows}
          outside={{ total: openRows.length, active: filter !== "all", onClear: () => setFilter("all"), keepStatusFilter: true }}
          columns={columns}
          text={(r) => `${redact(r.title)} ${r.id} ${approverText(r)} ${gov.brandName(r.brandId)}`}
          statusOf={(r) => r.status}
          defaultHidden={["source"]}
          actions={
            <div className="flex items-center gap-2">
              <Checkbox id="queue-mine" checked={mineOnly} onCheckedChange={(on) => setMineOnly(on === true)} />
              <Label htmlFor="queue-mine" className="text-xs font-normal">Only waiting on me</Label>
            </div>
          }
          empty={
            emptyFilter ? (
              <EmptyState
                icon={Inbox}
                title={filter === "paused" ? "No open approval is waiting on its requester" : `No open approval is ${STANDING_LABEL[filter as Standing].toLowerCase()}`}
                hint="The other cards hold the rest of the queue."
                action={{ label: "Show all open", onClick: () => setFilter("all") }}
              />
            ) : (
              <EmptyState
                icon={Inbox}
                title={mineOnly ? "Nothing is waiting on you" : "No approvals are open in this scope"}
                hint="This queue lists every approval still waiting on a person."
                action={mineOnly ? { label: "Show everyone's", onClick: () => setMineOnly(false) } : onRaise && { label: "Raise an approval", onClick: onRaise }}
              />
            )
          }
        />
      )}
      {pausing && <PauseDialog env={env} row={pausing} onClose={() => setPausing(null)} />}
    </div>
  );
}
