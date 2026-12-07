/** Small pieces every tab of the market intelligence page uses. */

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Lock, TriangleAlert } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import type { SourceConfidence } from "@/data/enterprise/brandMarket";
import { sourceLogPath } from "@/data/enterprise/market";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/* Past its cycle is a breach of the refresh rule, so it wears red. */
export function FreshnessBadge({ stale }: { stale: boolean }) {
  return stale
    ? <StatusBadge status="Expired">Stale</StatusBadge>
    : <StatusBadge status="On track">Fresh</StatusBadge>;
}

export function NoSourceBadge() {
  return <StatusBadge status="Blocked">No source</StatusBadge>;
}

export function SimulatedBadge() {
  return <Badge variant="outline" className="font-normal text-muted-foreground">Simulated</Badge>;
}

interface SourcedFigureProps {
  /** Empty flags the figure as having no source. */
  sourceName: string;
  date: string;
  confidence: SourceConfidence | "";
  /** Extra hover line, such as the converted value. */
  hint?: string | null;
  className?: string;
  children: ReactNode;
}

/** FR-3.1.04. A figure with its source, date and confidence on hover or focus. */
export function SourcedFigure({ sourceName, date, confidence, hint, className, children }: SourcedFigureProps) {
  const flagged = !sourceName;
  const facts: [string, string][] = [
    ["Source", sourceName || "No source on record"],
    ["Date", date ? fmtDate(date) : "No date"],
    ["Confidence", confidence || "Not stated"],
  ];
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          data-testid="sourced-figure"
          data-flagged={flagged ? "true" : undefined}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm tabular-nums underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            flagged && "text-destructive",
            className,
          )}
        >
          {children}
          {flagged && <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden="true" />}
          <span className="sr-only">{` ${facts.map(([label, value]) => `${label}: ${value}`).join(". ")}.`}</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent className="w-72 space-y-1 text-xs" data-testid="figure-source">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-1">
            <span className="text-muted-foreground">{label}:</span>
            <span>{value}</span>
          </div>
        ))}
        {hint && <p className="text-muted-foreground">{hint}</p>}
      </HoverCardContent>
    </HoverCard>
  );
}

export function SourceLink({ sourceId, name }: { sourceId: string; name: string }) {
  if (!name) return <NoSourceBadge />;
  return <Link to={sourceLogPath(sourceId)} className="text-info hover:underline">{name}</Link>;
}

export function LockedNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

export function ReadOnlyNote({ who }: { who: string }) {
  return <p className="text-xs text-muted-foreground">Read only for your role. {who}</p>;
}
