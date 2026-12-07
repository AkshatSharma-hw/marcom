/**
 * Goals against the calendar: each goal across its start and end dates, grouped
 * by the focus area it serves.
 *
 * The goals table says what a goal is and how far along it is. It does not show
 * that three of them end in the same month, or that one started after the
 * quarter it was reviewed in. A bar here is the goal's own window, filled to its
 * attainment against target, and a diamond is a quarterly review decision on
 * the day it was recorded.
 */

import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { FocusArea, Goal, KpiDefinition } from "@/data/enterprise";
import { goalAttainment } from "@/data/enterprise/strategy";
import { plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { GOAL_TONE, formatKpiValue } from "./goalShared";

export function GoalTimeline({
  goals, focusAreas, kpis, ownerName, fiscalYear, onSelect,
}: {
  /** The goals to draw, already filtered by the list above. */
  goals: readonly Goal[];
  focusAreas: readonly FocusArea[];
  kpis: readonly KpiDefinition[];
  ownerName: (stakeholderId: string) => string;
  fiscalYear: number;
  onSelect: (goal: Goal) => void;
}) {
  /* The fiscal year at least, widened to hold any goal that starts before it or runs past it. */
  const start = goals.reduce((min, g) => (g.startDate < min ? g.startDate : min), `${fiscalYear}-01-01`);
  const end = goals.reduce((max, g) => (g.endDate > max ? g.endDate : max), `${fiscalYear}-12-31`);

  const focusName = (id: string): string => focusAreas.find((f) => f.id === id)?.name ?? "No focus area";
  const byFocus = new Map<string, Goal[]>();
  for (const goal of goals) byFocus.set(goal.focusAreaId, [...(byFocus.get(goal.focusAreaId) ?? []), goal]);

  const groups: GanttGroup[] = [...byFocus.entries()]
    .sort(([a], [b]) => {
      // Operands hoisted: the locale-pinning scan reads a bracket in the first
      // argument as the end of the call and reports the locale missing.
      const left = focusName(a);
      const right = focusName(b);
      return left.localeCompare(right, DEFAULT_LOCALE);
    })
    .map(([focusAreaId, items]) => ({
      id: focusAreaId,
      label: focusName(focusAreaId),
      summary: plural(items.length, "goal"),
      rows: [...items]
        .sort((a, b) => a.startDate.localeCompare(b.startDate, DEFAULT_LOCALE))
        .map((goal) => {
          const kpi = kpis.find((k) => k.id === goal.kpiId);
          return {
            id: goal.id,
            label: goal.title,
            sub: [ownerName(goal.ownerStakeholderId), kpi?.name].filter(Boolean).join(" · "),
            bars: [
              {
                id: goal.id,
                start: goal.startDate,
                end: goal.endDate,
                label: goal.title,
                tone: ganttTone(GOAL_TONE[goal.status]),
                progress: Math.min(Math.max(goalAttainment(goal, kpi), 0), 1),
                // The fill is attainment against the goal's target, not elapsed work.
                progressLabel: "of target",
                detail: `${goal.status} · ${formatKpiValue(goal.currentValue, kpi)} of ${formatKpiValue(goal.targetValue, kpi)}`,
                onSelect: () => onSelect(goal),
              },
            ],
            milestones: goal.history
              .filter((entry) => entry.decision !== "Created")
              .map((entry, index) => ({
                id: `${goal.id}-${index}`,
                date: entry.at,
                label: `Review: ${entry.decision.toLowerCase()}`,
                tone: entry.decision === "Retire" ? ("neutral" as const) : ("info" as const),
              })),
          };
        }),
    }));

  return (
    <GanttChart
      label="Goal timeline"
      rowHeader="Goal"
      start={start}
      end={end}
      groups={groups}
      legend={[
        { label: "Active", tone: ganttTone(GOAL_TONE.Active) },
        { label: "Retired", tone: ganttTone(GOAL_TONE.Retired) },
        { label: "Review decision", tone: "info" },
      ]}
      emptyText="No goal matches this filter."
    />
  );
}
