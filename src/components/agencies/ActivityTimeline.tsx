/**
 * Campaign activities on a calendar axis: one bar from each activity's start to
 * its end, coloured by its status.
 *
 * It draws the activities it is handed and reads nothing else, so it shows
 * exactly the work the caller has already scoped (an agency user's own
 * agency, a manager's scoped roster). Spend is not drawn here at all.
 */

import type { ReactNode } from "react";

import { monthWindow } from "@/components/communications/window";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { CampaignActivity } from "@/data/types";

export interface ActivityBand {
  id: string;
  label: ReactNode;
  summary?: ReactNode;
  activities: readonly CampaignActivity[];
}

export function ActivityTimeline({
  bands,
  label,
  subOf,
  hrefOf,
}: {
  bands: readonly ActivityBand[];
  /** Names the chart for assistive tech. */
  label: string;
  /** The grey line under an activity's name, such as its campaign or channel. */
  subOf: (activity: CampaignActivity) => string;
  /** Where a bar leads, when the viewer can open it. */
  hrefOf?: (activity: CampaignActivity) => string | undefined;
}) {
  const filled = bands.filter((band) => band.activities.length > 0);
  const span = monthWindow(filled.flatMap((band) => band.activities.flatMap((a) => [a.startDate, a.endDate])));
  if (!span) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
        No activity is assigned, so there is nothing to place on the timeline.
      </p>
    );
  }

  const groups: GanttGroup[] = filled.map((band) => ({
    id: band.id,
    label: band.label,
    summary: band.summary,
    rows: band.activities.map((a) => ({
      id: `${band.id}-${a.id}`,
      label: a.name,
      sub: subOf(a),
      bars: [
        {
          id: `${band.id}-${a.id}`,
          start: a.startDate,
          end: a.endDate,
          label: a.name,
          tone: ganttTone(a.status, "CampaignActivity"),
          detail: a.status,
          href: hrefOf?.(a),
        },
      ],
    })),
  }));

  return (
    <GanttChart
      label={label}
      rowHeader="Activity"
      start={span.start}
      end={span.end}
      groups={groups}
      legend={[
        { label: "Planned", tone: "neutral" },
        { label: "In progress", tone: "info" },
        { label: "Completed", tone: "success" },
        { label: "Blocked", tone: "destructive" },
      ]}
    />
  );
}
