/**
 * Named blockers inline (UI change instructions item 9).
 *
 * A bare "Blocked" badge is the least useful thing the product can say about
 * its most action-worthy state. This renders the blocker, its owner, its age
 * and its SLA state, and links straight to the approval holding it up.
 */

import { Link } from "react-router-dom";
import { AlertTriangle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { blockerSummary, type BlockerInfo } from "@/data/selectors/blockerSelectors";
import { useRestrictedRedactor } from "@/lib/useRestrictedRedactor";

interface BlockerLineProps {
  blocker: BlockerInfo | null;
  /** Renders the SLA-breach marker; defaults on. */
  showSla?: boolean;
  className?: string;
  /**
   * XC-016, WF-012 step 4. Where the line leads instead of the approval: a card that is
   * about the record (the Command center's at-risk campaigns) opens the record, which
   * every reader of the card may open, not an approval that waits on someone else.
   */
  href?: string;
}

export function BlockerLine({ blocker, showSla = true, className, href }: BlockerLineProps) {
  /* A send freeze names the crisis incident behind it ("paused by send freeze ·
     <incident title>"). The reason is assembled without knowing who is reading,
     so a Restricted incident's title is taken out here, where the reader is known. */
  const redact = useRestrictedRedactor();
  if (!blocker) return null;

  /* CONT-005: a rework line names the date it came back instead of an age. */
  const age = blocker.sinceLabel ?? (blocker.ageDays === 1 ? "1 day" : `${blocker.ageDays} days`);
  const Icon = blocker.slaBreached ? AlertTriangle : Clock;
  const summary = redact(blockerSummary(blocker));

  const body = (
    <>
      <Icon
        className={cn(
          "h-3 w-3 shrink-0",
          blocker.slaBreached ? "text-destructive" : "text-muted-foreground",
        )}
        aria-hidden="true"
      />
      {/* The reason·owner·age string ellipsises in every column that shows it,
          so it carries its own title. On the linked variant this is also the
          innermost hovered node, which is why the link's title below repeats
          the summary — otherwise the link's purpose would shadow the value. */}
      <span className="truncate" title={summary}>
        {redact(blocker.reason)}
        {blocker.ownerName && !blocker.ownerInReason && <> · {blocker.ownerName}</>} · {age}
      </span>
      {showSla && blocker.slaBreached && (
        <span className="shrink-0 font-medium text-destructive">SLA breached</span>
      )}
    </>
  );

  const classes = cn(
    "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
    className,
  );

  if (!blocker.approvalId) {
    return <span className={classes}>{body}</span>;
  }

  return (
    <Link
      to={href ?? `/approvals?focus=${blocker.approvalId}`}
      className={cn(classes, "hover:text-foreground hover:underline")}
      title={href ? `${summary} — open the record` : `${summary} — open the blocking approval`}
    >
      {body}
    </Link>
  );
}
