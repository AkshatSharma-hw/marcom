/**
 * The platform segmented toggle: a row of pills where the chosen one is filled
 * near-black and the rest are outlined ("Cases | Orders", "7 days | 30 days").
 *
 * Rendered as a radiogroup rather than buttons so the arrow keys work and a
 * screen reader announces which of the set is chosen, not just that a button
 * was pressed.
 */

import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/* `const T`: an options array written inline keeps its literal values, so T is
   the union of the options rather than string and needs no type argument. */
export function SegmentedToggle<const T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  /* NoInfer: T is settled by `options` and `value` alone. Without it a
     `useState` setter passed here joins the inference and widens T to
     string, so the obvious `onChange={setView}` would not typecheck. */
  onChange: (value: NoInfer<T>) => void;
  /** Names the set for assistive tech, e.g. "Time window". */
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex items-center gap-1", className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
