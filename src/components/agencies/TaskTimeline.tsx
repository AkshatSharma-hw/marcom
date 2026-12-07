/**
 * An agency's campaign tasks on a calendar axis, each from its start to its due
 * date and coloured by its status, grouped by campaign.
 *
 * It draws the tasks it is handed, so it shows exactly what the caller has
 * scoped: one agency's tasks on its record, or the signed-in agency's own.
 */

import { monthWindow } from "@/components/communications/window";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { ExecutionTask, TaskStatus } from "@/data/enterprise/execution";
import { plural } from "@/lib/format";

/* The task board's words, in the shared status vocabulary the pills use. */
const TASK_TONE: Record<TaskStatus, string> = {
  "To do": "Planned",
  "In progress": "In progress",
  "In approval": "In approval",
  Blocked: "Blocked",
  Done: "Completed",
};

export function TaskTimeline({
  tasks,
  campaignName,
  ownerName,
  label,
}: {
  tasks: readonly ExecutionTask[];
  campaignName: (id: string) => string;
  /** The grey line under a task: its internal owner, where the viewer may see one. */
  ownerName?: (id: string) => string;
  label: string;
}) {
  const span = monthWindow(tasks.flatMap((t) => [t.startDate, t.dueDate]));
  if (!span) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
        No task carries dates, so there is nothing to place on the timeline.
      </p>
    );
  }

  const groups: GanttGroup[] = [...new Set(tasks.map((t) => t.campaignId))].map((campaignId) => {
    const own = tasks.filter((t) => t.campaignId === campaignId);
    return {
      id: campaignId,
      label: campaignName(campaignId),
      summary: plural(own.length, "task"),
      rows: own.map((t) => ({
        id: t.id,
        label: t.title,
        sub: ownerName ? ownerName(t.ownerStakeholderId) : t.id,
        bars: [
          {
            id: t.id,
            start: t.startDate,
            // A due date before the start would draw nothing, so the bar keeps at least its start day.
            end: t.dueDate < t.startDate ? t.startDate : t.dueDate,
            label: t.title,
            tone: ganttTone(TASK_TONE[t.status]),
            detail: t.status,
          },
        ],
      })),
    };
  });

  return (
    <GanttChart
      label={label}
      rowHeader="Task"
      start={span.start}
      end={span.end}
      groups={groups}
      legend={[
        { label: "To do", tone: "neutral" },
        { label: "In progress", tone: "info" },
        { label: "In approval", tone: "warning" },
        { label: "Done", tone: "success" },
        { label: "Blocked", tone: "destructive" },
      ]}
    />
  );
}
