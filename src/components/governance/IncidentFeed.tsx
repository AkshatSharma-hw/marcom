/**
 * An incident's history as an activity feed: time on the left, a coloured dot,
 * a bold line saying what happened and a grey line of detail, newest first.
 *
 * It draws the entries it is given. The page builds them from the audit trail
 * and only hands them over for an incident the viewer may read.
 */

import { CountChip } from "@/components/platform/CountChip";
import { cn } from "@/lib/utils";

type FeedTone = "info" | "success" | "warning" | "destructive";

export interface FeedEntry {
  id: string;
  /** Already formatted by the page. */
  time: string;
  /** The audit action code, e.g. "crisis.declared". */
  action: string;
  /** XC-012: the bold line, when the page has a better one than the action code's last word. */
  title?: string;
  actor: string;
  detail: string;
}

const dotStyles: Record<FeedTone, string> = {
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

/**
 * "crisis.war_room_assembled" reads as "War room assembled". The audit action is
 * a code written for machines; the feed's bold line is for a person.
 */
function actionTitle(action: string): string {
  const words = (action.split(".").pop() ?? action).replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : action;
}

/** Red for the declaration or a breach, amber where a person had to act, green for a clearance. */
function actionTone(action: string): FeedTone {
  if (/declar|breach|escalat|delete/i.test(action)) return "destructive";
  if (/approved|resolved|restored|published|closed/i.test(action)) return "success";
  if (/paus|frozen|freez|draft|request|assembl/i.test(action)) return "warning";
  return "info";
}

export function IncidentFeed({ entries, label }: { entries: readonly FeedEntry[]; label: string }) {
  return (
    <ol aria-label={label} className="mt-3" data-testid="incident-feed">
      {entries.map((entry, index) => {
        const last = index === entries.length - 1;
        return (
          <li key={entry.id} className="grid grid-cols-[5.5rem_0.75rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[8.5rem_0.75rem_minmax(0,1fr)]">
            <div className="pt-0.5 text-right text-[11px] tabular-nums text-muted-foreground">{entry.time}</div>
            <div className="relative flex justify-center">
              {!last && <span aria-hidden="true" className="absolute bottom-0 top-3 w-px bg-border" />}
              <span aria-hidden="true" className={cn("relative mt-1.5 h-2 w-2 shrink-0 rounded-full ring-2 ring-card", dotStyles[actionTone(entry.action)])} />
            </div>
            <div className={cn("min-w-0", !last && "pb-4")}>
              <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
                <span className="font-medium">{entry.title ?? actionTitle(entry.action)}</span>
                {index === 0 && entries.length > 1 && <CountChip>Latest</CountChip>}
                <span className="text-xs text-muted-foreground">· {entry.actor}</span>
                {/* The audit code itself, so an entry can be matched to the Audit trail tab. */}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground">{entry.action}</code>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{entry.detail}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
