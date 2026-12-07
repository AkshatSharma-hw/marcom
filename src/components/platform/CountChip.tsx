/**
 * The grey pill in a card header saying how much is in the card
 * ("9 families", "Top 10 of 39", "last 90 days").
 *
 * It states the size or window of what is shown, never a status — status has
 * its own colour vocabulary in StatusBadge, and a grey pill that sometimes
 * meant "healthy" would blunt it.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function CountChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums",
        className,
      )}
    >
      {children}
    </span>
  );
}
