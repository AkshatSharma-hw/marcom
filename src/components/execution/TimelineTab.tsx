/** FR-7.1.02. One campaign's tasks on a date axis, with a line for each dependency. */

import { ListChecks } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { DataList, type Column } from "@/components/programs/DataList";
import { Button } from "@/components/ui/button";
import { TASK_STATUSES, incompleteDependencies, timelineOf, type ExecutionTask, type TaskStatus, type TimelineLink } from "@/data/enterprise/execution";
import { fmtDateShort, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CampaignPicker, NoCampaigns, Section, TaskStatusBadge } from "./shared";
import type { ExecutionEnv } from "./useExecutionEnv";

const ROW = 36;
const BAR_TONE: Record<TaskStatus, string> = {
  "To do": "border-border bg-muted",
  "In progress": "border-info/30 bg-info/10",
  "In approval": "border-warning/40 bg-warning/10",
  Blocked: "border-destructive/40 bg-destructive/10",
  Done: "border-success/40 bg-success/10",
};

const ELBOW_PCT = 0.8;

/* When the two tasks overlap, the line runs back along the gap between rows, so it
   never draws across a bar. */
function linkPath(link: TimelineLink): string {
  const [y1, y2] = [link.fromRow * ROW + ROW / 2, link.toRow * ROW + ROW / 2];
  const out = Math.min(99.8, link.fromPct + ELBOW_PCT);
  if (link.toPct >= out + ELBOW_PCT) return `M ${link.fromPct} ${y1} H ${out} V ${y2} H ${link.toPct}`;
  const gap = y2 + (link.toRow > link.fromRow ? -ROW / 2 : ROW / 2);
  const back = Math.max(0.2, link.toPct - ELBOW_PCT);
  return `M ${link.fromPct} ${y1} H ${out} V ${gap} H ${back} V ${y2} H ${link.toPct}`;
}

interface TimelineTabProps {
  env: ExecutionEnv;
  campaignId: string;
  onPickCampaign: (id: string) => void;
  onOpenTask: (task: ExecutionTask) => void;
  onOpenBoard: () => void;
}

export function TimelineTab({ env, campaignId, onPickCampaign, onOpenTask, onOpenBoard }: TimelineTabProps) {
  const row = env.rows.find((r) => r.id === campaignId);
  if (!row) {
    return <NoCampaigns env={env} hint="The timeline draws one campaign's tasks. Widen the scope to pick one." />;
  }

  const tasks = env.scopedTasks.filter((t) => t.campaignId === row.id);
  const view = timelineOf(tasks, row.record.milestones, row.campaign);
  const height = Math.max(1, view.bars.length) * ROW;
  const title = (id: string) => env.taskTitle(id);

  const columns: Column<ExecutionTask>[] = [
    {
      key: "title", label: "Task", sort: (t) => t.title, csv: (t) => t.title,
      cell: (t) => <button type="button" className="rounded text-left font-medium transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpenTask(t)}>{t.title}</button>,
    },
    { key: "owner", label: "Owner", sort: (t) => env.personName(t.ownerStakeholderId), csv: (t) => env.personName(t.ownerStakeholderId), cell: (t) => env.personName(t.ownerStakeholderId) },
    { key: "persona", label: "Persona", csv: (t) => (t.personaId ? env.personaName(t.personaId) : ""), cell: (t) => (t.personaId ? env.personaName(t.personaId) : "") },
    { key: "status", label: "Status", sort: (t) => t.status, csv: (t) => t.status, cell: (t) => <TaskStatusBadge status={t.status} /> },
    { key: "start", label: "Start", sort: (t) => t.startDate, csv: (t) => t.startDate, cell: (t) => fmtDateShort(t.startDate) },
    { key: "due", label: "Due", sort: (t) => t.dueDate, csv: (t) => t.dueDate, cell: (t) => fmtDateShort(t.dueDate) },
    {
      key: "depends", label: "Depends on",
      csv: (t) => t.dependsOn.map(title).join("; "),
      cell: (t) => <span className="text-xs">{t.dependsOn.map(title).join(", ") || "Nothing"}</span>,
    },
    {
      key: "waiting", label: "Waiting on", sort: (t) => incompleteDependencies(t, env.tasks.records).length,
      csv: (t) => incompleteDependencies(t, env.tasks.records).map((d) => d.title).join("; "),
      cell: (t) => <span className="text-xs text-warning">{incompleteDependencies(t, env.tasks.records).map((d) => d.title).join(", ")}</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <CampaignPicker env={env} value={row.id} onChange={onPickCampaign} />
        <p className="text-xs text-muted-foreground">Dashed lines mark a dependency that is still open.</p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {tasks.length > 0 && (
            <CountChip>{plural(tasks.length, "task")} · {fmtDateShort(view.start)} to {fmtDateShort(view.end)}</CountChip>
          )}
          <Button size="sm" variant="outline" className="h-8" onClick={onOpenBoard}>Open the board</Button>
        </div>
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon={ListChecks} title="No tasks on this campaign" hint="Tasks appear here on a date axis once the campaign has some." action={{ label: "Open the board", onClick: onOpenBoard }} />
      ) : (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-md border" data-testid="timeline">
            <div className="min-w-[44rem]">
              <div className="grid grid-cols-[14rem_1fr] border-b bg-muted/40 text-xs text-muted-foreground">
                <div className="p-2">Task</div>
                <div className="relative h-14 border-l">
                  <span className="absolute left-2 top-1">{fmtDateShort(view.start)}</span>
                  <span className="absolute right-2 top-1">{fmtDateShort(view.end)}</span>
                  {view.marks.map(({ milestone, pct }) => (
                    <span
                      key={milestone.id}
                      className={cn("absolute top-8 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border", milestone.reachedOn ? "border-success bg-success/30" : "border-warning bg-warning/30")}
                      style={{ left: `${pct}%` }}
                      title={`${milestone.name}, ${fmtDateShort(milestone.dueOn)}`}
                      data-testid="timeline-milestone"
                    />
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-[14rem_1fr]">
                <div>
                  {view.bars.map(({ task }) => (
                    <div key={task.id} className="flex items-center border-b px-2" style={{ height: ROW }}>
                      <button type="button" className="truncate rounded text-left text-xs transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onOpenTask(task)}>{task.title}</button>
                    </div>
                  ))}
                </div>
                <div className="relative border-l" style={{ height }}>
                  {view.bars.map(({ task, row: index, leftPct, widthPct }) => (
                    /* The task name beside the bar is the keyboard's way in; the
                       bar itself opens the same task for the pointer. */
                    <div
                      key={task.id}
                      className={cn("absolute h-5 cursor-pointer rounded-sm border transition-shadow hover:shadow-sm", BAR_TONE[task.status])}
                      style={{ top: index * ROW + 8, left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`${task.title}, ${task.status}`}
                      onClick={() => onOpenTask(task)}
                      data-testid="timeline-bar"
                      data-task-id={task.id}
                    />
                  ))}
                  {view.todayPct !== null && (
                    <div className="absolute inset-y-0 w-px bg-primary/50" style={{ left: `${view.todayPct}%` }} aria-hidden="true" />
                  )}
                  <svg className="pointer-events-none absolute inset-0 h-full w-full fill-none" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
                    {view.links.map((link) => (
                      <path
                        key={`${link.fromId}-${link.toId}`}
                        d={linkPath(link)}
                        vectorEffect="non-scaling-stroke"
                        strokeWidth={1}
                        strokeDasharray={link.open ? "4 3" : undefined}
                        className={link.open ? "stroke-warning" : "stroke-muted-foreground"}
                        data-testid="timeline-link"
                      />
                    ))}
                  </svg>
                </div>
              </div>
            </div>
          </div>
          {/* Only the statuses on the chart, so the legend never names a colour that is not there. */}
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="Timeline legend">
            {TASK_STATUSES.filter((status) => tasks.some((t) => t.status === status)).map((status) => (
              <li key={status} className="flex items-center gap-1.5">
                <span className={cn("h-2.5 w-4 rounded-sm border", BAR_TONE[status])} aria-hidden="true" />
                {status}
              </li>
            ))}
            {view.marks.length > 0 && (
              <>
                <li className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rotate-45 border border-success bg-success/30" aria-hidden="true" />
                  Milestone reached
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rotate-45 border border-warning bg-warning/30" aria-hidden="true" />
                  Milestone open
                </li>
              </>
            )}
            {view.todayPct !== null && (
              <li className="flex items-center gap-1.5">
                <span className="h-3 w-px bg-primary/50" aria-hidden="true" />
                Today
              </li>
            )}
          </ul>
        </div>
      )}

      <Section title="Task list" hint="The same tasks as a list, with every dependency spelled out.">
        <DataList
          id="execution-tasks"
          rows={tasks}
          columns={columns}
          text={(t) => `${t.title} ${env.personName(t.ownerStakeholderId)}`}
          statusOf={(t) => t.status}
          defaultHidden={["persona"]}
          empty={<EmptyState icon={ListChecks} title="No tasks yet" hint="This list holds the campaign's tasks and what each waits on." action={{ label: "Open the board", onClick: onOpenBoard }} />}
        />
      </Section>
    </div>
  );
}
