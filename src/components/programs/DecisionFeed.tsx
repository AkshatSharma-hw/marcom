/**
 * Decisions as an activity feed: the date on the left, a dot in the colour of
 * the follow-up, the decision in bold and its reason in grey, newest first.
 *
 * The grid on the history tab is where a decision is searched, sorted and
 * exported. This is the same records read as a story of what was decided and
 * what is still owed, so it carries no actions of its own.
 */

import { CountChip } from "@/components/platform/CountChip";
import type { ProgramDecision } from "@/data/enterprise/loop";
import { followUpState, type FollowUpState } from "@/data/enterprise/programs";
import { fmtDateShort } from "@/lib/format";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { DecisionBadge, FollowUpBadge } from "./shared";
import type { ProgramsEnv } from "./useProgramsEnv";

/* Late waits on a person, so it is amber here as it is on the badge. */
const DOT: Record<FollowUpState, string> = {
  Overdue: "bg-warning",
  "Outcome recorded": "bg-success",
  "Awaiting review": "bg-muted-foreground/40",
};

export function DecisionFeed(props: {
  env: Pick<ProgramsEnv, "programName" | "personName">;
  decisions: readonly ProgramDecision[];
  /** Left out inside one program's own panel, where the name would repeat on every line. */
  showProgram?: boolean;
  /** Newest first, cut to this many. */
  limit?: number;
  emptyText?: string;
}) {
  const { env, decisions, showProgram = true, limit, emptyText = "No decision has been recorded yet." } = props;
  const newestFirst = [...decisions].sort((a, b) => b.decidedOn.localeCompare(a.decidedOn, DEFAULT_LOCALE));
  const shown = limit === undefined ? newestFirst : newestFirst.slice(0, limit);

  if (newestFirst.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-6 text-center text-xs text-muted-foreground">{emptyText}</p>
    );
  }

  return (
    <div className="space-y-2" data-testid="decision-feed">
      <ol className="space-y-0">
        {shown.map((decision, index) => {
          const state = followUpState(decision);
          return (
            <li key={decision.id} className="grid grid-cols-[4rem_0.75rem_minmax(0,1fr)] gap-x-3">
              <time dateTime={decision.decidedOn} className="pt-0.5 text-right text-xs tabular-nums text-muted-foreground">
                {fmtDateShort(decision.decidedOn)}
              </time>
              <span className="relative flex justify-center" aria-hidden="true">
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", DOT[state])} />
                {index < shown.length - 1 && <span className="absolute bottom-0 top-4 w-px bg-border" />}
              </span>
              <div className="min-w-0 pb-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <DecisionBadge decision={decision.decision} />
                  {showProgram && <span className="font-medium">{env.programName(decision.programId)}</span>}
                  <span className="font-mono text-xs text-muted-foreground">{decision.id}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{decision.reason}</p>
                {decision.outcome && <p className="mt-1 text-xs">Outcome at the review: {decision.outcome}</p>}
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <FollowUpBadge state={state} />
                  <span>
                    {env.personName(decision.ownerStakeholderId)} · follow-up due {fmtDateShort(decision.nextReviewDate)}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {shown.length < newestFirst.length && (
        <p className="text-xs text-muted-foreground tabular-nums">
          Showing {shown.length} of {newestFirst.length}, newest first
        </p>
      )}
    </div>
  );
}

/** The chip a feed's card header carries: how much of the history the feed shows. */
export function FeedCount({ total, limit }: { total: number; limit?: number }) {
  const shown = limit === undefined ? total : Math.min(total, limit);
  return <CountChip>{shown < total ? `Latest ${shown} of ${total}` : `${total} recorded`}</CountChip>;
}
