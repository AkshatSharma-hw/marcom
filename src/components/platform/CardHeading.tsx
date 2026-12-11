/**
 * The header every card on the platform wears, in the CRM reference shape:
 * an icon in a tinted circle, the title beside it, one grey line under the
 * title saying what the card holds, and on the right a count chip, a toggle
 * or a link.
 *
 * It exists so the shape is drawn once. MarCom had grown seven card headers
 * (the chart card's, the list card's, two page-local "Panel"s and so on) with
 * three title sizes between them, so two cards side by side could start at
 * different heights and in different weights. They all render this now.
 *
 * The icon is taken from the title by `cardIconFor` unless the card passes its
 * own, so a subject wears the same mark on every page.
 */

import type { ReactNode } from "react";

import { CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { cardIconFor } from "./cardIcon";
import { HEADER_TITLE } from "./headerLayout";
import { IconBadge, type IconTone } from "./IconBadge";

export function CardHeading({
  title,
  beside,
  description,
  icon,
  tone = "info",
  right,
  className,
  level,
}: {
  title: ReactNode;
  /**
   * The outline level when the card sits straight under the page title, so the
   * page reads h1 then a level 2, never a skipped level (testing report R67, A11Y-023).
   */
  level?: 2;
  /** Rides on the title's own line: a status pill, a data-source label, a chip. */
  beside?: ReactNode;
  /** One grey line: what the card holds and over what window. */
  description?: ReactNode;
  /** Overrides the icon chosen from the title. Pass `null` for a header with no mark. */
  icon?: ReactNode | null;
  /** Blue unless the card is about a state; then that state's colour. */
  tone?: IconTone;
  /** Right of the header: a CountChip, a SegmentedToggle, a filter or a link. */
  right?: ReactNode;
  className?: string;
}) {
  const Auto = cardIconFor(title);
  const mark = icon === undefined ? <Auto /> : icon;
  return (
    <CardHeader
      className={cn(
        "flex flex-row flex-wrap items-start justify-between gap-x-3 gap-y-2 space-y-0 pb-3",
        className,
      )}
    >
      {/* The title block is the part that gives way: the right-hand slot keeps
          its size and drops under the title when the card is too narrow. */}
      <div className={cn("flex items-start gap-2.5", HEADER_TITLE)}>
        {mark && <IconBadge tone={tone}>{mark}</IconBadge>}
        {/* pt-0.5 sets a one-line title on the circle's centre line */}
        <div className="min-w-0 flex-1 pt-0.5">
          {beside ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <CardTitle aria-level={level}>{title}</CardTitle>
              {beside}
            </div>
          ) : (
            <CardTitle aria-level={level}>{title}</CardTitle>
          )}
          {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
        </div>
      </div>
      {right && <div className="flex max-w-full flex-wrap items-center justify-end gap-2">{right}</div>}
    </CardHeader>
  );
}
