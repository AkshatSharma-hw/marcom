/**
 * Days per funnel step, one bar a segment, so the slow segment in each step
 * stands out before the table is read.
 *
 * The bars are plain boxes rather than a chart library: three short ranked
 * lists need no axis, and they render the same under a test as on screen. A
 * segment with no average in the table has no bar here, for the same reason.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { MIN_SEGMENT_RECORDS, VELOCITY_INTERVALS, fmtDays, type VelocityRow } from "@/data/enterprise/automation";
import { CHART_PRIMARY } from "@/lib/chartPalette";
import { plural } from "@/lib/format";

export function VelocityChart({ rows, dimensionLabel }: { rows: readonly VelocityRow[]; dimensionLabel: string }) {
  const averaged = rows.filter((r) => !r.belowMinimum);
  if (averaged.length === 0) return null;

  return (
    <ChartCard
      title={`Days per funnel step, by ${dimensionLabel.toLowerCase()}`}
      basis={`Average days in each step for every segment with at least ${plural(MIN_SEGMENT_RECORDS, "record")}, across all seeded stage history.`}
      action={<CountChip>{plural(averaged.length, "segment")}</CountChip>}
      legend={[{ label: "Average days in the step", colour: CHART_PRIMARY }]}
      footnote="Each bar is sized against the slowest segment in its own step."
    >
      <div className="grid gap-4 md:grid-cols-3" data-testid="velocity-chart">
        {VELOCITY_INTERVALS.map((interval) => {
          const shown = averaged.flatMap((row) => {
            const days = row.averages[interval.id];
            return days === null ? [] : [{ id: row.id, segment: row.segment, days }];
          });
          const slowest = Math.max(0, ...shown.map((s) => s.days));
          return (
            <div key={interval.id} className="space-y-2">
              <h4 className="text-xs font-medium">{interval.label}</h4>
              {shown.length === 0 ? (
                <p className="text-xs text-muted-foreground">Too few records to average.</p>
              ) : (
                <ul className="space-y-1.5">
                  {shown.map((s) => (
                    <li key={s.id} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate text-muted-foreground">{s.segment}</span>
                        <span className="shrink-0 tabular-nums">{fmtDays(s.days)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${slowest > 0 ? Math.max((s.days / slowest) * 100, 2) : 0}%`, backgroundColor: CHART_PRIMARY }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </ChartCard>
  );
}
