/**
 * The header every card on the insight pages opens with.
 *
 * This is the platform card header under the name and the `action` prop the
 * performance, board pack and graph pages already use. It draws nothing of its
 * own: the shape, the icon circle and the type size all come from
 * `platform/CardHeading`, so these pages cannot drift from the rest.
 */

import type { ComponentProps, ReactNode } from "react";

import { CardHeading as PlatformCardHeading } from "@/components/platform/CardHeading";
import { cn } from "@/lib/utils";

type PlatformProps = ComponentProps<typeof PlatformCardHeading>;

export function CardHeading({
  action,
  right,
  className,
  ...rest
}: Omit<PlatformProps, "right"> & {
  /** Right of the header: a count chip, a toggle, a picker or a link. */
  action?: ReactNode;
  /** The platform header's name for the same slot. */
  right?: ReactNode;
}) {
  return <PlatformCardHeading {...rest} right={action ?? right} className={cn("pb-2", className)} />;
}
