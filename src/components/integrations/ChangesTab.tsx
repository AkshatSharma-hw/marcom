/** FR-X7.05. Mapping and schedule changes, who must approve them, and the log. */

import { useState } from "react";
import { Ban, CircleCheck, GitPullRequest, History, Hourglass, Undo2 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import {
  changeLog, decisionBlockers, describeChange, type ChangeLogRow, type ChangeRequest, type ChangeStatus,
} from "@/data/enterprise/integrations";
import { fmtDateShort, fmtStamp, plural } from "@/lib/format";
import { ChangeStatusBadge } from "./shared";
import type { IntegrationsEnv } from "./useIntegrationsEnv";

type StatusFilter = "all" | ChangeStatus;

export function ChangesTab(props: {
  env: IntegrationsEnv;
  onReview: (changeId: string) => void;
  onProposeSchedule: (connectorId: string) => void;
}) {
  const { env, onReview, onProposeSchedule } = props;
  /* Which status card is chosen. View state only: it narrows the rows handed to the list. */
  const [status, setStatus] = useState<StatusFilter>("all");
  const countOf = (s: ChangeStatus) => env.scopedChanges.filter((c) => c.status === s).length;
  const rows = status === "all" ? env.scopedChanges : env.scopedChanges.filter((c) => c.status === status);
  const approver = (c: ChangeRequest) => {
    const owner = env.connectorOf(c.connectorId).ownerStakeholderId;
    return owner === "" ? "No owner" : env.personName(owner);
  };
  const connector = (c: { connectorId: string }) => env.connectorName(c.connectorId);
  const raisedBy = (c: ChangeRequest) => env.personName(c.raisedBy);

  const columns: Column<ChangeRequest>[] = [
    { key: "id", label: "Change", cell: (c) => <span className="font-mono text-xs">{c.id}</span>, sort: (c) => c.id, csv: (c) => c.id },
    { key: "connector", label: "Connector", cell: connector, sort: connector, csv: connector },
    { key: "kind", label: "Kind", cell: (c) => c.kind, sort: (c) => c.kind, csv: (c) => c.kind },
    { key: "what", label: "What changes", cell: describeChange, csv: describeChange },
    { key: "raisedBy", label: "Raised by", cell: raisedBy, sort: raisedBy, csv: raisedBy },
    { key: "raisedAt", label: "Raised", cell: (c) => fmtDateShort(c.raisedAt), sort: (c) => c.raisedAt, csv: (c) => c.raisedAt },
    { key: "approver", label: "System owner", cell: approver, sort: approver, csv: approver },
    { key: "status", label: "Status", cell: (c) => <ChangeStatusBadge status={c.status} />, sort: (c) => c.status, csv: (c) => c.status },
    {
      key: "actions",
      label: "Actions",
      cell: (c) => {
        const canDecide = decisionBlockers(c, env.connectorOf(c.connectorId), env.actorId, env.personName, env.role).length === 0;
        return (
          <Button size="sm" variant={canDecide ? "default" : "outline"} aria-label={`Review ${c.id}`} onClick={() => onReview(c.id)}>
            {canDecide ? "Review and decide" : "View"}
          </Button>
        );
      },
    },
  ];

  const actor = (r: ChangeLogRow) => env.personName(r.actorStakeholderId);
  const logColumns: Column<ChangeLogRow>[] = [
    { key: "at", label: "When", cell: (r) => <span className="whitespace-nowrap text-xs">{fmtStamp(r.at)} UTC</span>, sort: (r) => r.at, csv: (r) => r.at },
    { key: "change", label: "Change", cell: (r) => <span className="font-mono text-xs">{r.changeId}</span>, sort: (r) => r.changeId, csv: (r) => r.changeId },
    { key: "connector", label: "Connector", cell: connector, sort: connector, csv: connector },
    { key: "action", label: "Action", cell: (r) => r.action, sort: (r) => r.action, csv: (r) => r.action },
    { key: "actor", label: "By", cell: actor, sort: actor, csv: actor },
    { key: "summary", label: "What changes", cell: (r) => r.summary, csv: (r) => r.summary },
    { key: "note", label: "Note", cell: (r) => <span className="text-xs">{r.note ?? ""}</span>, csv: (r) => r.note ?? "" },
  ];

  const propose = env.canRaise ? (
    <Button size="sm" onClick={() => onProposeSchedule("")}>Propose schedule change</Button>
  ) : undefined;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        A mapping or schedule change stays out of the live configuration until the connector's system owner approves it.
        No one can approve their own change. Mapping changes start on the field mapping tab.
      </p>
      {env.scopedChanges.length > 0 && (
        <div className="space-y-2">
          <StatusFilterCards<StatusFilter>
            label="Filter changes by status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All changes", count: env.scopedChanges.length, icon: <GitPullRequest /> },
              { value: "Pending approval", label: "Pending approval", count: countOf("Pending approval"), tone: "warning", icon: <Hourglass /> },
              { value: "Deployed", label: "Deployed", count: countOf("Deployed"), tone: "success", icon: <CircleCheck /> },
              { value: "Rejected", label: "Rejected", count: countOf("Rejected"), tone: "destructive", icon: <Ban /> },
              { value: "Withdrawn", label: "Withdrawn", count: countOf("Withdrawn"), icon: <Undo2 /> },
            ]}
          />
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {rows.length} of {plural(env.scopedChanges.length, "change")} in scope. Open one to see its route and history.
          </p>
        </div>
      )}
      {env.scopedChanges.length > 0 && rows.length === 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          <span>
            No change in this scope is {status.toLowerCase()}.{" "}
            <button type="button" className="text-info hover:underline" onClick={() => setStatus("all")}>
              Show all changes
            </button>
          </span>
          {propose}
        </div>
      ) : (
        <DataList
          id="changes"
          rows={rows}
          outside={{ total: env.scopedChanges.length, active: status !== "all", onClear: () => setStatus("all") }}
          columns={columns}
          text={(c) => [c.id, connector(c), c.kind, c.reason, raisedBy(c), approver(c)].join(" ")}
          statusOf={(c) => c.status}
          statusLabel="statuses"
          actions={propose}
          empty={
            <EmptyState
              icon={GitPullRequest}
              title="No changes in this scope. Mapping and schedule changes wait here for approval."
              actionSlot={propose}
            />
          }
        />
      )}
      <div className="space-y-2">
        <SectionHeading
          icon={<History />}
          title="Change log"
          summary={`${plural(env.scopedChanges.reduce((sum, c) => sum + c.history.length, 0), "step")} across ${plural(env.scopedChanges.length, "change")}`}
        />
        <DataList
          id="change-log"
          rows={changeLog(env.scopedChanges)}
          columns={logColumns}
          text={(r) => [r.changeId, connector(r), r.action, actor(r), r.note ?? ""].join(" ")}
          statusOf={(r) => r.action}
          statusLabel="actions"
          empty={<p className="text-sm text-muted-foreground">Nothing logged in this scope yet.</p>}
        />
      </div>
    </div>
  );
}
