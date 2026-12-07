/**
 * The campaigns list as a timeline: one bar per campaign from its start date to
 * its end date, banded by brand and coloured by status.
 *
 * It is handed the list the page has already scoped and filtered and looks
 * nothing up for itself, so the agency scope, the top-bar scope and the list's
 * own filters hold here without being restated. It carries no budget figure,
 * so there is nothing here for the budget mask to cover.
 */

import { GanttChart, type GanttGroup, type GanttLegendItem, type GanttTone } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { Campaign, CampaignStatus } from "@/data/types";
import { plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** Legend order: inert first, then in motion, waiting, done and stopped. */
const TONE_ORDER: readonly GanttTone[] = ["neutral", "info", "warning", "success", "destructive"];

export function CampaignTimeline({
  campaigns,
  statusOrder,
  brandName,
  ownerName,
  detailOf,
}: {
  /** Already scoped, filtered and in the order the list shows them. */
  campaigns: readonly Campaign[];
  /** Lifecycle order, so the legend lists statuses the way the filter does. */
  statusOrder: readonly CampaignStatus[];
  brandName: (brandId: string) => string;
  ownerName: (stakeholderId: string) => string;
  /** The read-out for a bar: the status, and what is holding it up if anything is. */
  detailOf: (campaign: Campaign) => string;
}) {
  if (campaigns.length === 0) return null;

  // ISO dates order as plain strings, so the window needs no date parsing.
  const start = campaigns.reduce((min, c) => (c.startDate < min ? c.startDate : min), campaigns[0].startDate);
  const end = campaigns.reduce((max, c) => (c.endDate > max ? c.endDate : max), campaigns[0].endDate);

  const byBrand = new Map<string, Campaign[]>();
  for (const c of campaigns) byBrand.set(c.brandId, [...(byBrand.get(c.brandId) ?? []), c]);

  // The name is resolved before the sort, so the comparison reads two plain values.
  const groups: GanttGroup[] = [...byBrand.entries()]
    .map(([brandId, items]) => ({ brandId, items, name: brandName(brandId) }))
    .sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE))
    .map(({ brandId, items, name }) => ({
      id: brandId,
      label: name,
      summary: plural(items.length, "campaign"),
      rows: items.map((c) => ({
        id: c.id,
        label: c.name,
        // The status word sits beside the bar, so colour is never the only signal.
        sub: `${c.status} · ${ownerName(c.ownerStakeholderId)}`,
        bars: [
          {
            id: c.id,
            start: c.startDate,
            end: c.endDate,
            label: c.name,
            tone: ganttTone(c.status, "Campaign"),
            detail: detailOf(c),
            href: `/campaigns/${c.id}`,
          },
        ],
      })),
    }));

  // Only the statuses on screen, grouped by the colour they share.
  const present = statusOrder.filter((status) => campaigns.some((c) => c.status === status));
  const legend: GanttLegendItem[] = TONE_ORDER.flatMap((tone) => {
    const statuses = present.filter((status) => ganttTone(status, "Campaign") === tone);
    return statuses.length > 0 ? [{ label: statuses.join(", "), tone }] : [];
  });

  return (
    <GanttChart
      label="Campaign timeline"
      rowHeader="Campaign"
      start={start}
      end={end}
      groups={groups}
      legend={legend}
    />
  );
}
