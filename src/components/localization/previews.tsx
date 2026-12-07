/**
 * Pictures of translation work the page already holds: each task's route from
 * request to a live market, the tasks drawn against their due dates, and a market's
 * text set beside its source in the frame it is delivered into.
 *
 * Everything here reads the lists the page has already narrowed for the person
 * looking, so a vendor sees a picture of its own tasks and nothing of anyone else's.
 * The previews print text through the platform mock-up, which sets the reading
 * direction from the text itself. The editor's own panes stay the one place a
 * field's text is rendered as language-tagged copy.
 */

import { useState } from "react";

import { CountChip } from "@/components/platform/CountChip";
import { DesignPreview } from "@/components/platform/DesignPreview";
import type { DesignFormat } from "@/components/platform/designFormats";
import { GanttChart, type GanttGroup } from "@/components/platform/GanttChart";
import { SegmentedToggle } from "@/components/platform/SegmentedToggle";
import { ganttTone } from "@/components/platform/tones";
import { WorkflowPreview, type WorkflowStep, type WorkflowStepState } from "@/components/platform/WorkflowPreview";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import type { ContentEntry } from "@/data/enterprise/channelCreative";
import { REVIEW_CHECKS, isOverdue, type TranslationTask } from "@/data/enterprise/localization";
import { DEMO_TODAY, daysAfter } from "@/lib/demoClock";
import { fmtDateShort, plural } from "@/lib/format";
import { localeName } from "@/lib/i18n";

import { STATUS_TONE } from "./statusTones";
import type { LocalizationActions, LocalizationEnv } from "./useLocalizationEnv";

/**
 * One task's route. "Not started" is a task that has been requested and not yet
 * touched, so it sits on the first step. A task returned from review is back in
 * translation, and the step says so.
 */
export function TaskRoute({ env, task }: { env: LocalizationEnv; task: TranslationTask }) {
  const request = env.visibleRequests.find((r) => r.id === task.requestId);
  const live = env.liveOf(task);
  const order = ["Not started", "In translation", "In review", "Approved"] as const;
  const at = order.indexOf(task.status);
  const waitingOn = [...new Set(REVIEW_CHECKS.filter((c) => !task.signOffs[c.key]).map((c) => env.personName(task[c.lane])))];
  const passed = REVIEW_CHECKS.filter((c) => task.signOffs[c.key]).length;
  const due = `Due ${fmtDateShort(task.dueDate)}${isOverdue(task) ? ", overdue" : ""}`;

  const stateAt = (index: number): WorkflowStepState => (index < at ? "done" : index === at ? "current" : "upcoming");

  const steps: WorkflowStep[] = [
    {
      id: "requested",
      label: "Requested",
      state: stateAt(0),
      /* A vendor is shown its own task, not who inside the company raised it. */
      owner: request && !env.isVendor ? env.personName(request.requestedBy) : undefined,
      meta: request ? fmtDateShort(request.requestedAt) : undefined,
      note: at === 0 ? "Not started" : undefined,
    },
    {
      id: "translation",
      label: "In translation",
      state: stateAt(1),
      owner: at <= 1 ? env.agencyName(task.vendorAgencyId) : undefined,
      meta: at <= 1 ? due : undefined,
      /* The comment itself is in the banner under the route; here it only needs saying that it came back. */
      note: at === 1 && task.returnComment ? `Sent back by local review, round ${task.round}` : undefined,
    },
    {
      id: "review",
      label: "In review",
      state: stateAt(2),
      owner: at === 2 && waitingOn.length > 0 ? `Waiting on ${waitingOn.join(" and ")}` : undefined,
      meta: at === 2 ? `${passed} of ${REVIEW_CHECKS.length} checks passed` : task.round > 1 ? `Round ${task.round}` : undefined,
    },
    {
      id: "approved",
      label: "Approved",
      /* An approved task sits here until its market goes live, which is the step after. */
      state: at === 3 ? (live ? "done" : "current") : "upcoming",
      owner: at === 3 && task.approvedBy ? env.personName(task.approvedBy) : undefined,
      meta: at === 3 && task.approvedAt ? fmtDateShort(task.approvedAt) : undefined,
    },
    {
      id: "published",
      label: "Published",
      state: live ? "done" : "upcoming",
      meta: live ? "Live in this market" : undefined,
      note: live && at < 3 ? "An update is in progress" : undefined,
    },
  ];

  return (
    <div className="rounded-md border p-3" data-testid="loc-task-route">
      <WorkflowPreview steps={steps} label={`Translation route, ${env.marketOf(task.marketId).name}`} />
    </div>
  );
}

/**
 * Every task in view as a bar from the day its request was raised to its due date,
 * grouped by request. The bar takes the task's status colour, and an overdue task
 * says so in its read-out.
 */
export function TaskTimeline({ env, actions }: { env: LocalizationEnv; actions: LocalizationActions }) {
  const groups: GanttGroup[] = env.visibleRequests
    .map((request) => {
      const tasks = env.visibleTasks.filter((t) => t.requestId === request.id);
      return {
        id: request.id,
        label: `${request.id} · ${env.entryTitle(request.entryId)}`,
        summary: `${plural(tasks.length, "market")} · due ${fmtDateShort(request.dueDate)}`,
        rows: tasks.map((task) => ({
          id: task.id,
          label: env.marketOf(task.marketId).name,
          sub: `${localeName(task.locale)} · ${env.agencyName(task.vendorAgencyId)}`,
          bars: [{
            id: task.id,
            start: request.requestedAt,
            end: task.dueDate,
            label: task.status,
            tone: ganttTone(STATUS_TONE[task.status]),
            detail: `${env.marketOf(task.marketId).name} · ${task.status}${isOverdue(task) ? " · overdue" : ""}`,
            onSelect: () => actions.openTask("editor", task.id),
          }],
          milestones: task.approvedAt
            ? [{ id: `${task.id}-approved`, date: task.approvedAt, label: "Approved", tone: ganttTone(STATUS_TONE.Approved) }]
            : undefined,
        })),
      };
    })
    .filter((group) => group.rows.length > 0);

  const shown = groups.flatMap((g) => g.rows);
  if (shown.length === 0) return null;

  const requests = env.visibleRequests.filter((r) => groups.some((g) => g.id === r.id));
  const first = requests.reduce((min, r) => (r.requestedAt.slice(0, 10) < min ? r.requestedAt.slice(0, 10) : min), DEMO_TODAY);
  const last = env.visibleTasks.reduce((max, t) => (t.dueDate > max ? t.dueDate : max), DEMO_TODAY);
  const overdue = env.visibleTasks.filter((t) => isOverdue(t)).length;
  const used = [...new Set(env.visibleTasks.map((t) => t.status))];

  return (
    <Card data-testid="loc-timeline">
      <CardHeading
        title="Task timeline"
        description="Each task from the day it was requested to its due date, by request. A diamond marks the day local review approved it. Click a bar to open the task."
        right={
          <>
            <CountChip>{plural(shown.length, "task")} · {overdue} overdue</CountChip>
          </>
        }
      />
      <CardContent className="pt-0">
        <GanttChart
          groups={groups}
          start={daysAfter(first, -2)}
          end={daysAfter(last, 2)}
          label="Translation task timeline"
          rowHeader="Market"
          legend={used.map((status) => ({ label: status, tone: ganttTone(STATUS_TONE[status]) }))}
        />
      </CardContent>
    </Card>
  );
}

type Surface = "web" | "app";
const SURFACE_FORMAT: Record<Surface, DesignFormat> = { web: "web", app: "mobile" };
const SURFACES: readonly { value: Surface; label: string }[] = [
  { value: "web", label: "Web" },
  { value: "app", label: "App" },
];

/**
 * The source and the market version drawn side by side in the frame they are
 * delivered into. The target reads the text as typed, so it changes with the
 * editor. A field with no target text shows the source wording, because that is
 * what the market would be served, and the caption counts those fields.
 */
export function MarketPreviewPair(props: {
  env: LocalizationEnv;
  task: TranslationTask;
  entry: ContentEntry;
  /** Target text as it stands in the editor, saved or not. */
  target: Record<string, string>;
}) {
  const { env, task, entry, target } = props;
  const [surface, setSurface] = useState<Surface>("web");
  const keys = env.keysOf(task);
  const headKey = keys.includes("title") ? "title" : keys[0];
  const bodyKey = ["summary", "body"].find((key) => keys.includes(key)) ?? keys.find((key) => key !== headKey);
  const brand = env.brandName(task.brandId);
  const market = env.marketOf(task.marketId);
  const used = [headKey, bodyKey].filter((key): key is string => Boolean(key));
  const fallbacks = used.filter((key) => !(target[key] ?? "").trim());
  const text = (key: string | undefined): string | undefined =>
    key === undefined ? undefined : (target[key] ?? "").trim() || entry.fields[key];

  return (
    <Card data-testid="loc-market-preview">
      <CardHeading
        title="Source and market preview"
        description={
          <>
            The same entry as its source market and {market.name} would see it. A layout mock-up from the fields above.
          </>
        }
        right={
          <>
            <SegmentedToggle label="Preview surface" options={SURFACES} value={surface} onChange={(value) => setSurface(value)} />
          </>
        }
      />
      <CardContent className="grid gap-4 pt-0 md:grid-cols-2">
        <DesignPreview
          format={SURFACE_FORMAT[surface]}
          seed={entry.id}
          brand={brand}
          headline={headKey ? entry.fields[headKey] : undefined}
          body={bodyKey ? entry.fields[bodyKey] : undefined}
          caption={`Source · ${localeName(entry.locale)}`}
        />
        <DesignPreview
          format={SURFACE_FORMAT[surface]}
          seed={entry.id}
          brand={brand}
          headline={text(headKey)}
          body={text(bodyKey)}
          caption={
            fallbacks.length > 0
              ? `${market.name} · ${localeName(task.locale)} · ${task.status} · ${plural(fallbacks.length, "field")} shown in the source language`
              : `${market.name} · ${localeName(task.locale)} · ${task.status}`
          }
        />
      </CardContent>
    </Card>
  );
}
