/**
 * A card header in the platform shape: the title, one grey line saying what
 * the card holds, and on the right a count chip, a view toggle or a link.
 *
 * The description is required. A card whose contents need no explaining is
 * rare, and a header that sometimes has the line and sometimes does not makes
 * a column of cards start at different heights.
 */

import type { ReactNode } from "react";

import { CardHeading } from "@/components/platform/CardHeading";
import type { IconTone } from "@/components/platform/IconBadge";

export function CardHead({
  title,
  description,
  icon,
  tone,
  children,
}: {
  title: ReactNode;
  description: ReactNode;
  /** The mark in the header circle. Chosen from the title when left out. */
  icon?: ReactNode;
  tone?: IconTone;
  /** Right of the header: a CountChip, a SegmentedToggle or a link. */
  children?: ReactNode;
}) {
  return <CardHeading title={title} description={description} icon={icon} tone={tone} right={children} className="pb-2" />;
}
