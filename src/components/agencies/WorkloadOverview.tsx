/**
 * The roster's workload at a glance, above the per-agency cards: how each
 * agency's assigned activities split by status, and when they run.
 *
 * Both views count the same `activitiesOf` rows the cards below them list, so
 * a bar here and a table there cannot disagree. No amount is shown.
 */

import { useState } from "react";
import { Link } from "react-router-dom";

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import type { Agency, CampaignActivityStatus, SeedDB } from "@/data/types";
import { activitiesOf } from "@/lib/agencyWorkload";
import { CHART_DESTRUCTIVE, CHART_MUTED, CHART_PRIMARY, CHART_SUCCESS } from "@/lib/chartPalette";
import { plural } from "@/lib/format";
import { ActivityTimeline } from "./ActivityTimeline";

/* A fixed order, so a status keeps its colour in the bars and in the legend.
   The colours are the status tokens, the same ones the status pills use, so a
   blocked segment is red here as it is in the pill beside it. */
const STATUS_COLOURS: readonly { status: CampaignActivityStatus; colour: string }[] = [
  { status: "Planned", colour: CHART_MUTED },
  { status: "In Progress", colour: CHART_PRIMARY },
  { status: "Completed", colour: CHART_SUCCESS },
  { status: "Blocked", colour: CHART_DESTRUCTIVE },
];

type WorkloadView = "status" | "timeline";

const VIEW_OPTIONS: readonly { value: WorkloadView; label: string }[] = [
  { value: "status", label: "Status mix" },
  { value: "timeline", label: "Timeline" },
];

export function WorkloadOverview({ db, agencies }: { db: SeedDB; agencies: readonly Agency[] }) {
  const [view, setView] = useState<WorkloadView>("status");
  /* Ranked, busiest first, which is the order a ranked bar list is read in. */
  const rows = agencies
    .map((agency) => ({ agency, activities: activitiesOf(db, agency.id) }))
    .sort((a, b) => b.activities.length - a.activities.length);
  const total = rows.reduce((sum, row) => sum + row.activities.length, 0);
  const largest = Math.max(1, ...rows.map((row) => row.activities.length));
  const campaignName = (id: string): string => db.campaigns.find((c) => c.id === id)?.name ?? id;

  return (
    <ChartCard
      title="Assigned work across the roster"
      basis={
        view === "status"
          ? "Campaign activities each agency executes, split by status. Every assigned activity counts, whatever its dates."
          : "Each assigned activity from its start to its end, grouped by agency and coloured by status. Select a bar to open its campaign."
      }
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <CountChip>
            {plural(total, "activity", "activities")} · {plural(agencies.length, "agency", "agencies")}
          </CountChip>
          <SegmentedToggle label="Workload view" options={VIEW_OPTIONS} value={view} onChange={(next) => setView(next)} />
        </div>
      }
      legend={
        view === "status"
          ? STATUS_COLOURS.map(({ status, colour }) => ({
              label: status,
              colour,
              value: rows.reduce((sum, row) => sum + row.activities.filter((a) => a.status === status).length, 0),
            }))
          : undefined
      }
    >
      {view === "status" ? (
        <ul className="space-y-2.5" data-testid="workload-status-mix">
          {rows.map(({ agency, activities }, index) => (
            <li key={agency.id} className="grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-3 text-xs">
              {/* The rank rides in the link's own text: the card under this
                  chart is the one place the bare agency name stands alone. */}
              <Link
                to={`/agencies/${agency.id}`}
                className="truncate rounded-sm text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {index + 1}. {agency.name}
              </Link>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                {STATUS_COLOURS.map(({ status, colour }) => {
                  const count = activities.filter((a) => a.status === status).length;
                  return count > 0 ? (
                    <span
                      key={status}
                      title={`${status}: ${count}`}
                      style={{ width: `${(count / largest) * 100}%`, backgroundColor: colour }}
                    />
                  ) : null;
                })}
              </div>
              <span className="tabular-nums text-muted-foreground">
                {activities.length}
                <span className="sr-only">
                  {" "}
                  {activities.length === 1 ? "activity" : "activities"}:{" "}
                  {STATUS_COLOURS.map(
                    ({ status }) => `${activities.filter((a) => a.status === status).length} ${status.toLowerCase()}`,
                  ).join(", ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ActivityTimeline
          label="Assigned work timeline, by agency"
          bands={rows.map(({ agency, activities }) => ({
            id: agency.id,
            label: agency.name,
            summary: plural(activities.length, "activity", "activities"),
            activities,
          }))}
          subOf={(a) => campaignName(a.campaignId)}
          hrefOf={(a) => (db.campaigns.some((c) => c.id === a.campaignId) ? `/campaigns/${a.campaignId}` : undefined)}
        />
      )}
    </ChartCard>
  );
}
