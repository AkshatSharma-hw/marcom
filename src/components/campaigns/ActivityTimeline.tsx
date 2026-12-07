/**
 * One campaign's activities on a calendar axis, with a diamond where a
 * communication on the activity is scheduled to send.
 *
 * The axis is the campaign's own window, widened only where an activity or a
 * send falls outside it, so work that starts before the campaign does or runs
 * past its end reads as exactly that. Every row comes from the list the page
 * passes in, and a bar opens the same activity sheet the grid row does.
 */

import { GanttChart, type GanttLegendItem, type GanttRow, type GanttTone } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { Campaign, CampaignActivity } from "@/data/types";

/** A scheduled send on one of the activities. It carries no subject line. */
export interface ActivitySend {
  id: string;
  activityId: string;
  /** ISO date or timestamp. */
  date: string;
  status: string;
}

const TONE_ORDER: readonly GanttTone[] = ["neutral", "info", "warning", "success", "destructive"];

export function ActivityTimeline({
  campaign,
  activities,
  sends,
  channelName,
  ownerName,
  detailOf,
  onSelect,
}: {
  campaign: Pick<Campaign, "name" | "startDate" | "endDate">;
  /** In the order the page lists them. */
  activities: readonly CampaignActivity[];
  sends: readonly ActivitySend[];
  channelName: (channelId: string) => string;
  ownerName: (stakeholderId: string) => string;
  /** The read-out for a bar: the status, and what is holding it up if anything is. */
  detailOf: (activity: CampaignActivity) => string;
  onSelect: (activityId: string) => void;
}) {
  // ISO dates order as plain strings, so the window needs no date parsing.
  const days = [
    campaign.startDate,
    campaign.endDate,
    ...activities.flatMap((a) => [a.startDate, a.endDate]),
    ...sends.map((s) => s.date.slice(0, 10)),
  ].sort();

  const rows: GanttRow[] = activities.map((a) => ({
    id: a.id,
    label: a.name,
    sub: `${channelName(a.channelId)} · ${ownerName(a.ownerStakeholderId)}`,
    bars: [
      {
        id: a.id,
        start: a.startDate,
        end: a.endDate,
        label: a.name,
        tone: ganttTone(a.status, "CampaignActivity"),
        detail: detailOf(a),
        onSelect: () => onSelect(a.id),
      },
    ],
    milestones: sends
      .filter((s) => s.activityId === a.id)
      .map((s) => ({ id: s.id, date: s.date, label: `Send (${s.status})` })),
  }));

  // Only the statuses on screen, grouped by the colour they share.
  const present = [...new Set(activities.map((a) => a.status))];
  const legend: GanttLegendItem[] = TONE_ORDER.flatMap((tone) => {
    const statuses = present.filter((status) => ganttTone(status, "CampaignActivity") === tone);
    return statuses.length > 0 ? [{ label: statuses.join(", "), tone }] : [];
  });

  return (
    <GanttChart
      label={`Activity timeline for ${campaign.name}`}
      rowHeader="Activity"
      start={days[0]}
      end={days[days.length - 1]}
      rows={rows}
      legend={legend}
    />
  );
}
