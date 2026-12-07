/** FR-X5.01. An agency's campaign tasks, and the only way a new one reaches an agency. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleDashed, ClipboardList, Filter, Inbox, OctagonAlert } from "lucide-react";
import { toast } from "sonner";

import { TaskStatusBadge } from "@/components/execution/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { assignableCampaigns, assignmentBlock, type AgencyRecord } from "@/data/enterprise/agencies";
import { emptyTaskDraft, type ExecutionTask, type TaskDraft } from "@/data/enterprise/execution";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { Campaign } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { TaskTimeline } from "./TaskTimeline";
import type { AgenciesEnv } from "./useAgenciesEnv";

/** The cards above the list: every task, or the ones in one position on the board. */
type TaskFilter = "all" | "open" | "blocked" | "done";

const TASK_FILTERS: Record<Exclude<TaskFilter, "all">, readonly ExecutionTask["status"][]> = {
  open: ["To do", "In progress", "In approval"],
  blocked: ["Blocked"],
  done: ["Done"],
};

const FILTER_EMPTY: Record<Exclude<TaskFilter, "all">, string> = {
  open: "No task is open",
  blocked: "No task is blocked",
  done: "No task is done yet",
};

type TaskView = "list" | "timeline";

const TASK_VIEWS: readonly { value: TaskView; label: string }[] = [
  { value: "list", label: "List" },
  { value: "timeline", label: "Timeline" },
];

function AssignTaskDialog(props: { env: AgenciesEnv; record: AgencyRecord; campaigns: Campaign[]; onClose: () => void }) {
  const { env, record, campaigns, onClose } = props;
  const [campaign, setCampaign] = useState(campaigns[0]);
  const [draft, setDraft] = useState<TaskDraft>(() => ({ ...emptyTaskDraft(campaigns[0]), ownerStakeholderId: record.ownerStakeholderId }));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<TaskDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const staff = env.db.stakeholders.filter((s) => !s.agencyId);

  const pickCampaign = (id: string) => {
    const next = campaigns.find((c) => c.id === id) ?? campaigns[0];
    setCampaign(next);
    change({ startDate: next.startDate, dueDate: next.endDate });
  };

  const save = () => {
    const result = env.assignTask(record, campaign, draft);
    if (result.ok === false) {
      setErrors(result.reason ? { ...result.errors, form: result.reason } : result.errors);
      return;
    }
    toast.success(`Task assigned to ${record.name}.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign a campaign task</DialogTitle>
          <DialogDescription>{record.name}. The task joins the campaign's board.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <PickList
              id="assign-campaign" label="Campaign" value={campaign.id}
              options={campaigns.map((c) => ({ value: c.id, label: c.name }))} onChange={pickCampaign}
            />
          </div>
          <div className="sm:col-span-2">
            <Field id="assign-title" label="Task" error={errors.title}>
              <Input id="assign-title" value={draft.title} onChange={(e) => change({ title: e.target.value })} />
            </Field>
          </div>
          <PickList
            id="assign-owner" label="Internal owner" value={draft.ownerStakeholderId} error={errors.ownerStakeholderId}
            options={staff.map((s) => ({ value: s.id, label: s.name }))} onChange={(ownerStakeholderId) => change({ ownerStakeholderId })}
          />
          <span />
          <Field id="assign-start" label="Start" error={errors.startDate}>
            <Input id="assign-start" type="date" value={draft.startDate} onChange={(e) => change({ startDate: e.target.value })} />
          </Field>
          <Field id="assign-due" label="Due" error={errors.dueDate}>
            <Input id="assign-due" type="date" value={draft.dueDate} onChange={(e) => change({ dueDate: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Assign task</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CampaignTasksTab({ env, record }: { env: AgenciesEnv; record: AgencyRecord }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [view, setView] = useState<TaskView>("list");
  const assigned = env.campaignsOf(record.id);
  const openCampaigns = assignableCampaigns(record, assigned);
  const block = assignmentBlock(record, assigned);
  const rows = env.campaignTasks.records.filter((t) => t.agencyId === record.id);
  const campaignName = (id: string) => env.db.campaigns.find((c) => c.id === id)?.name ?? id;
  const inFilter = (key: Exclude<TaskFilter, "all">) => rows.filter((t) => TASK_FILTERS[key].includes(t.status));
  const shown = filter === "all" ? rows : inFilter(filter);

  const columns: Column<ExecutionTask>[] = [
    {
      key: "title", label: "Task", sort: (t) => t.title, csv: (t) => t.title,
      cell: (t) => (
        <span className="font-medium">
          {t.title}
          <span className="block font-mono text-xs font-normal text-muted-foreground">{t.id}</span>
        </span>
      ),
    },
    {
      key: "campaign", label: "Campaign", sort: (t) => campaignName(t.campaignId), csv: (t) => campaignName(t.campaignId),
      cell: (t) => <Link to={`/execution?tab=board&campaign=${t.campaignId}`} className="text-info underline-offset-2 hover:underline">{campaignName(t.campaignId)}</Link>,
    },
    {
      key: "owner", label: "Internal owner", sort: (t) => env.personName(t.ownerStakeholderId),
      csv: (t) => env.personName(t.ownerStakeholderId), cell: (t) => env.personName(t.ownerStakeholderId),
    },
    { key: "start", label: "Start", sort: (t) => t.startDate, csv: (t) => t.startDate, cell: (t) => <span className="whitespace-nowrap tabular-nums">{fmtDate(t.startDate)}</span> },
    { key: "due", label: "Due", sort: (t) => t.dueDate, csv: (t) => t.dueDate, cell: (t) => <span className="whitespace-nowrap tabular-nums">{fmtDate(t.dueDate)}</span> },
    { key: "status", label: "Status", sort: (t) => t.status, csv: (t) => t.status, cell: (t) => <TaskStatusBadge status={t.status} /> },
  ];

  const editable = env.canEdit(record);
  const action = editable
    ? <Button size="sm" disabled={block !== null} onClick={() => setOpen(true)}>Assign a task</Button>
    : undefined;

  return (
    <div className="space-y-2">
      {block && editable && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
          {block} Tasks it already holds carry on.
        </p>
      )}
      {rows.length > 0 && (
        <>
          <StatusFilterCards
            label="Filter campaign tasks by board position"
            value={filter}
            onChange={(next) => setFilter(next)}
            options={[
              { value: "all", label: "All tasks", count: rows.length, icon: <Inbox /> },
              { value: "open", label: "Open", count: inFilter("open").length, icon: <CircleDashed /> },
              { value: "blocked", label: "Blocked", count: inFilter("blocked").length, tone: "destructive", icon: <OctagonAlert /> },
              { value: "done", label: "Done", count: inFilter("done").length, tone: "success", icon: <CheckCircle2 /> },
            ]}
          />
          <div className="flex justify-end">
            <SegmentedToggle label="Campaign tasks view" options={TASK_VIEWS} value={view} onChange={(next) => setView(next)} />
          </div>
        </>
      )}
      {rows.length > 0 && shown.length === 0 && filter !== "all" ? (
        <EmptyState
          icon={Filter}
          title={FILTER_EMPTY[filter]}
          hint={`${record.name} holds ${rows.length} campaign ${rows.length === 1 ? "task" : "tasks"}, and none is in this position.`}
          action={{ label: "Show all tasks", onClick: () => setFilter("all") }}
          actionSlot={action}
        />
      ) : rows.length > 0 && view === "timeline" ? (
        <div className="space-y-2">
          {action && <div className="flex justify-end">{action}</div>}
          <TaskTimeline
            label={`Campaign task timeline for ${record.name}`}
            tasks={shown}
            campaignName={campaignName}
            ownerName={env.personName}
          />
        </div>
      ) : (
        <DataList
          id="agency-tasks"
          rows={shown}
          outside={{ total: rows.length, active: filter !== "all", onClear: () => setFilter("all") }}
          columns={columns}
          text={(t) => `${t.title} ${campaignName(t.campaignId)}`}
          statusOf={(t) => t.status}
          actions={action}
          empty={
            <EmptyState
              icon={ClipboardList}
              title="No campaign tasks"
              hint="This list holds the tasks on campaign boards that this agency carries out."
              actionSlot={action}
            />
          }
        />
      )}
      {open && <AssignTaskDialog env={env} record={record} campaigns={openCampaigns} onClose={() => setOpen(false)} />}
    </div>
  );
}
