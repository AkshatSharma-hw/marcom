/**
 * Coverage reach per month, as plain bars.
 *
 * Positioned boxes rather than a chart library: the months and their totals are
 * already in hand, the bars are read out as a list, and it renders under jsdom
 * with no measured layout.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import type { CoverageItem } from "@/data/types";
import { CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtCompact, plural } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function ReachByMonth({ coverage }: { coverage: readonly CoverageItem[] }) {
  const byMonth = new Map<string, { reach: number; items: number }>();
  for (const item of coverage) {
    const key = item.publishedAt.slice(0, 7);
    const entry = byMonth.get(key) ?? { reach: 0, items: 0 };
    entry.reach += item.reach;
    entry.items += 1;
    byMonth.set(key, entry);
  }
  const months = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b, DEFAULT_LOCALE));
  if (months.length === 0) return null;

  const peak = Math.max(1, ...months.map(([, m]) => m.reach));
  const labelOf = (key: string): string => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const total = months.reduce((sum, [, m]) => sum + m.reach, 0);

  return (
    <ChartCard
      title="Reach by month"
      basis={`Estimated reach of the coverage in scope, by month published, ${labelOf(months[0][0])} to ${labelOf(months[months.length - 1][0])}.`}
      action={<CountChip>{plural(months.length, "month")}</CountChip>}
      legend={[{ label: "Reach", colour: CHART_PRIMARY, value: fmtCompact(total) }]}
    >
      <ul className="flex h-40 items-end gap-2" aria-label="Coverage reach by month">
        {months.map(([key, month]) => (
          <li
            key={key}
            className="flex h-full min-w-0 flex-1 flex-col items-center gap-1"
            title={`${labelOf(key)}: ${fmtCompact(month.reach)} reach across ${plural(month.items, "item")}`}
          >
            <span className="text-[11px] tabular-nums text-muted-foreground">{fmtCompact(month.reach)}</span>
            {/* The bar's own box takes the height left between the two labels. */}
            <span className="flex w-full flex-1 items-end justify-center border-b border-border" aria-hidden="true">
              <span
                className="w-full max-w-12 rounded-t"
                style={{ height: `${Math.max((month.reach / peak) * 100, 2)}%`, backgroundColor: CHART_PRIMARY }}
              />
            </span>
            <span className="truncate text-[11px] text-muted-foreground">{MONTHS[Number(key.slice(5, 7)) - 1]}</span>
            <span className="sr-only">
              {labelOf(key)}, {plural(month.items, "item")}
            </span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}
