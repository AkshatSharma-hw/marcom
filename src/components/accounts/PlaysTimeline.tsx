/**
 * The plays on an account against the calendar.
 *
 * A play record holds the day it was assigned and, once removed, the day it
 * was removed; its tasks each hold a due date. So a bar runs from assignment to
 * removal, or to the play's last task due date while it is still active, and
 * each task is a diamond on its due date. Nothing is drawn that the records do
 * not hold.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttRow } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { PlayAssignment, PlayTask } from "@/data/enterprise/accounts";
import { plural } from "@/lib/format";

/* Each word is what StatusBadge resolves to the right tone; "Active" on its own
   is the crisis word in the shared map, so a running play borrows "in progress". */
const ASSIGNMENT_TONE: Record<PlayAssignment["status"], string> = { Active: "in progress", Removed: "withdrawn" };
const TASK_TONE: Record<PlayTask["status"], string> = { Open: "planned", Done: "completed", Cancelled: "withdrawn" };

export function PlaysTimeline({
  assignments,
  tasks,
  playName,
  brandName,
}: {
  assignments: readonly PlayAssignment[];
  tasks: readonly PlayTask[];
  playName: (playId: string) => string;
  brandName: (brandId: string) => string;
}) {
  if (assignments.length === 0) return null;

  const ends: string[] = [];
  const rows: GanttRow[] = assignments.map((assignment) => {
    const own = tasks.filter((t) => t.assignmentId === assignment.id);
    const lastDue = own.map((t) => t.dueDate).sort().pop();
    const end = assignment.removedOn ?? (lastDue && lastDue > assignment.assignedOn ? lastDue : assignment.assignedOn);
    ends.push(end, ...own.map((t) => t.dueDate));
    return {
      id: assignment.id,
      label: playName(assignment.playId),
      sub: `${brandName(assignment.brandId)} · ${plural(own.length, "task")}`,
      bars: [{
        id: assignment.id,
        start: assignment.assignedOn,
        end,
        label: playName(assignment.playId),
        tone: ganttTone(ASSIGNMENT_TONE[assignment.status]),
        detail: assignment.status === "Removed" ? "Removed" : "Running",
      }],
      milestones: own.map((task) => ({
        id: task.id,
        date: task.dueDate,
        label: `Task due: ${task.title} (${task.status})`,
        tone: ganttTone(TASK_TONE[task.status]),
      })),
    };
  });
  const starts = assignments.map((a) => a.assignedOn).sort();
  ends.sort();

  return (
    <ChartCard
      title="Plays timeline"
      basis="Each play from the day it was assigned to the day it was removed, or to its last task due date while it runs. A diamond is a task due date."
      action={<CountChip>{plural(assignments.length, "play")}</CountChip>}
    >
      <GanttChart
        label="Plays on this account"
        rowHeader="Play"
        start={starts[0]}
        end={ends[ends.length - 1]}
        rows={rows}
        legend={[
          { label: "Play running", tone: ganttTone(ASSIGNMENT_TONE.Active) },
          { label: "Task done", tone: ganttTone(TASK_TONE.Done) },
          { label: "Removed play, open or cancelled task", tone: ganttTone(ASSIGNMENT_TONE.Removed) },
        ]}
      />
    </ChartCard>
  );
}
