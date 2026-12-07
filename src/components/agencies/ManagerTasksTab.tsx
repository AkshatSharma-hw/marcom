/** FR-X5.02 and FR-X5.05. The agency manager's task list: reviews and date reminders. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleDashed, Filter, Inbox, ListChecks } from "lucide-react";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { AGENCY_MANAGER_ROLE, type AgencyManagerTask } from "@/data/enterprise/agencies";
import { fmtDate } from "@/lib/format";
import { useScope } from "@/lib/scope";
import type { AgenciesEnv } from "./useAgenciesEnv";

/** The cards above the list: every task, the open ones or the done ones. */
type TaskFilter = "all" | AgencyManagerTask["status"];

export function ManagerTasksTab({ env }: { env: AgenciesEnv }) {
  const { setScope } = useScope();
  const [filter, setFilter] = useState<TaskFilter>("all");
  /* AGY-003. Marking a task done asks what it decided. */
  const [closing, setClosing] = useState<AgencyManagerTask | null>(null);
  const all = env.scopedManagerTasks;
  const openTasks = all.filter((t) => t.status === "Open");
  const shown = filter === "all" ? all : all.filter((t) => t.status === filter);
  const columns: Column<AgencyManagerTask>[] = [
    { key: "title", label: "Task", sort: (t) => t.title, csv: (t) => t.title, cell: (t) => <span className="text-sm">{t.title}</span> },
    { key: "kind", label: "Type", sort: (t) => t.kind, csv: (t) => t.kind, cell: (t) => <span className="whitespace-nowrap text-sm">{t.kind}</span> },
    {
      key: "agency", label: "Agency", sort: (t) => env.agencyName(t.agencyId), csv: (t) => env.agencyName(t.agencyId),
      cell: (t) => <Link to={`/agencies/${t.agencyId}`} className="text-info underline-offset-2 hover:underline">{env.agencyName(t.agencyId)}</Link>,
    },
    {
      key: "assignee", label: "Agency manager", sort: (t) => env.personName(t.assigneeStakeholderId),
      csv: (t) => env.personName(t.assigneeStakeholderId), cell: (t) => env.personName(t.assigneeStakeholderId),
    },
    { key: "due", label: "Due", sort: (t) => t.dueOn, csv: (t) => t.dueOn, cell: (t) => <span className="whitespace-nowrap tabular-nums">{fmtDate(t.dueOn)}</span> },
    {
      key: "status", label: "Status", sort: (t) => t.status, csv: (t) => t.status,
      cell: (t) => (
        <span className="inline-flex flex-col gap-1">
          <StatusBadge status={t.status === "Open" ? "In review" : "Completed"}>{t.status}</StatusBadge>
          {t.outcomeNote && <span className="max-w-56 text-xs text-muted-foreground">{t.outcomeNote}</span>}
        </span>
      ),
    },
    {
      key: "actions", label: "Actions",
      cell: (t) => (t.status === "Open" && env.canCompleteTask(t)
        ? <Button variant="outline" size="sm" aria-label={`Mark done: ${t.title}`} onClick={() => setClosing(t)}>Mark done</Button>
        : null),
    },
  ];

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        The agency manager is the {AGENCY_MANAGER_ROLE} who owns the agency. Each task is raised once and also reaches the notification bell.
      </p>
      {all.length > 0 && (
        <StatusFilterCards
          label="Filter manager tasks by status"
          value={filter}
          onChange={(next) => setFilter(next)}
          options={[
            { value: "all", label: "All tasks", count: all.length, icon: <Inbox /> },
            // An open task waits on the agency manager, which is what amber means.
            { value: "Open", label: "Open", count: openTasks.length, tone: "warning", icon: <CircleDashed /> },
            { value: "Done", label: "Done", count: all.length - openTasks.length, tone: "success", icon: <CheckCircle2 /> },
          ]}
        />
      )}
      {all.length > 0 && shown.length === 0 ? (
        <EmptyState
          icon={Filter}
          title={filter === "Open" ? "No task is open" : "No task is done yet"}
          hint={`${all.length} agency ${all.length === 1 ? "task is" : "tasks are"} in this scope, and none is ${filter === "Open" ? "open" : "marked done"}.`}
          action={{ label: "Show all tasks", onClick: () => setFilter("all") }}
        />
      ) : (
        <DataList
          id="agencies-tasks"
          rows={shown}
          outside={{ total: all.length, active: filter !== "all", onClear: () => setFilter("all") }}
          columns={columns}
          text={(t) => `${t.title} ${t.kind} ${env.agencyName(t.agencyId)}`}
          statusOf={(t) => t.status}
          empty={
            <EmptyState
              icon={ListChecks}
              title="No agency tasks"
              hint="Reviews for low scores and reminders for dates inside 90 days land here."
              action={{ label: "Clear the scope", onClick: () => setScope({ brandId: undefined, businessUnitId: undefined, regionId: undefined }) }}
            />
          }
        />
      )}
      <DecisionConfirm
        open={closing !== null}
        verb="Mark done"
        object={closing?.title ?? ""}
        title={closing?.kind === "Scorecard review" ? "Mark the review done?" : "Mark the reminder done?"}
        consequence={`What did the ${closing?.kind === "Scorecard review" ? "review" : "reminder"} decide? The outcome is kept on the task.`}
        reasonRequired
        reasonLabel="Outcome (required)"
        onCancel={() => setClosing(null)}
        onConfirm={(note) => {
          if (closing) env.completeManagerTask(closing, note);
          setClosing(null);
        }}
      />
    </div>
  );
}
