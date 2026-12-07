/**
 * The share estimate held on each competitor profile in scope, ranked.
 *
 * The profile grid carries the same figures one row at a time, each with its
 * source on hover; ranked side by side they show who leads and by how much,
 * which a column of numbers does not. The dashed marker on each bar is the
 * competitor's price index against the category average of 100, so a rival
 * that is both large and cheap stands out.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import type { CompetitorProfile } from "@/data/enterprise/market";
import { CHART_MUTED, CHART_PRIMARY } from "@/lib/chartPalette";
import { fmtDate, plural } from "@/lib/format";

export function CompetitorShareCard({
  profiles,
  rivalName,
  onOpen,
}: {
  profiles: readonly CompetitorProfile[];
  rivalName: (id: string) => string;
  /** Opens the competitor's record. */
  onOpen: (profile: CompetitorProfile) => void;
}) {
  if (profiles.length === 0) return null;
  const ranked = [...profiles].sort((a, b) => b.sharePct - a.sharePct);
  const largest = Math.max(1, ...ranked.map((p) => p.sharePct));
  /* The estimates are dated per profile; the basis names the span they cover. */
  const dates = profiles.map((p) => p.date).filter(Boolean).sort();
  const span =
    dates.length === 0
      ? "undated estimates"
      : dates[0] === dates[dates.length - 1]
        ? `estimates dated ${fmtDate(dates[0])}`
        : `estimates dated ${fmtDate(dates[0])} to ${fmtDate(dates[dates.length - 1])}`;

  return (
    <ChartCard
      title="Share estimate by competitor"
      basis={`Share of the category each tracked competitor is estimated to hold, ${span}. Select a bar to open the competitor.`}
      action={<CountChip>{plural(profiles.length, "competitor")}</CountChip>}
      legend={[
        { label: "Share estimate, %", colour: CHART_PRIMARY },
        { label: "Price index, category average 100", colour: CHART_MUTED },
      ]}
    >
      <ul className="space-y-1" data-testid="competitor-share">
        {ranked.map((profile) => (
          <li key={profile.id}>
            <button
              type="button"
              onClick={() => onOpen(profile)}
              className="grid w-full grid-cols-[minmax(6rem,10rem)_1fr_3.5rem_3.5rem] items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate">{rivalName(profile.id)}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${(profile.sharePct / largest) * 100}%`, backgroundColor: CHART_PRIMARY }}
                />
              </span>
              <span className="text-right tabular-nums">{profile.sharePct.toFixed(1)}%</span>
              <span className="text-right tabular-nums text-muted-foreground">{profile.priceIndex.toFixed(1)}</span>
            </button>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}
