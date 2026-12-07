/**
 * An account plan's dates on one axis: each milestone's due date, the day it
 * was completed where it was, and the monthly review either side of today.
 *
 * The milestone list under it says what each one is; this shows how they fall
 * against today, which is the thing a plan owner checks before a review.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { GanttChart, type GanttRow, type GanttTone } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import { isPlanReviewDue, milestoneState, nextReviewOn, type AccountPlan } from "@/data/enterprise/accounts";
import { plural } from "@/lib/format";

/** The same words the milestone pills resolve through, so a diamond matches its pill. */
const STATE_TONE = { Overdue: "at risk", Done: "completed", Upcoming: "planned" } as const;

export function PlanTimeline({ plan }: { plan: AccountPlan }) {
  const reviewOn = nextReviewOn(plan);
  const reviewTone: GanttTone = isPlanReviewDue(plan) ? ganttTone("at risk") : "info";

  const rows: GanttRow[] = [
    {
      id: "review",
      label: "Monthly review",
      sub: "Last and next",
      bars: [],
      milestones: [
        { id: "reviewed", date: plan.lastReviewedOn, label: "Last reviewed", tone: ganttTone("completed") },
        { id: "next-review", date: reviewOn, label: "Next review", tone: reviewTone },
      ],
    },
    ...[...plan.milestones]
      .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0))
      .map((milestone) => {
        const state = milestoneState(milestone);
        return {
          id: milestone.id,
          label: milestone.title,
          sub: state === "Done" ? "Completed" : state === "Overdue" ? "Past its due date" : "Not yet due",
          bars: [],
          milestones: [
            { id: `${milestone.id}-due`, date: milestone.dueDate, label: `Due: ${milestone.title}`, tone: ganttTone(STATE_TONE[state]) },
            ...(milestone.completedOn && milestone.completedOn !== milestone.dueDate
              ? [{ id: `${milestone.id}-done`, date: milestone.completedOn, label: `Completed: ${milestone.title}`, tone: ganttTone("completed") }]
              : []),
          ],
        };
      }),
  ];

  /* The axis runs over the dates the plan itself holds, nothing wider. */
  const dates = [
    plan.lastReviewedOn,
    reviewOn,
    ...plan.milestones.flatMap((m) => (m.completedOn ? [m.dueDate, m.completedOn] : [m.dueDate])),
  ].sort();

  return (
    <ChartCard
      title="Plan timeline"
      basis="Milestone due dates and the monthly review against today. A diamond is a date on the plan."
      action={<CountChip>{plural(plan.milestones.length, "milestone")}</CountChip>}
    >
      <GanttChart
        label="Account plan timeline"
        rowHeader="Milestone"
        start={dates[0]}
        end={dates[dates.length - 1]}
        rows={rows}
        legend={[
          { label: "Completed or reviewed", tone: ganttTone("completed") },
          { label: "Past due", tone: ganttTone("at risk") },
          { label: "Not yet due", tone: ganttTone("planned") },
          { label: "Next review", tone: "info" },
        ]}
      />
    </ChartCard>
  );
}
