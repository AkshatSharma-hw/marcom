/**
 * An icon in a small tinted circle.
 *
 * The CRM reference screens open every tile, section and card with one: it is
 * what makes a page of white cards scannable, because the eye finds a card by
 * its mark before it reads the title. One component draws all of them so the
 * circle is the same size and tint wherever it appears.
 *
 * The tint is the information blue unless the thing it marks carries a status.
 * Blue is identity here, never a state; green, amber and red keep their
 * meaning from the state taxonomy and are only used when the card is about
 * that state.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type IconTone = "info" | "neutral" | "success" | "warning" | "destructive";

const toneStyles: Record<IconTone, string> = {
  info: "bg-info/10 text-info",
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  destructive: "bg-destructive/10 text-destructive",
};

/* sm: inside a dense row or a filter card. md: a card or section header.
   lg: a headline tile, where the mark stands beside a 30px number. */
const sizeStyles = {
  sm: "h-6 w-6 [&_svg]:h-3.5 [&_svg]:w-3.5",
  md: "h-7 w-7 [&_svg]:h-4 [&_svg]:w-4",
  lg: "h-9 w-9 [&_svg]:h-[18px] [&_svg]:w-[18px]",
} as const;

export function IconBadge({
  tone = "info",
  size = "md",
  className,
  children,
}: {
  tone?: IconTone;
  size?: keyof typeof sizeStyles;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full",
        sizeStyles[size],
        toneStyles[tone],
        className,
      )}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}
