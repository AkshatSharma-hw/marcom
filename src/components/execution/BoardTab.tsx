/**
 * FR-7.1.02. The board by status. A drag and the "Move to" list call the same
 * `env.move`, so the keyboard path is held to the same rules, and a refused move
 * leaves the task where it was and says why.
 */

import { useState, type DragEvent } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  BLOCKED_QUESTION, TASK_STATUSES, canSubmitTask, canUpdateTask, dependencyWarning, incompleteDependencies, isClosedStatus, latestApprovalOf, openApprovalOf, taskOverdueDays,
  type ExecutionTask, type MoveResult, type MoveVia, type SubmitResult, type TaskStatus,
} from "@/data/enterprise/execution";
import { fmtDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ALL_CAMPAIGNS, CampaignPicker, Masked, NoCampaigns, RiskChip } from "./shared";
import type { ExecutionEnv } from "./useExecutionEnv";

interface BoardTabProps {
  env: ExecutionEnv;
  campaignId: string;
  onPickCampaign: (id: string) => void;
  onOpenTask: (task: ExecutionTask) => void;
  onNewTask: (campaignId: string) => void;
}

function TaskCard(props: {
  env: ExecutionEnv;
  task: ExecutionTask;
  showCampaign: boolean;
  onOpen: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: (to: TaskStatus, via: MoveVia) => void;
  onSubmit: () => void;
}) {
  const { env, task } = props;
  const closed = isClosedStatus(env.campaignOf(task.campaignId)?.status ?? "Draft");
  const movable = canUpdateTask(task, env.actor) && !closed;
  const waiting = incompleteDependencies(task, env.tasks.records);
  const approval = latestApprovalOf(task.id, env.approvals.records);
  const brandId = env.campaignOf(task.campaignId)?.brandId ?? "";
  const canSubmit = !closed && canSubmitTask(task, env.actor, brandId) && !!task.assetId && !openApprovalOf(task.id, env.approvals.records) && task.status !== "Done" && approval?.status !== "Approved";

  const start = (event: DragEvent) => {
    event.dataTransfer?.setData("text/plain", task.id);
    props.onDragStart();
  };

  return (
    <article
      draggable={movable}
      onDragStart={start}
      onDragEnd={props.onDragEnd}
      className={cn("space-y-1.5 rounded-md border bg-card p-2 text-xs", movable && "cursor-grab")}
      data-testid="task-card"
      data-task-id={task.id}
    >
      <button type="button" className="rounded text-left text-sm font-medium transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={props.onOpen}>{task.title}</button>
      {props.showCampaign && <p className="text-muted-foreground">{env.campaignName(task.campaignId)}</p>}
      <p className="text-muted-foreground">{env.personName(task.ownerStakeholderId)}, due {fmtDateShort(task.dueDate)}</p>
      {task.personaId && <p className="text-muted-foreground">For {env.personaName(task.personaId)}</p>}
      {taskOverdueDays(task) > 0 && <p className="font-medium text-destructive" data-testid="task-overdue">Overdue {taskOverdueDays(task)} days</p>}
      {task.status !== "Done" && waiting.length > 0 && (
        <p className="text-warning">Waiting on {waiting.map((t) => t.title).join(", ")}</p>
      )}
      {task.returned && (
        <p className="rounded border border-destructive/30 bg-destructive/5 p-1.5 text-destructive" data-testid="returned-note">
          Returned to {env.personName(task.ownerStakeholderId)} by {env.personName(task.returned.byStakeholderId)}: {task.returned.comment}
        </p>
      )}
      {task.assetId && (
        <div className="flex flex-wrap items-center gap-1">
          {env.canSeeAsset(task.assetId) ? <span className="truncate">{env.assetOf(task.assetId)?.filename}</span> : <Masked />}
          {approval && <RiskChip tier={approval.tier} />}
        </div>
      )}
      {canSubmit && (
        <Button size="sm" variant="outline" className="h-7 w-full" onClick={props.onSubmit}>
          {task.returned ? "Resubmit for approval" : "Submit for approval"}
        </Button>
      )}
      {movable && (
        <Select value={task.status} onValueChange={(to) => props.onMove(to as TaskStatus, "Keyboard")}>
          <SelectTrigger className="h-7 text-xs" aria-label={`Move ${task.title} to`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {TASK_STATUSES.map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </article>
  );
}

export function BoardTab({ env, campaignId, onPickCampaign, onOpenTask, onNewTask }: BoardTabProps) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<TaskStatus | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  const all = campaignId === ALL_CAMPAIGNS;
  const tasks = all ? env.scopedTasks : env.scopedTasks.filter((t) => t.campaignId === campaignId);

  const report = (result: MoveResult | SubmitResult) => {
    const reason = result.ok === false ? result.reason : null;
    setRefused(reason);
    if (reason) env.notifyBlocked(reason);
  };

  /* EXEC-012: Blocked asks what is blocking it first. */
  const [blocking, setBlocking] = useState<{ task: ExecutionTask; via: MoveVia } | null>(null);
  /* EXEC-012: starting or finishing a task whose dependencies are open asks first. */
  const [starting, setStarting] = useState<{ task: ExecutionTask; via: MoveVia; to: TaskStatus; warning: string } | null>(null);
  const finish = (task: ExecutionTask, to: TaskStatus, via: MoveVia, note = "") => {
    const result = env.move(task, to, via, note);
    report(result);
    if (result.ok) toast.success(`${task.title} moved to ${to}`);
  };
  const move = (task: ExecutionTask, to: TaskStatus, via: MoveVia) => {
    if (task.status === to) return;
    if (to === "Blocked") {
      const refusal = env.moveRefusal(task, to);
      if (refusal) return void report({ ok: false, reason: refusal });
      return void setBlocking({ task, via });
    }
    const warning = dependencyWarning(task, to, env.tasks.records);
    if (warning && !env.moveRefusal(task, to)) return void setStarting({ task, via, to, warning });
    finish(task, to, via);
  };

  const drop = (to: TaskStatus) => {
    const task = tasks.find((t) => t.id === dragged);
    setDragged(null);
    setOverColumn(null);
    if (task) move(task, to, "Drag");
  };

  if (env.rows.length === 0) {
    return <NoCampaigns env={env} hint="The board shows the tasks of the campaigns in view. Widen the scope to see them." />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CampaignPicker env={env} value={campaignId} onChange={onPickCampaign} allowAll />
        <p className="text-xs text-muted-foreground">Drag a card across columns, or use its "Move to" list with the keyboard.</p>
        {env.canEdit && !all && (
          <Button size="sm" className="ml-auto" onClick={() => onNewTask(campaignId)}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New task
          </Button>
        )}
      </div>

      <DecisionConfirm
        open={blocking !== null}
        verb="Mark blocked"
        object={blocking?.task.title ?? ""}
        title={`Move ${blocking?.task.title ?? "this task"} to Blocked?`}
        consequence={`${BLOCKED_QUESTION} The campaign owner is told, with your reason.`}
        reasonRequired
        reasonLabel={BLOCKED_QUESTION}
        onConfirm={(reason) => {
          const was = blocking;
          setBlocking(null);
          if (was) finish(was.task, "Blocked", was.via, reason);
        }}
        onCancel={() => setBlocking(null)}
      />

      <DecisionConfirm
        open={starting !== null}
        verb={starting?.to === "Done" ? "Mark done anyway" : "Start anyway"}
        object={starting?.task.title ?? ""}
        title={`Move ${starting?.task.title ?? "this task"} to ${starting?.to ?? "In progress"}?`}
        consequence={starting?.warning ?? ""}
        reasonRequired={false}
        onConfirm={() => {
          const was = starting;
          setStarting(null);
          if (was) finish(was.task, was.to, was.via);
        }}
        onCancel={() => setStarting(null)}
      />

      {refused && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive" data-testid="board-refused">{refused}</p>
      )}

      <div className="flex gap-3 overflow-x-auto pb-2">
        {TASK_STATUSES.map((status) => {
          const cards = tasks.filter((t) => t.status === status);
          return (
            <section
              key={status}
              aria-label={`${status}, ${cards.length} tasks`}
              data-testid={`board-column-${status}`}
              onDragOver={(e) => { e.preventDefault(); setOverColumn(status); }}
              onDragLeave={() => setOverColumn(null)}
              onDrop={(e) => { e.preventDefault(); drop(status); }}
              className={cn("min-h-40 min-w-52 flex-1 basis-0 space-y-2 rounded-lg border bg-muted/40 p-2 transition-colors", overColumn === status && "border-primary")}
            >
              <h3 className="flex items-center justify-between text-xs font-medium">
                {status}
                <span className="text-muted-foreground">{cards.length}</span>
              </h3>
              {cards.map((task) => (
                <TaskCard
                  key={task.id}
                  env={env}
                  task={task}
                  showCampaign={all}
                  onOpen={() => onOpenTask(task)}
                  onDragStart={() => setDragged(task.id)}
                  onDragEnd={() => { setDragged(null); setOverColumn(null); }}
                  onMove={(to, via) => move(task, to, via)}
                  onSubmit={() => report(env.submit(task))}
                />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
