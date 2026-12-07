/**
 * The wrapper every chart on the platform sits in.
 *
 * The guidelines ask each chart for three things a bare canvas does not carry:
 * a title, a one-line description of what the figures are measured over, and a
 * legend. The window belongs in the description or in a chip ("TTM", "T30D",
 * "next 3 months") because a chart without its window invites the reader to
 * assume it is current, which is how a quarter-old number ends up in a board
 * pack.
 */

import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";

import { CardHeading } from "./CardHeading";
import { CHART_FALLBACK_ICON, cardIconFor } from "./cardIcon";
import type { IconTone } from "./IconBadge";

export interface ChartLegendItem {
  label: string;
  /** Any CSS colour; chart series pass their palette token. */
  colour: string;
  /** Optional value or share shown after the label. */
  value?: ReactNode;
  /**
   * Draws the swatch as a dashed line instead of a dot, for a target or a
   * comparison series that the chart itself draws dashed. The legend then says
   * which line is which without the label having to spell out "dashed".
   */
  dashed?: boolean;
}

/** A list icon on a chart card would mislead: the fallback here is a chart. */
function chartIcon(title: ReactNode): ReactNode {
  const Auto = cardIconFor(title);
  const Icon = Auto === cardIconFor(null) ? CHART_FALLBACK_ICON : Auto;
  return <Icon />;
}

export function ChartCard({
  title,
  basis,
  icon,
  tone,
  action,
  legend,
  footnote,
  children,
  className,
}: {
  title: ReactNode;
  /** What the chart measures and over what window. */
  basis?: ReactNode;
  /** The mark in the header circle. Chosen from the title when left out. */
  icon?: ReactNode;
  /** Blue unless the chart is about a state. */
  tone?: IconTone;
  /** Right of the header: a toggle, a filter or a "View all" link. */
  action?: ReactNode;
  legend?: readonly ChartLegendItem[];
  /** A closing line under the chart, e.g. what clicking a bar opens. */
  footnote?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeading title={title} description={basis} icon={icon ?? chartIcon(title)} tone={tone} right={action} />
      <CardContent className="pt-0">
        {children}
        {legend && legend.length > 0 && (
          <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5">
            {legend.map((item) => (
              <li key={item.label} className="flex items-center gap-1.5 text-xs">
                {item.dashed ? (
                  <span
                    className="w-4 shrink-0 border-t-2 border-dashed"
                    style={{ borderColor: item.colour }}
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: item.colour }}
                    aria-hidden="true"
                  />
                )}
                <span className="text-muted-foreground">{item.label}</span>
                {item.value !== undefined && (
                  <span className="tabular-nums">{item.value}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {footnote && (
          <p className="mt-2.5 text-[11px] text-muted-foreground">{footnote}</p>
        )}
      </CardContent>
    </Card>
  );
}
