/**
 * The shared look of a recharts chart, read from the CRM reference screens.
 *
 * Each chart file used to carry its own grid, axis and tooltip styling, and
 * they had drifted: four different grid treatments, bar corners of 2 and 4
 * pixels, a value printed on some bars and not on others. A chart imports
 * these instead of writing its own, so every chart on every page is drawn the
 * same way:
 *
 *   - light horizontal rules only, no dashes, behind the marks;
 *   - small grey axis labels, no axis lines or tick marks;
 *   - bars with a 6px rounded data end, anchored square on the baseline;
 *   - the value printed at the end of the bar, so the chart reads without
 *     hovering, in the text colour and never in the series colour.
 */

import { CHART_MUTED } from "@/lib/chartPalette";

/** Grid rules: spread onto <CartesianGrid vertical={false} {...CHART_GRID} />. */
export const CHART_GRID = { stroke: "hsl(var(--border))", strokeOpacity: 0.8 } as const;

/** Axis tick text: <XAxis tick={AXIS_TICK} axisLine={false} tickLine={false} />. */
export const AXIS_TICK = { fill: CHART_MUTED, fontSize: 11 } as const;

/** Tooltip surface, matching a card. */
export const CHART_TOOLTIP_STYLE = {
  backgroundColor: "hsl(var(--popover))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontSize: 12,
  color: "hsl(var(--popover-foreground))",
  boxShadow: "0 4px 12px rgb(0 0 0 / 0.06)",
} as const;

/** A vertical bar: rounded on top, square on the baseline. */
export const BAR_RADIUS_UP: [number, number, number, number] = [6, 6, 0, 0];
/** A horizontal bar: rounded at the data end, square on the axis. */
export const BAR_RADIUS_ACROSS: [number, number, number, number] = [0, 6, 6, 0];

/** The value printed at a bar's end: <LabelList position="top" {...BAR_LABEL} />. */
export const BAR_LABEL = {
  fill: "hsl(var(--foreground))",
  fontSize: 11,
  fontWeight: 500,
} as const;
