/**
 * The heading that opens a band of cards inside a page.
 *
 * Platform shape: an icon in a small tinted circle, a medium-weight title a
 * step larger than a card's, and an optional summary pushed to the right
 * ("6 open leads · 7 open deals"). The summary is the band's own total, so a
 * reader can take the section in without reading the cards under it.
 *
 * The circle is blue unless the band is about a state. `neutral` is still
 * grey, for a band whose status is inert.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { cardIconFor } from "./cardIcon";
import { IconBadge, type IconTone } from "./IconBadge";

export type SectionTone = IconTone;

export function SectionHeading({
  icon,
  title,
  summary,
  action,
  tone = "info",
  className,
}: {
  /** Chosen from the title when left out. Pass `null` for a heading with no mark. */
  icon?: ReactNode | null;
  title: ReactNode;
  /** Right-aligned total for the band, e.g. "13 open records · $71.23M pipeline". */
  summary?: ReactNode;
  /** A control that belongs to the band: a view toggle, a filter, a link. Sits after the summary. */
  action?: ReactNode;
  tone?: SectionTone;
  className?: string;
}) {
  const Auto = cardIconFor(title);
  const mark = icon === undefined ? <Auto /> : icon;
  return (
    // pt-2 on top of the page's own gap: a band of cards reads as a band when
    // there is more air above its heading than between the cards under it.
    <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 pt-2", className)}>
      <div className="flex items-center gap-2.5">
        {mark && <IconBadge tone={tone}>{mark}</IconBadge>}
        <h2 className="text-base font-medium">{title}</h2>
      </div>
      {(summary || action) && (
        <div className="flex max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
          {summary && (
            <span className="text-xs text-muted-foreground tabular-nums">{summary}</span>
          )}
          {action}
        </div>
      )}
    </div>
  );
}
