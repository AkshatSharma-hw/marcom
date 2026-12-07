/** Small pieces the headless content tabs share. */

import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import type { EntryState } from "@/data/enterprise/channelCreative";
import type { CwvRating } from "@/data/enterprise/dxp";
import { cn } from "@/lib/utils";

export function StateBadge({ state }: { state: EntryState }) {
  return <StatusBadge status={state} />;
}

/* A page rated poor is breached. Needs improvement waits on a person to fix it. */
const RATING_TONE: Record<CwvRating, string> = { Good: "On track", "Needs improvement": "At risk", Poor: "Off track" };

export function RatingBadge({ rating }: { rating: CwvRating }) {
  return <StatusBadge status={RATING_TONE[rating]}>{rating}</StatusBadge>;
}

/** A red block: the list of what stops the action. `quiet` is for one always on screen. */
export function BlockList(props: { title: string; items: readonly string[]; testId?: string; quiet?: boolean }) {
  if (props.items.length === 0) return null;
  return (
    <div role={props.quiet ? undefined : "alert"} data-testid={props.testId} className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
      <p className="font-medium">{props.title}</p>
      <ul className="mt-1 list-disc pl-4">
        {props.items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

/** Advice someone should act on, which never stops the work. */
export function WarningLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-1 text-xs text-warning", className)} data-testid="seo-warning">
      <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export const HIGHLIGHT = "border-destructive ring-1 ring-destructive focus-visible:ring-destructive";
