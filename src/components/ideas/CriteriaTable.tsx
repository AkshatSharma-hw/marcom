/**
 * The rubric breakdown for one idea: each criterion's weight, what the idea
 * earned against it and the input that decided it, then the composite.
 *
 * It was written inside the Ideation hub, for the score popover and the capture
 * dialog. It lives here so the idea's own page can show the same breakdown from
 * the same markup, and the two can never describe one score in two ways.
 */

import { IDEA_CRITERIA, scoreIdea, type ScorableIdea } from "@/lib/ideaScoring";

/** One criterion row: what it is worth, what this idea earned, and off what. */
export function CriteriaTable({ idea }: { idea: ScorableIdea }) {
  const score = scoreIdea(idea);
  return (
    <div className="space-y-2">
      {score.criteria.map((c) => (
        <div key={c.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            {/* The rationale lives in the title attribute rather than on the
                row: five criteria each with a sentence of justification would
                bury the numbers the popover exists to show. */}
            <span
              className="text-xs font-medium"
              title={IDEA_CRITERIA.find((d) => d.key === c.key)?.rationale}
            >
              {c.label}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              <span className="font-medium text-foreground">
                {c.points.toFixed(1)}
              </span>
              {" / "}
              {c.weight}
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-info"
              style={{ width: `${Math.round(c.ratio * 100)}%` }}
            />
          </div>
          <div className="text-[11px] leading-tight text-muted-foreground">
            {c.detail}
          </div>
        </div>
      ))}
      <div className="flex items-baseline justify-between border-t pt-2 text-xs font-medium">
        <span>Rubric composite</span>
        <span className="tabular-nums">{score.total} / 100</span>
      </div>
    </div>
  );
}
