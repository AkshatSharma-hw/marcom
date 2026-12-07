/** FR-7.1.03. The queue of assets routed by risk tier. */

import { useState } from "react";
import { CheckCircle2, GitBranch, Hourglass, Inbox, Layers, ShieldCheck, Timer, Undo2 } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RISK_TIERS, TIER_ROUTES, approvalOverdue, type ExecutionApproval } from "@/data/enterprise/execution";
import { fmtStamp, plural } from "@/lib/format";
import { ApprovalBadge, NoneInFilter, RiskChip, Section } from "./shared";
import type { ExecutionEnv } from "./useExecutionEnv";

const stateOf = (approval: ExecutionApproval): string => approval.status;

/* The cards over the queue. "Awaiting decision" is every pending approval, the
   figure the tab's count and the page's tile give; "Overdue" is the part of it
   past its deadline, so the two overlap on purpose. */
type QueueFilter = "all" | "pending" | "overdue" | "approved" | "rejected";

const QUEUE_FILTERS: Record<QueueFilter, { label: string; match: (approval: ExecutionApproval) => boolean }> = {
  all: { label: "All", match: () => true },
  pending: { label: "Awaiting decision", match: (a) => a.status === "Pending" },
  overdue: { label: "Overdue", match: (a) => approvalOverdue(a) },
  approved: { label: "Approved", match: (a) => a.status === "Approved" },
  rejected: { label: "Rejected", match: (a) => a.status === "Rejected" },
};

export function ApprovalsTab(props: { env: ExecutionEnv; onOpen: (approvalId: string) => void; onOpenBoard: () => void }) {
  const { env, onOpen, onOpenBoard } = props;
  const [filter, setFilter] = useState<QueueFilter>("all");
  const assetName = (a: ExecutionApproval) => env.assetOf(a.assetId)?.filename ?? a.assetId;
  const count = (key: QueueFilter) => env.scopedApprovals.filter(QUEUE_FILTERS[key].match).length;
  const queue = env.scopedApprovals.filter(QUEUE_FILTERS[filter].match);

  const columns: Column<ExecutionApproval>[] = [
    {
      key: "asset", label: "Asset", sort: assetName, csv: assetName,
      cell: (a) => <button type="button" className="rounded text-left font-medium transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpen(a.id)}>{assetName(a)}</button>,
    },
    { key: "campaign", label: "Campaign", sort: (a) => env.campaignName(a.campaignId), csv: (a) => env.campaignName(a.campaignId), cell: (a) => env.campaignName(a.campaignId) },
    { key: "task", label: "Task", csv: (a) => env.taskTitle(a.taskId), cell: (a) => <span className="text-xs">{env.taskTitle(a.taskId)}</span> },
    { key: "tier", label: "Risk", sort: (a) => RISK_TIERS.indexOf(a.tier), csv: (a) => a.tier, cell: (a) => <RiskChip tier={a.tier} /> },
    { key: "route", label: "Route", sort: (a) => a.route, csv: (a) => a.route, cell: (a) => a.route },
    {
      key: "approver", label: "Approver", sort: (a) => a.approverRole,
      csv: (a) => `${env.personName(a.approverStakeholderId)} (${a.approverRole})`,
      cell: (a) => (
        <div className="text-xs">
          <div>{env.personName(a.approverStakeholderId)}</div>
          <div className="text-muted-foreground">{a.approverRole}</div>
        </div>
      ),
    },
    { key: "deadline", label: "Deadline", sort: (a) => a.dueAt, csv: (a) => a.dueAt, cell: (a) => <span className="whitespace-nowrap text-xs">{fmtStamp(a.dueAt)} UTC</span> },
    { key: "status", label: "Status", sort: stateOf, csv: stateOf, cell: (a) => <ApprovalBadge approval={a} /> },
    { key: "comment", label: "Comment", csv: (a) => a.comment, cell: (a) => <span className="text-xs">{a.comment}</span> },
  ];

  return (
    <div className="space-y-4">
      <Section
        title="Routing by risk tier"
        icon={<GitBranch />}
        summary={`${plural(RISK_TIERS.length, "tier")} · deadlines from ${Math.min(...RISK_TIERS.map((tier) => TIER_ROUTES[tier].deadlineHours))} to ${Math.max(...RISK_TIERS.map((tier) => TIER_ROUTES[tier].deadlineHours))} hours`}
        hint="The tier comes from the rule check and the claims on the asset, the same reading as Approval governance. Any conflict makes an asset high risk, and a claim is never low."
      >
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Risk tier</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Approver</TableHead>
                <TableHead>Deadline</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {RISK_TIERS.map((tier) => (
                <TableRow key={tier}>
                  <TableCell><RiskChip tier={tier} /></TableCell>
                  <TableCell>{tier === "low" ? "Fast track" : "Full review"}</TableCell>
                  <TableCell>{TIER_ROUTES[tier].approvers[0]}, or {TIER_ROUTES[tier].approvers[1]} if none holds the brand</TableCell>
                  <TableCell>{TIER_ROUTES[tier].deadlineHours} hours</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section
        title="Approval queue"
        icon={<Inbox />}
        tone={env.overdueApprovals.length > 0 ? "destructive" : env.pendingApprovals.length > 0 ? "warning" : "neutral"}
        // An agency's tiles are masked, so the same totals are not restated to it here.
        summary={env.agency ? undefined : `${env.pendingApprovals.length} awaiting decision · ${env.overdueApprovals.length} overdue`}
        hint="Assets submitted from a task, each routed to one approver by its risk tier. Open an asset to read the rule check and decide."
      >
        {env.agency === null && env.scopedApprovals.length > 0 && (
          <StatusFilterCards<QueueFilter>
            label="Filter the approval queue"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: QUEUE_FILTERS.all.label, count: count("all"), icon: <Layers /> },
              { value: "pending", label: QUEUE_FILTERS.pending.label, count: count("pending"), tone: "warning", icon: <Hourglass /> },
              { value: "overdue", label: QUEUE_FILTERS.overdue.label, count: count("overdue"), tone: "destructive", icon: <Timer /> },
              { value: "approved", label: QUEUE_FILTERS.approved.label, count: count("approved"), tone: "success", icon: <CheckCircle2 /> },
              { value: "rejected", label: QUEUE_FILTERS.rejected.label, count: count("rejected"), tone: "destructive", icon: <Undo2 /> },
            ]}
          />
        )}
        {env.scopedApprovals.length > 0 && queue.length === 0 ? (
          <NoneInFilter what={`approvals are ${QUEUE_FILTERS[filter].label.toLowerCase()}`} onClear={() => setFilter("all")} />
        ) : (
          <DataList
            id="execution-approvals"
            rows={queue}
            outside={{ total: env.scopedApprovals.length, active: filter !== "all", onClear: () => setFilter("all") }}
            columns={columns}
            text={(a) => `${assetName(a)} ${env.campaignName(a.campaignId)} ${a.comment}`}
            statusOf={stateOf}
            defaultHidden={["task"]}
            empty={
              <EmptyState
                icon={ShieldCheck}
                title="No assets have been submitted"
                hint="Assets submitted from a task land here, routed by risk tier."
                action={{ label: "Open the board", onClick: onOpenBoard }}
              />
            }
          />
        )}
      </Section>
    </div>
  );
}
