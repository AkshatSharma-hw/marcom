/**
 * FR-7.1.01. The campaign records in view on one calendar axis: each campaign's
 * window, and a diamond at every milestone on its record.
 *
 * It draws `env.rows`, the list the tab already holds, so the agency scope, the
 * brand reach and the scope switcher apply here as they do in the grid. It
 * shows dates, statuses and health only. No budget figure reaches it.
 */

import { GanttChart, type GanttLegendItem, type GanttRow, type GanttTone } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import { byDueDate } from "@/data/enterprise/execution";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import type { ExecutionEnv } from "./useExecutionEnv";

const TONE_ORDER: readonly GanttTone[] = ["neutral", "info", "warning", "success", "destructive"];

export function CampaignWindows({ env, onOpen }: { env: ExecutionEnv; onOpen: (campaignId: string) => void }) {
  const ordered = [...env.rows].sort(
    (a, b) => a.campaign.startDate.localeCompare(b.campaign.startDate, DEFAULT_LOCALE) || a.campaign.name.localeCompare(b.campaign.name, DEFAULT_LOCALE),
  );
  if (ordered.length === 0) return null;

  // ISO dates order as plain strings, so the window needs no date parsing.
  const days = ordered.flatMap((r) => [r.campaign.startDate, r.campaign.endDate, ...r.record.milestones.map((m) => m.dueOn)]).sort();

  const rows: GanttRow[] = ordered.map(({ id, campaign, record, health }) => {
    const reached = record.milestones.filter((m) => m.reachedOn).length;
    return {
      id,
      label: campaign.name,
      // Health in words beside the bar, so the bar's colour can stay the campaign's status.
      sub: `${health.status} · ${reached} of ${record.milestones.length} milestones reached`,
      bars: [
        {
          id,
          start: campaign.startDate,
          end: campaign.endDate,
          label: campaign.name,
          tone: ganttTone(campaign.status, "Campaign"),
          detail: `${campaign.status} · ${health.status}`,
          onSelect: () => onOpen(id),
        },
      ],
      // Green once reached and amber while open, as the task timeline marks them.
      milestones: [...record.milestones].sort(byDueDate).map((m) => ({
        id: m.id,
        date: m.dueOn,
        label: m.reachedOn ? `${m.name}, reached` : `${m.name}, open`,
        tone: m.reachedOn ? ("success" as const) : ("warning" as const),
      })),
    };
  });

  // Only the statuses on screen, grouped by the colour they share.
  const present = [...new Set(ordered.map((r) => r.campaign.status))];
  const legend: GanttLegendItem[] = TONE_ORDER.flatMap((tone) => {
    const statuses = present.filter((status) => ganttTone(status, "Campaign") === tone);
    return statuses.length > 0 ? [{ label: statuses.join(", "), tone }] : [];
  });

  return (
    <GanttChart
      label="Campaign records timeline"
      rowHeader="Campaign"
      start={days[0]}
      end={days[days.length - 1]}
      rows={rows}
      legend={legend}
    />
  );
}
