/**
 * Team load by week: the capacity grid's own figures, summed.
 *
 * The grid answers "who is over, and in which week". This answers the question
 * before it: how full is the team as a whole across the window. Each column is
 * the hours allocated to the people in scope as a share of their combined
 * weekly capacity, and turns red when any one of them is over, because a team
 * at 80% can still hold a person at 120%.
 *
 * Plain boxes rather than a chart library: twelve columns need no canvas, and
 * the figures stay readable to a screen reader as a list.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { CHART_DESTRUCTIVE, CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDateShort, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Over capacity is a status, not a series, so it takes the status token. */
const OVER_COLOUR = CHART_DESTRUCTIVE;

export interface WeekLoad {
  /** ISO date of the week's Monday. */
  week: string;
  /** Hours allocated to the people in scope. */
  hours: number;
  /** Their combined weekly capacity. */
  capacity: number;
  /** How many of them are over their own capacity this week. */
  peopleOver: number;
}

export function CapacityLoadChart({ weeks, people }: { weeks: readonly WeekLoad[]; people: number }) {
  if (weeks.length === 0) return null;
  const share = (w: WeekLoad): number => (w.capacity > 0 ? w.hours / w.capacity : 0);
  /* The tallest column sets the scale, never less than full capacity, so the
     capacity line is always inside the chart. */
  const ceiling = Math.max(1, ...weeks.map(share));
  const anyOver = weeks.some((w) => w.peopleOver > 0);

  return (
    <ChartCard
      title="Team load by week"
      basis={`Hours allocated as a share of weekly capacity, people in scope, ${fmtDateShort(weeks[0].week)} to ${fmtDateShort(weeks[weeks.length - 1].week)} (${plural(weeks.length, "week")}).`}
      action={<CountChip>{plural(people, "person", "people")}</CountChip>}
      legend={[
        { label: "Allocated", colour: CHART_PRIMARY },
        { label: "A person over capacity that week", colour: OVER_COLOUR },
        { label: "Full capacity", colour: CHART_MUTED },
      ]}
      footnote={anyOver ? "A red week holds at least one person over their own hours, even where the team as a whole has room." : undefined}
    >
      <ol className="flex h-36 items-stretch gap-1.5" aria-label="Team load by week">
        {weeks.map((w) => {
          const value = share(w);
          const over = w.peopleOver > 0;
          return (
            <li key={w.week} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`Week of ${fmtDateShort(w.week)}: ${w.hours} of ${w.capacity} h${over ? `, ${plural(w.peopleOver, "person", "people")} over capacity` : ""}`}>
              <span className={cn("text-[11px] tabular-nums", over ? "font-medium text-destructive" : "text-muted-foreground")}>
                {Math.round(value * 100)}%
              </span>
              <div className="relative w-full flex-1 overflow-hidden rounded-sm bg-muted">
                <div
                  className="absolute inset-x-0 bottom-0 rounded-sm"
                  style={{ height: `${(value / ceiling) * 100}%`, backgroundColor: over ? OVER_COLOUR : CHART_PRIMARY, opacity: over ? 0.75 : 0.85 }}
                />
                <div
                  className="absolute inset-x-0 border-t border-dashed"
                  style={{ bottom: `${(1 / ceiling) * 100}%`, borderColor: CHART_MUTED }}
                  aria-hidden="true"
                />
              </div>
              <span className="w-full truncate text-center text-[10px] text-muted-foreground">{fmtDateShort(w.week)}</span>
              <span className="sr-only">
                {w.hours} of {w.capacity} hours{over ? `, ${plural(w.peopleOver, "person", "people")} over capacity` : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </ChartCard>
  );
}
