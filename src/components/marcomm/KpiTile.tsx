/**
 * The platform headline tile.
 *
 * Shape is set by the UI design guidelines, which every Vision Waves module
 * shares so a person moving between products does not relearn the screen:
 * a label above, a large value coloured by status where the number carries
 * one, and a comparison line under it saying what the number is measured
 * against ("vs last week", "Across 3 plants", "19 of 26").
 *
 * The comparison goes UNDER the value rather than in a pill beside it. A pill
 * reads as a separate fact competing with the number; the line reads as the
 * number's own basis, which is what it is.
 */

import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cardIconFor } from "@/components/platform/cardIcon";
import { IconBadge, type IconTone } from "@/components/platform/IconBadge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Status of the number itself, not of the record it came from. */
export type KpiTone = "neutral" | "success" | "warning" | "destructive";

const toneValueStyles: Record<KpiTone, string> = {
  neutral: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

/** A tile may carry its own warning tint when the figure is the problem. */
const toneAlertStyles: Record<KpiTone, string> = {
  neutral: "",
  success: "border-success/30 bg-success/[0.03]",
  warning: "border-warning/30 bg-warning/[0.03]",
  destructive: "border-destructive/30 bg-destructive/[0.03]",
};

/** A tile's mark is blue unless the figure carries a status; then it takes the status. */
const toneIcon: Record<KpiTone, IconTone> = {
  neutral: "info",
  success: "success",
  warning: "warning",
  destructive: "destructive",
};

interface ComparisonProps {
  /** Percent or absolute delta; sign decides direction unless `direction` is given. */
  delta: number;
  /** Override the arrow (e.g. when a decrease is the good outcome). */
  direction?: "up" | "down";
  /** Formatted label; defaults to a signed percentage. */
  label?: string;
  className?: string;
}

/**
 * The comparison line under a headline value.
 *
 * Direction and tone are deliberately separate: a rising number is not always
 * good news. Callers that measure something where down is better pass
 * `direction` to keep the arrow honest, and `tone` on the tile to colour it.
 */
export function KpiComparison({ delta, direction, label, className }: ComparisonProps) {
  const dir = direction ?? (delta >= 0 ? "up" : "down");
  const text = label ?? `${delta > 0 ? "+" : ""}${delta}%`;
  const Icon = dir === "up" ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums",
        className,
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {text}
    </span>
  );
}

/** A sub-metric in the 2 x 2 grid a larger summary tile can carry. */
export interface KpiMetric {
  label: string;
  value: ReactNode;
  /** Small leading dot, where the sub-metric has a status of its own. */
  tone?: KpiTone;
  /** What the value is out of, in small grey after it ("19 of 26", "days"). */
  basis?: ReactNode;
}

const metricDotStyles: Record<KpiTone, string> = {
  neutral: "bg-muted-foreground/40",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

interface KpiTileProps {
  label: string;
  value: ReactNode;
  /** Colours the value, and tints the tile when `alert` is set. */
  tone?: KpiTone;
  /** Comparison line under the value; a number is read as a percentage delta. */
  delta?: number | ComparisonProps;
  /** Plain line under the value, for a basis that is not a delta. */
  sub?: ReactNode;
  /**
   * The mark in the tinted circle at the top left. Chosen from the label when
   * left out, so every tile on every page opens the same way; pass `null` for
   * a tile that should have none.
   */
  icon?: ReactNode | null;
  /** Count at the top right ("6 open", "5 active"). */
  count?: ReactNode;
  /**
   * Up to four sub-metrics, laid out 2 x 2 under the headline number. A tile
   * with these is the CRM summary tile: the label and the number share one
   * line, a rule under them, and the four figures that explain the number.
   */
  metrics?: readonly KpiMetric[];
  /** Tint the whole tile in the tone — for when the figure is the warning. */
  alert?: boolean;
  className?: string;
}

export function KpiTile({
  label,
  value,
  tone = "neutral",
  delta,
  sub,
  icon,
  count,
  metrics,
  alert,
  className,
}: KpiTileProps) {
  const comparison = typeof delta === "number" ? { delta } : delta;
  const summary = Boolean(metrics && metrics.length > 0);
  const Auto = cardIconFor(label);
  const mark = icon === undefined ? <Auto /> : icon;
  return (
    <Card className={cn(alert && toneAlertStyles[tone], className)}>
      {/*
        The label stays a direct child of CardContent, with the value anywhere
        beneath it: the smoke suite finds a tile by its label and then reads
        `.text-3xl` inside that parent, so an extra wrapper around the label
        would hide every value from the test. The summary tile therefore puts
        the label and the number on one line with a grid on CardContent itself
        rather than by wrapping the two.
      */}
      <CardContent className={cn("p-4", summary && "grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-3")}>
        {(mark || count) && (
          <div className={cn("flex items-start justify-between gap-2", summary ? "col-span-2 mb-3" : "mb-2.5")}>
            {mark ? <IconBadge tone={toneIcon[tone]} size={summary ? "lg" : "md"}>{mark}</IconBadge> : <span />}
            {count && (
              <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
            )}
          </div>
        )}

        <div
          className={
            summary
              ? "min-w-0 text-[15px] font-medium leading-tight"
              : "text-sm font-medium leading-tight"
          }
        >
          {label}
        </div>

        {/*
          One step smaller below xl. Four tiles across are 160px wide at 1024px
          with the sidebar open, and a seven-figure amount at the full size is
          160px on its own: it ran 9 to 18px past the tile's edge. `text-3xl`
          stays as the base class because the tests find the value by it.
        */}
        <div className={summary ? "text-right leading-none" : "mt-1.5"}>
          <span className={cn("text-3xl font-normal tabular-nums max-xl:text-2xl", toneValueStyles[tone])}>
            {value}
          </span>
        </div>

        {comparison && (
          <div className={cn("mt-1", summary && "col-span-2")}>
            <KpiComparison {...comparison} />
          </div>
        )}
        {sub && <div className={cn("mt-1 text-xs text-muted-foreground", summary && "col-span-2")}>{sub}</div>}

        {metrics && metrics.length > 0 && (
          <div className="col-span-2 mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3">
            {metrics.map((metric) => (
              <div key={metric.label} className="min-w-0">
                <div className="truncate text-xs text-muted-foreground" title={metric.label}>{metric.label}</div>
                <div className="mt-0.5 flex items-baseline gap-1.5 text-sm tabular-nums">
                  {metric.tone && (
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 -translate-y-0.5 rounded-full",
                        metricDotStyles[metric.tone],
                      )}
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0 truncate">{metric.value}</span>
                  {metric.basis && (
                    <span className="shrink-0 text-[11px] text-muted-foreground">{metric.basis}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
