/**
 * The platform timeline: rows of work drawn against one shared calendar axis.
 *
 * Every module that schedules something (the calendar, the annual plan, a
 * campaign's activities, a journey's steps, a test's run window) draws it with
 * this one component, so a bar means the same thing wherever it appears: its
 * left edge is the start, its right edge is the end, its colour is its status
 * and the line through the chart is the demo's today.
 *
 * The chart is plain positioned boxes rather than a canvas or a chart library.
 * Bars are real links and buttons, so they take focus and a screen reader
 * announces each one, and the whole thing renders under jsdom without a
 * measured layout.
 *
 * It draws what it is given and derives nothing: callers pass dates that come
 * from live records, so a rescheduled record moves its bar on the next render.
 */

import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { DEMO_TODAY } from "@/lib/demoClock";
import { fmtDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";

export type GanttTone = "neutral" | "info" | "success" | "warning" | "destructive";
export type GanttScale = "day" | "week" | "month" | "quarter";

export interface GanttBar {
  id: string;
  /** ISO date or timestamp. */
  start: string;
  /** ISO date or timestamp; the bar covers this day too. */
  end: string;
  /** Drawn inside the bar where it fits, and always read out. */
  label: string;
  tone?: GanttTone;
  /** Share complete, 0 to 1, drawn as a darker fill from the left. */
  progress?: number;
  /**
   * What the fill measures, said after the percentage in the read-out. Defaults
   * to "complete"; a goal passes "of target", a flight "of budget spent".
   */
  progressLabel?: string;
  /** Status or other detail for the read-out ("In flight", "Blocked on legal"). */
  detail?: string;
  /** Dashed outline for work that is proposed rather than committed. */
  tentative?: boolean;
  /** Opens the record. A bar with neither `href` nor `onSelect` is not interactive. */
  href?: string;
  onSelect?: () => void;
}

export interface GanttMilestone {
  id: string;
  date: string;
  label: string;
  tone?: GanttTone;
  /** Opens the record. A milestone with neither is a mark, not a control. */
  href?: string;
  onSelect?: () => void;
}

export interface GanttRow {
  id: string;
  label: ReactNode;
  /** Grey line under the label: an owner, a code, a channel. */
  sub?: ReactNode;
  bars: readonly GanttBar[];
  milestones?: readonly GanttMilestone[];
}

export interface GanttGroup {
  id: string;
  label: ReactNode;
  /** Right of the group label, e.g. "4 campaigns". */
  summary?: ReactNode;
  rows: readonly GanttRow[];
}

export interface GanttLegendItem {
  label: string;
  tone: GanttTone;
}

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Midnight UTC of an ISO date or timestamp, so a bar's edges fall on day boundaries. */
const dayOf = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

const barStyles: Record<GanttTone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  info: "border-info/25 bg-info/10 text-info",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  destructive: "border-destructive/30 bg-destructive/10 text-destructive",
};

const fillStyles: Record<GanttTone, string> = {
  neutral: "bg-muted-foreground/20",
  info: "bg-info/20",
  success: "bg-success/25",
  warning: "bg-warning/25",
  destructive: "bg-destructive/25",
};

const solidStyles: Record<GanttTone, string> = {
  neutral: "bg-muted-foreground/60",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

interface Tick {
  at: number;
  label: string;
}

/** The scale that keeps roughly six to fourteen labels across the window. */
function scaleFor(spanDays: number): GanttScale {
  if (spanDays <= 16) return "day";
  if (spanDays <= 100) return "week";
  if (spanDays <= 550) return "month";
  return "quarter";
}

function ticksFor(startMs: number, endMs: number, scale: GanttScale): Tick[] {
  const ticks: Tick[] = [];
  const first = new Date(startMs);

  if (scale === "day") {
    for (let at = startMs; at < endMs; at += DAY_MS) {
      const d = new Date(at);
      ticks.push({ at, label: `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}` });
    }
    return ticks;
  }

  if (scale === "week") {
    // Weeks start on Monday, as the calendar and the weekly cadences do.
    const offset = (8 - first.getUTCDay()) % 7;
    for (let at = startMs + offset * DAY_MS; at < endMs; at += 7 * DAY_MS) {
      const d = new Date(at);
      ticks.push({ at, label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` });
    }
    return ticks;
  }

  const step = scale === "month" ? 1 : 3;
  let year = first.getUTCFullYear();
  let month = scale === "month" ? first.getUTCMonth() : Math.floor(first.getUTCMonth() / 3) * 3;
  for (;;) {
    const at = Date.UTC(year, month, 1);
    if (at >= endMs) break;
    if (at >= startMs) {
      ticks.push({
        at,
        label:
          scale === "month"
            ? // The year rides on January, and on the first label so the axis is never undated.
              month === 0 || ticks.length === 0
              ? `${MONTHS[month]} ${year}`
              : MONTHS[month]
            : `Q${month / 3 + 1} ${year}`,
      });
    }
    month += step;
    if (month > 11) {
      month -= 12;
      year += 1;
    }
  }
  return ticks;
}

const dateRange = (start: string, end: string): string =>
  start.slice(0, 10) === end.slice(0, 10)
    ? fmtDateShort(start)
    : `${fmtDateShort(start)} to ${fmtDateShort(end)}`;

function describeBar(bar: GanttBar): string {
  const parts = [bar.label, dateRange(bar.start, bar.end)];
  if (bar.detail) parts.push(bar.detail);
  if (bar.progress !== undefined) {
    parts.push(`${Math.round(bar.progress * 100)}% ${bar.progressLabel ?? "complete"}`);
  }
  if (bar.tentative) parts.push("proposed");
  return parts.join(" · ");
}

export function GanttChart({
  rows,
  groups,
  start,
  end,
  scale,
  today = DEMO_TODAY,
  label,
  rowHeader = "Item",
  legend,
  emptyText = "Nothing is scheduled in this window.",
  compact = false,
  className,
}: {
  /** Ungrouped rows. Pass either this or `groups`. */
  rows?: readonly GanttRow[];
  groups?: readonly GanttGroup[];
  /** First day of the window. */
  start: string;
  /** Last day of the window, inclusive. */
  end: string;
  /** Tick spacing; chosen from the window's length when omitted. */
  scale?: GanttScale;
  /** Where the today line sits; defaults to the demo clock. */
  today?: string;
  /** Names the chart for assistive tech, e.g. "Campaign timeline". */
  label: string;
  /** Heading of the label column ("Campaign", "Workstream"). */
  rowHeader?: string;
  legend?: readonly GanttLegendItem[];
  emptyText?: string;
  /** A narrower label column and minimum width, for a side sheet or a half-width card. */
  compact?: boolean;
  className?: string;
}) {
  const columns = compact
    ? "grid grid-cols-[minmax(96px,140px)_1fr]"
    : "grid grid-cols-[minmax(150px,220px)_1fr]";
  const startMs = dayOf(start);
  // The window is inclusive of its last day, so the axis ends at the following midnight.
  const endMs = Math.max(dayOf(end) + DAY_MS, startMs + DAY_MS);
  const span = endMs - startMs;
  const spanDays = Math.round(span / DAY_MS);
  const chosenScale = scale ?? scaleFor(spanDays);

  const ticks = useMemo(() => ticksFor(startMs, endMs, chosenScale), [startMs, endMs, chosenScale]);
  const pct = (ms: number): number => ((ms - startMs) / span) * 100;

  const todayMs = dayOf(today);
  const todayInWindow = todayMs >= startMs && todayMs < endMs;

  const sections: readonly GanttGroup[] = groups ?? [{ id: "all", label: "", rows: rows ?? [] }];
  const rowCount = sections.reduce((count, section) => count + section.rows.length, 0);

  /* The read-out under the chart. A hover card would be clipped by the scroll
     container on the first and last rows, and a native title appears late and
     not at all on touch; a fixed line is always in the same place and is what
     keyboard focus fills too. */
  const [active, setActive] = useState<string | null>(null);

  if (rowCount === 0) {
    return (
      <p className={cn("rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground", className)}>
        {emptyText}
      </p>
    );
  }

  const renderBar = (bar: GanttBar) => {
    const barStart = dayOf(bar.start);
    const barEnd = dayOf(bar.end) + DAY_MS;
    if (barEnd <= startMs || barStart >= endMs) return null;

    const from = Math.max(barStart, startMs);
    const to = Math.min(barEnd, endMs);
    const tone = bar.tone ?? "info";
    const description = describeBar(bar);
    const show = () => setActive(description);

    const classes = cn(
      "absolute top-1/2 flex h-6 -translate-y-1/2 items-center overflow-hidden border text-[11px] font-medium leading-none transition-shadow",
      barStyles[tone],
      bar.tentative && "border-dashed",
      // A squared end says the work runs on past the edge of the window.
      barStart < startMs ? "rounded-l-none border-l-0" : "rounded-l-md",
      barEnd > endMs ? "rounded-r-none border-r-0" : "rounded-r-md",
      (bar.href || bar.onSelect) &&
        "cursor-pointer hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    );
    const style = { left: `${pct(from)}%`, width: `${Math.max(pct(to) - pct(from), 0.6)}%` };

    const inner = (
      <>
        {bar.progress !== undefined && (
          <span
            className={cn("absolute inset-y-0 left-0", fillStyles[tone])}
            style={{ width: `${Math.min(Math.max(bar.progress, 0), 1) * 100}%` }}
            aria-hidden="true"
          />
        )}
        <span className="relative truncate px-1.5">{bar.label}</span>
      </>
    );

    const shared = {
      className: classes,
      style,
      title: description,
      "aria-label": description,
      onMouseEnter: show,
      onFocus: show,
      "data-gantt-bar": bar.id,
    };

    if (bar.href) {
      return (
        <Link key={bar.id} to={bar.href} {...shared}>
          {inner}
        </Link>
      );
    }
    if (bar.onSelect) {
      return (
        <button key={bar.id} type="button" onClick={bar.onSelect} {...shared}>
          {inner}
        </button>
      );
    }
    return (
      <div key={bar.id} {...shared}>
        {inner}
      </div>
    );
  };

  const renderMilestone = (milestone: GanttMilestone, overBar: boolean) => {
    const at = dayOf(milestone.date);
    if (at < startMs || at >= endMs) return null;
    const description = `${milestone.label} · ${fmtDateShort(milestone.date)}`;
    const interactive = Boolean(milestone.href || milestone.onSelect);
    const shared = {
      className: cn(
        "absolute z-[5] h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] ring-2 ring-card",
        // On a row with a bar the marker rides the bar's top edge, so it never
        // sits on the bar's label; on a row of its own it takes the centre.
        overBar ? "top-2" : "top-1/2",
        solidStyles[milestone.tone ?? "info"],
        interactive &&
          "cursor-pointer hover:scale-125 focus-visible:outline-none focus-visible:ring-ring",
      ),
      // Centred on the day, not on its leading edge.
      style: { left: `${pct(at + DAY_MS / 2)}%` },
      title: description,
      "aria-label": `Milestone: ${description}`,
      onMouseEnter: () => setActive(description),
      onFocus: () => setActive(description),
      "data-gantt-milestone": milestone.id,
    };
    if (milestone.href) return <Link key={milestone.id} to={milestone.href} {...shared} />;
    if (milestone.onSelect) {
      return <button key={milestone.id} type="button" onClick={milestone.onSelect} {...shared} />;
    }
    return <span key={milestone.id} role="img" {...shared} />;
  };

  const gridLines = ticks.map((tick) => (
    <span
      key={tick.at}
      className="absolute inset-y-0 border-l border-border/70"
      style={{ left: `${pct(tick.at)}%` }}
      aria-hidden="true"
    />
  ));

  // The line sits mid-day, so it reads as "during today" rather than "at midnight".
  const todayPct = pct(todayMs + DAY_MS / 2);
  const todayLine = todayInWindow && (
    <span
      className="absolute inset-y-0 z-10 w-px bg-primary"
      style={{ left: `${todayPct}%` }}
      aria-hidden="true"
    />
  );

  return (
    <div className={cn("space-y-2", className)} data-testid="gantt-chart">
      <div className="overflow-x-auto rounded-lg border" onMouseLeave={() => setActive(null)}>
        <div role="group" aria-label={label} className={compact ? "min-w-[420px]" : "min-w-[720px]"}>
          {/* Axis */}
          <div className={cn(columns, "border-b bg-muted/50")}>
            <div className="flex items-center px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {rowHeader}
            </div>
            {/* Two lanes: dates along the top, the Today marker along the bottom.
                In one lane the marker sat on top of whichever date fell under it. */}
            <div className="relative h-10 border-l">
              {ticks.map((tick) => (
                <span
                  key={tick.at}
                  className="absolute top-1 whitespace-nowrap border-l border-border/70 pl-1.5 text-[11px] leading-4 text-muted-foreground"
                  style={{ left: `${pct(tick.at)}%` }}
                >
                  {tick.label}
                </span>
              ))}
              {todayInWindow && (
                <span
                  className={cn(
                    "absolute bottom-0 z-10 rounded-t bg-primary px-1 text-[10px] font-medium leading-4 text-primary-foreground",
                    // Centred on the line, except at either end of the axis, where
                    // centring would push half the label out of the chart.
                    todayPct > 94 ? "-translate-x-full" : todayPct < 6 ? "" : "-translate-x-1/2",
                  )}
                  style={{ left: `${todayPct}%` }}
                >
                  Today
                </span>
              )}
            </div>
          </div>

          {sections.map((section) => (
            <div key={section.id}>
              {section.label !== "" && (
                <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-3 py-1.5">
                  <span className="text-xs font-medium">{section.label}</span>
                  {section.summary && (
                    <span className="text-[11px] text-muted-foreground tabular-nums">{section.summary}</span>
                  )}
                </div>
              )}
              {section.rows.map((row) => (
                <div
                  key={row.id}
                  className={cn(columns, "border-b last:border-b-0 hover:bg-muted/30")}
                  data-gantt-row={row.id}
                >
                  <div className="min-w-0 px-3 py-2">
                    <div className="truncate text-xs font-medium">{row.label}</div>
                    {row.sub && <div className="truncate text-[11px] text-muted-foreground">{row.sub}</div>}
                  </div>
                  <div className="relative min-h-10 border-l">
                    {gridLines}
                    {todayLine}
                    {row.bars.map(renderBar)}
                    {row.milestones?.map((milestone) => renderMilestone(milestone, row.bars.length > 0))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        {legend && legend.length > 0 ? (
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {legend.map((item) => (
              <li key={item.label} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", solidStyles[item.tone])} aria-hidden="true" />
                {item.label}
              </li>
            ))}
          </ul>
        ) : (
          <span />
        )}
        {/* Not a live region: a focused bar already announces its own label,
            and announcing the read-out as well would say everything twice. */}
        <p className="min-h-4 text-[11px] text-muted-foreground tabular-nums" data-testid="gantt-readout">
          {active ?? `${dateRange(start, end)} · ${rowCount} ${rowCount === 1 ? "row" : "rows"}`}
        </p>
      </div>
    </div>
  );
}
