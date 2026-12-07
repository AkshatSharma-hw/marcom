/**
 * The row of selectable status cards that opens a work list ("All open 13",
 * "On track 12", "At risk 0", "Breached 1").
 *
 * Each card carries a count and a thin bar in its status colour, so the shape
 * of the queue is readable before anything is chosen. The bar is sized against
 * the largest count in the row, not against the total: with one breached item
 * out of hundreds, a share-of-total bar would round to nothing and the one
 * card that needs attention would look empty.
 */

import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

/* `info` exists so a card can match a status whose pill is the information
   tone ("Delayed", "In progress"); without it such a card fell back to grey
   and disagreed with the pill in the rows under it. */
export type FilterTone = "neutral" | "info" | "success" | "warning" | "destructive";

const barStyles: Record<FilterTone, string> = {
  neutral: "bg-muted-foreground/30",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

const iconStyles: Record<FilterTone, string> = {
  neutral: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

/**
 * A card's bar as a share of the largest count in the row.
 *
 * Anything above zero keeps a visible sliver. Sizing against the largest count
 * is not enough by itself: one breached item beside three hundred on-track ones
 * is a third of a per cent, which rounds to an empty bar on the one card that
 * matters. Zero stays empty, so "none" and "one" never look the same.
 */
const MIN_VISIBLE_PCT = 4;
function barWidth(count: number, largest: number): number {
  if (count <= 0) return 0;
  return Math.max(MIN_VISIBLE_PCT, Math.round((count / largest) * 100));
}

export interface StatusFilterOption<T extends string> {
  value: T;
  label: string;
  count: number;
  tone?: FilterTone;
  icon?: ReactNode;
}

/* `const T`: an options array written inline keeps its literal values, so T is
   the union of the options rather than string and needs no type argument. */
export function StatusFilterCards<const T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly StatusFilterOption<T>[];
  value: T;
  /* NoInfer: T is settled by `options` and `value` alone. Without it a
     `useState` setter passed here joins the inference and widens T to
     string, so the obvious `onChange={setView}` would not typecheck. */
  onChange: (value: NoInfer<T>) => void;
  /** Names the set for assistive tech, e.g. "Filter by delivery status". */
  label: string;
  className?: string;
}) {
  const largest = Math.max(1, ...options.map((option) => option.count));
  /* Past six cards one row cannot hold them at laptop width, and auto-fit then
     filled the first row and left a ragged second one (six over four). From xl
     a long set splits into two even rows instead: ten cards are five over five. */
  const evenRows = options.length > 6 ? Math.ceil(options.length / 2) : 0;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      // Equal columns that wrap by themselves: three cards fill the row, six do
      // not crush each other, and no caller has to count its options.
      className={cn(
        "grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3",
        evenRows > 0 && "xl:grid-cols-[repeat(var(--filter-cols),minmax(0,1fr))]",
        className,
      )}
      style={evenRows > 0 ? ({ "--filter-cols": evenRows } as CSSProperties) : undefined}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const tone = option.tone ?? "neutral";
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-xl border bg-card p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              // Selected is the platform blue outline with a faint blue wash, not the
              // near-black used for buttons: the card is a filter, not an action.
              selected ? "border-info bg-info/[0.04] ring-1 ring-info" : "border-border hover:border-info/40",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {option.icon && (
                  <span className={cn("[&_svg]:h-3.5 [&_svg]:w-3.5", iconStyles[tone])} aria-hidden="true">
                    {option.icon}
                  </span>
                )}
                {option.label}
              </span>
              <span className="text-sm font-medium tabular-nums">{option.count}</span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", barStyles[tone])}
                style={{ width: `${barWidth(option.count, largest)}%` }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}
