/**
 * How an account's touches split across channels, as ranked bars.
 *
 * The engagement timeline lists touches one by one; this answers the question
 * asked before reading it: which channel is actually reaching the account.
 * Each bar is a button that narrows the timeline to its channel, so the chart
 * is also the quickest way into the filter.
 */

import { ChartCard } from "@/components/platform/ChartCard";
import { CountChip } from "@/components/platform/CountChip";
import { TOUCH_CHANNELS, TOUCH_CHANNEL_LABELS, type AccountTouch, type TouchChannel } from "@/data/enterprise/accounts";
import { CHART_PRIMARY } from "@/lib/chartPalette";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

export function ChannelMixCard({
  touches,
  selected,
  onSelect,
}: {
  /** Every touch for the account in the brand scope, before the channel filter. */
  touches: readonly AccountTouch[];
  selected: TouchChannel | "all";
  onSelect: (channel: TouchChannel | "all") => void;
}) {
  const counts = TOUCH_CHANNELS.map((channel) => ({
    channel,
    count: touches.filter((t) => t.channel === channel).length,
  })).sort((a, b) => b.count - a.count);
  const largest = Math.max(1, ...counts.map((c) => c.count));

  return (
    <ChartCard
      title="Touches by channel"
      basis="Every touch on record for this account in the active brand scope and buying-role filter. Select a bar to show only that channel below."
      action={<CountChip>{plural(touches.length, "touch", "touches")}</CountChip>}
      legend={[{ label: "Touches", colour: CHART_PRIMARY }]}
    >
      <ul className="space-y-1.5" data-testid="channel-mix">
        {counts.map(({ channel, count }) => {
          const on = selected === channel;
          return (
            <li key={channel}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onSelect(on ? "all" : channel)}
                className={cn(
                  "grid w-full grid-cols-[7.5rem_1fr_2rem] items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on && "bg-muted",
                )}
              >
                <span className="truncate text-muted-foreground">{TOUCH_CHANNEL_LABELS[channel]}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full" style={{ width: `${(count / largest) * 100}%`, backgroundColor: CHART_PRIMARY }} />
                </span>
                <span className="text-right tabular-nums">{count}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </ChartCard>
  );
}
