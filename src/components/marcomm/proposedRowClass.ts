/**
 * Proposed-vs-authored signalling (UI change instructions item 1): the row half.
 * OriginChip marks the record; this gives the row its accent. Kept apart from the
 * component so OriginChip.tsx only exports components.
 */

import type { OriginInfo } from "@/data/selectors/originSelectors";

/**
 * Row styling for an agent-proposed record awaiting review.
 *
 * The left border style is set with an arbitrary property rather than
 * `border-dashed`: that utility sets the style on all four sides, which would
 * turn a table row's own bottom border dashed too. `border-l-dashed` is not a
 * Tailwind utility at all and silently produced a solid border.
 */
export function proposedRowClass(origin: OriginInfo["origin"]): string {
  return origin === "agent"
    ? "border-l-[3px] border-l-primary [border-left-style:dashed] bg-primary/[0.03]"
    : "";
}
