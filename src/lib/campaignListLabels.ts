/**
 * CAMP-006. What a campaign row says about its window and its lateness.
 *
 * - A window inside the current year reads "Nov 16 – Jan 31"; one that touches another
 *   year names both years ("Nov 16, 2025 – Jan 31, 2026"), so no date is misread by a year.
 * - A campaign whose milestone is overdue reads "Late: peak week Oct 14 missed", the same
 *   milestones the execution health rule and its late alerts read.
 */

import type { Campaign, CampaignStatus } from "@/data/types";
import type { ExecutionRecord } from "@/data/enterprise/execution";
import { fmtDate, fmtDateShort } from "@/lib/format";

const yearOf = (iso: string): string => iso.slice(0, 4);

export function campaignWindowLabel(startDate: string, endDate: string, today: string): string {
  const thisYear = yearOf(today);
  return yearOf(startDate) === thisYear && yearOf(endDate) === thisYear
    ? `${fmtDateShort(startDate)} – ${fmtDateShort(endDate)}`
    : `${fmtDate(startDate)} – ${fmtDate(endDate)}`;
}

const CLOSED: readonly CampaignStatus[] = ["Completed", "Cancelled", "Archived"];

/**
 * Every late line of a running campaign, earliest missed milestone first: "Late: peak week
 * Oct 14 missed", or, with no milestone missed, "Late: still live after its end date of
 * Jan 31" (the execution health rule's two late tests). Empty when it is not late.
 * DASH-002: the at-risk card, the home tile and the Board pack read these same lines.
 */
export function campaignLateLines(
  campaign: Pick<Campaign, "status"> & Partial<Pick<Campaign, "endDate">>,
  record: Pick<ExecutionRecord, "milestones"> | undefined,
  today: string,
): string[] {
  if (CLOSED.includes(campaign.status)) return [];
  const missed = (record?.milestones ?? [])
    .filter((m) => !m.reachedOn && m.dueOn < today)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))
    .map((m) => `Late: ${m.name.charAt(0).toLowerCase()}${m.name.slice(1)} ${fmtDateShort(m.dueOn)} missed`);
  if (missed.length > 0) return missed;
  return campaign.status === "Live" && campaign.endDate !== undefined && campaign.endDate < today
    ? [`Late: still live after its end date of ${fmtDateShort(campaign.endDate)}`]
    : [];
}

/** The first late line of a running campaign, as the row's late flag, or null. */
export function campaignLateLine(
  campaign: Pick<Campaign, "status"> & Partial<Pick<Campaign, "endDate">>,
  record: Pick<ExecutionRecord, "milestones"> | undefined,
  today: string,
): string | null {
  if (!record) return null;
  return campaignLateLines(campaign, record, today)[0] ?? null;
}
