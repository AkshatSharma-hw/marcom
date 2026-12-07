/**
 * The annual plan drawn against its fiscal year.
 *
 * A plan line holds money, not dates, so every date here comes from the record
 * the line was raised from. A campaign-sourced line runs across its campaign's
 * start and end and takes the campaign's status colour. A request-sourced line
 * has one date, the day the work is required by, drawn as a diamond. Quarter
 * locks sit on a row of their own on the day each was taken.
 *
 * Nothing is estimated. A line whose source record puts nothing inside the
 * year has an empty row, and the grey line under its name still says what the
 * record holds.
 */

import { GanttChart, type GanttGroup, type GanttLegendItem, type GanttRow } from "@/components/platform/GanttChart";
import { ganttTone } from "@/components/platform/tones";
import type { PlanLine, PlanLock, PlanRequest } from "@/data/enterprise/planning";
import type { Campaign, CampaignStatus } from "@/data/types";
import { fmtDate, fmtDateShort, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

/** Legend order: the campaign lifecycle, as the status filter lists it. */
const CAMPAIGN_STATUS_ORDER: readonly CampaignStatus[] = [
  "Draft", "Planned", "In Approval", "Approved", "Live", "Paused", "Completed", "Archived", "Cancelled",
];

export interface PlanTimelineProps {
  /** Plan lines already narrowed to the active scope by the page. */
  lines: readonly PlanLine[];
  campaigns: readonly Campaign[];
  requests: readonly PlanRequest[];
  locks: readonly PlanLock[];
  /** First and last day of the fiscal year. */
  start: string;
  end: string;
  yearLabel: string;
  brandName: (brandId: string) => string;
  /** Formats an amount, or null for a role that may not see amounts. */
  money: ((amount: number) => string) | null;
  /** The quarter a locked line was locked in, or an empty string. */
  lockQuarterOf: (line: PlanLine) => string;
  onSelect: (line: PlanLine) => void;
}

export function PlanTimeline({
  lines, campaigns, requests, locks, start, end, yearLabel, brandName, money, lockQuarterOf, onSelect,
}: PlanTimelineProps) {
  const lockText = (line: PlanLine): string =>
    line.locked ? `Locked ${lockQuarterOf(line)}`.trim() : "Open";

  const rowOf = (line: PlanLine): GanttRow => {
    const campaign = line.campaignId ? campaigns.find((c) => c.id === line.campaignId) : undefined;
    const request = line.requestId ? requests.find((r) => r.id === line.requestId) : undefined;
    const source = line.source === "campaign" ? "Campaign budget" : `Request ${line.requestId}`;
    const dates = campaign
      ? `${fmtDateShort(campaign.startDate)} to ${fmtDateShort(campaign.endDate)}`
      : request?.requiredBy
        ? `required by ${fmtDate(request.requiredBy)}`
        : null;
    return {
      id: line.id,
      label: (
        <button
          type="button"
          className="max-w-full truncate rounded-sm text-left transition-colors hover:text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSelect(line)}
        >
          {line.name}
        </button>
      ),
      sub: [source, dates, lockText(line)].filter(Boolean).join(" · "),
      bars: campaign
        ? [
            {
              id: line.id,
              start: campaign.startDate,
              end: campaign.endDate,
              label: line.name,
              tone: ganttTone(campaign.status, "Campaign"),
              detail: `${campaign.status} · ${lockText(line)}`,
              onSelect: () => onSelect(line),
            },
          ]
        : [],
      milestones: request?.requiredBy
        ? [{ id: `${line.id}-due`, date: request.requiredBy, label: `Required by: ${line.name}`, tone: "info" as const }]
        : [],
    };
  };

  const byBrand = new Map<string, PlanLine[]>();
  for (const line of lines) byBrand.set(line.brandId, [...(byBrand.get(line.brandId) ?? []), line]);

  const groups: GanttGroup[] = [...byBrand.entries()]
    .sort(([a], [b]) => {
      // Operands hoisted: the locale-pinning scan reads a bracket in the first
      // argument as the end of the call and reports the locale missing.
      const left = brandName(a);
      const right = brandName(b);
      return left.localeCompare(right, DEFAULT_LOCALE);
    })
    .map(([brandId, items]) => ({
      id: brandId,
      label: brandName(brandId),
      summary: [
        plural(items.length, "item"),
        ...(money ? [`${money(items.reduce((sum, l) => sum + l.planned, 0))} planned`] : []),
      ].join(" · "),
      rows: items.map(rowOf),
    }));

  /* The lock is taken once for every brand and unit, so it is not a brand's row. */
  if (lines.length > 0 && locks.length > 0) {
    groups.push({
      id: "locks",
      label: "Quarter locks",
      summary: plural(locks.length, "lock"),
      rows: [
        {
          id: "locks",
          label: "Plan lock",
          sub: locks.map((l) => l.quarter).join(", "),
          bars: [],
          milestones: locks.map((l) => ({ id: l.id, date: l.lockedAt, label: `${l.quarter} locked`, tone: "neutral" as const })),
        },
      ],
    });
  }

  /* Only the statuses on screen, so the legend never explains a colour nobody can see. */
  const shownStatuses = new Set(
    lines.flatMap((l) => {
      const campaign = l.campaignId ? campaigns.find((c) => c.id === l.campaignId) : undefined;
      return campaign ? [campaign.status] : [];
    }),
  );
  const legend: GanttLegendItem[] = [
    ...CAMPAIGN_STATUS_ORDER.filter((s) => shownStatuses.has(s)).map((s) => ({ label: s, tone: ganttTone(s, "Campaign") })),
    ...(lines.some((l) => l.source === "request") ? [{ label: "Required-by date", tone: "info" as const }] : []),
  ];

  return (
    <GanttChart
      label={`Annual plan timeline for ${yearLabel}`}
      rowHeader="Plan item"
      start={start}
      end={end}
      groups={groups}
      legend={legend}
      emptyText="No plan items in this scope."
    />
  );
}
