/**
 * Actual against target as one thin bar: the "target card" of the guidelines.
 *
 * The bar is a picture of a ratio the caller has already worked out. It stops
 * at the end of its track however far past target the figure is, because the
 * printed percentage beside it carries the overshoot and a bar that left its
 * track would read as a layout fault.
 */

import { fmtPct } from "@/lib/format";
import { cn } from "@/lib/utils";

export type TargetTone = "neutral" | "success" | "warning" | "destructive";

const fillStyles: Record<TargetTone, string> = {
  neutral: "bg-muted-foreground/40",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

export function TargetBar({
  attainment,
  tone = "neutral",
  label,
  className,
}: {
  /** Share of target reached; 1 is on target. */
  attainment: number;
  tone?: TargetTone;
  /** Read out in place of the bar, e.g. "Pipeline value against target". */
  label: string;
  className?: string;
}) {
  const share = Number.isFinite(attainment) ? Math.max(0, attainment) : 1;
  const text = Number.isFinite(attainment) ? `${fmtPct(attainment)} of target` : "Past target";
  return (
    <div className={cn("flex items-center gap-2", className)} data-testid="target-bar">
      <div
        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${label}: ${text}`}
      >
        <div
          className={cn("h-full rounded-full", fillStyles[tone])}
          style={{ width: `${Math.min(share, 1) * 100}%` }}
        />
      </div>
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{text}</span>
    </div>
  );
}
