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

/** The first overdue milestone of a running campaign, as the row's late line, or null. */
export function campaignLateLine(
  campaign: Pick<Campaign, "status">,
  record: Pick<ExecutionRecord, "milestones"> | undefined,
  today: string,
): string | null {
  if (!record || CLOSED.includes(campaign.status)) return null;
  const missed = record.milestones
    .filter((m) => !m.reachedOn && m.dueOn < today)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))[0];
  if (!missed) return null;
  const name = missed.name.charAt(0).toLowerCase() + missed.name.slice(1);
  return `Late: ${name} ${fmtDateShort(missed.dueOn)} missed`;
}
