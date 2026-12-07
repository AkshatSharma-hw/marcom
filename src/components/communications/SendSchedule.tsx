/**
 * Scheduled sends on one calendar axis, grouped by the channel they go out on
 * or by the audience they reach.
 *
 * It draws only what the page hands it. The list is the one the page has
 * already scoped, and every label is built from `subjectFor`, the page's own
 * restricted-subject mask, so a bar's tooltip or read-out can never carry a
 * subject the table beside it hides.
 */

import { useState } from "react";
import { Link } from "react-router-dom";

import { CountChip } from "@/components/platform/CountChip";
import {
  GanttChart, type GanttGroup, type GanttLegendItem, type GanttRow, type GanttTone,
} from "@/components/platform/GanttChart";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { ganttTone } from "@/components/platform/tones";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { ChannelExecution, Communication } from "@/data/types";
import { plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { monthWindow } from "./window";

type GroupBy = "channel" | "audience";

const GROUP_OPTIONS: readonly { value: GroupBy; label: string }[] = [
  { value: "channel", label: "By channel" },
  { value: "audience", label: "By audience" },
];

/* The same five meanings the status pills carry, named once for the legend. */
const TONE_LABELS: Record<GanttTone, string> = {
  neutral: "Not started or closed",
  info: "Scheduled or in motion",
  warning: "Waiting on a person",
  success: "Live, approved or sent",
  destructive: "Blocked, failed or killed",
};
const TONE_ORDER: readonly GanttTone[] = ["neutral", "info", "warning", "success", "destructive"];

const NO_CHANNEL = "none";

export function SendSchedule({
  communications,
  executions,
  subjectFor,
  audienceName,
  channelName,
  title = "Send schedule",
}: {
  /** Already scoped and filtered by the page. */
  communications: readonly Communication[];
  executions: readonly ChannelExecution[];
  /** The page's mask: the subject this role may read. */
  subjectFor: (communication: Communication) => string;
  audienceName: (id: string) => string;
  channelName: (id: string) => string;
  title?: string;
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>("channel");

  const shownIds = new Set(communications.map((c) => c.id));
  const sends = executions.filter((x) => shownIds.has(x.communicationId) && x.scheduledAt);
  const scheduled = communications.filter(
    (c) => c.scheduledAt || sends.some((x) => x.communicationId === c.id),
  );
  const unscheduled = communications.length - scheduled.length;

  const span = monthWindow([...scheduled.map((c) => c.scheduledAt), ...sends.map((x) => x.scheduledAt)]);

  const tones = new Set<GanttTone>();
  const toneOf = (status: string, entity?: string): GanttTone => {
    const tone = ganttTone(status, entity);
    tones.add(tone);
    return tone;
  };

  const rowLabel = (c: Communication) => (
    <Link
      to={`/communications/${c.id}`}
      className="text-info hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {subjectFor(c)}
    </Link>
  );

  const byName = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, DEFAULT_LOCALE);

  const channelGroups = (): GanttGroup[] => {
    const buckets = new Map<string, GanttRow[]>();
    const push = (key: string, row: GanttRow) => buckets.set(key, [...(buckets.get(key) ?? []), row]);
    for (const c of scheduled) {
      const own = sends.filter((x) => x.communicationId === c.id);
      if (own.length === 0) {
        // Scheduled on the communication, with no channel execution planned yet.
        push(NO_CHANNEL, {
          id: `${c.id}-unplanned`,
          label: rowLabel(c),
          sub: `To ${audienceName(c.audienceId)}`,
          bars: [],
          milestones: [{
            id: c.id,
            date: c.scheduledAt as string,
            label: `${subjectFor(c)} · ${c.status}`,
            tone: toneOf(c.status, "Communication"),
          }],
        });
        continue;
      }
      for (const x of own) {
        push(x.channelId, {
          id: x.id,
          label: rowLabel(c),
          sub: `To ${audienceName(c.audienceId)}`,
          bars: [],
          milestones: [{
            id: x.id,
            date: x.scheduledAt as string,
            label: `${subjectFor(c)} on ${channelName(x.channelId)} · ${x.status}`,
            tone: toneOf(x.status),
          }],
        });
      }
    }
    return [...buckets.entries()]
      .map(([key, rows]) => ({
        id: key,
        label: key === NO_CHANNEL ? "No channel planned" : channelName(key),
        summary: plural(rows.length, "send"),
        rows,
      }))
      .sort((a, b) => (a.id === NO_CHANNEL ? 1 : b.id === NO_CHANNEL ? -1 : byName(a, b)));
  };

  const audienceGroups = (): GanttGroup[] => {
    const buckets = new Map<string, GanttRow[]>();
    for (const c of scheduled) {
      const own = sends.filter((x) => x.communicationId === c.id);
      const row: GanttRow = {
        id: c.id,
        label: rowLabel(c),
        sub: own.length > 0 ? own.map((x) => channelName(x.channelId)).join(", ") : "No channel planned",
        bars: [],
        milestones:
          own.length > 0
            ? own.map((x) => ({
                id: x.id,
                date: x.scheduledAt as string,
                label: `${subjectFor(c)} on ${channelName(x.channelId)} · ${x.status}`,
                tone: toneOf(x.status),
              }))
            : [{
                id: c.id,
                date: c.scheduledAt as string,
                label: `${subjectFor(c)} · ${c.status}`,
                tone: toneOf(c.status, "Communication"),
              }],
      };
      buckets.set(c.audienceId, [...(buckets.get(c.audienceId) ?? []), row]);
    }
    return [...buckets.entries()]
      .map(([audienceId, rows]) => ({
        id: audienceId,
        label: audienceName(audienceId),
        summary: plural(rows.length, "communication"),
        rows,
      }))
      .sort(byName);
  };

  const groups = groupBy === "channel" ? channelGroups() : audienceGroups();
  const legend: GanttLegendItem[] = TONE_ORDER.filter((tone) => tones.has(tone)).map((tone) => ({
    tone,
    label: TONE_LABELS[tone],
  }));

  return (
    <Card data-testid="send-schedule">
      <CardHeading
        title={<>{title}</>}
        description="A diamond marks a scheduled send, coloured by its status. Select a subject to open the record."
        right={
          <>
            <div className="flex flex-wrap items-center gap-2">
              <CountChip>{plural(scheduled.length, "scheduled communication")}</CountChip>
              <SegmentedToggle label="Group the schedule" options={GROUP_OPTIONS} value={groupBy} onChange={(next) => setGroupBy(next)} />
            </div>
          </>
        }
      />
      <CardContent className="space-y-2 pb-4">
        {span === null ? (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
            None of the {plural(communications.length, "communication")} in this view has a send date yet.
          </p>
        ) : (
          <GanttChart
            label={`${title}, grouped by ${groupBy}`}
            rowHeader="Communication"
            start={span.start}
            end={span.end}
            groups={groups}
            legend={legend}
          />
        )}
        {span !== null && unscheduled > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {plural(unscheduled, "communication")} in this view {unscheduled === 1 ? "has" : "have"} no send date and{" "}
            {unscheduled === 1 ? "is" : "are"} not drawn.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
