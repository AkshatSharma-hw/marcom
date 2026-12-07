/**
 * Shared chart palette for recharts marks.
 *
 * The platform reference screens draw data in colour and keep near-black for
 * actions and selection: a chart's main series is blue, and further series
 * follow one fixed order so a category keeps its colour across the charts on a
 * page.
 */

/**
 * Categorical series, in the platform's fixed order: blue, green, amber, red,
 * purple, teal, pink. Take them from the front and never cycle past the end:
 * an eighth series folds into "Other" in CHART_MUTED, which is the grey the
 * guidelines end their list with.
 *
 * SINGLE SANCTIONED EXCEPTION: recharts SVG fills need literal colour values,
 * so these hex literals are centralised here and ONLY here. Chart code imports
 * CHART_SERIES rather than writing a colour.
 *
 * The steps are chosen, not just the hues. Checked on the white card surface:
 * every adjacent pair stays apart for red-green and blue-yellow colour
 * blindness (worst pair 8.9, target 8) and in normal vision (worst 19.8,
 * floor 15). Green, amber and pink sit under 3:1 against white, so a chart
 * never relies on them alone: ChartCard draws a labelled legend and every
 * chart has a tooltip. Teal is the darker 008a7c because the usual teal-500
 * reads the same as the pink beside it to a red-blind viewer.
 *
 * The green, amber and red here are lighter steps than the status tokens
 * below on purpose. A category that happens to land on red must not read as
 * "Blocked"; the status colours are the dark ones the pills use.
 */
export const CHART_SERIES: string[] = [
  "#3b82f6", // blue
  "#10b981", // green
  "#f59e0b", // amber
  "#ef4444", // red
  "#8b5cf6", // purple
  "#008a7c", // teal
  "#f472b6", // pink
];

/** The main series of a chart with one measure: the platform blue. */
export const CHART_PRIMARY = CHART_SERIES[0];

/** A comparison, plan or "Other" series that should recede behind the measure. */
export const CHART_MUTED = "hsl(var(--muted-foreground))";

/**
 * A total or "all" line drawn over coloured series, in the text colour so it
 * reads as the sum of the others rather than as one more category.
 */
export const CHART_INK = "hsl(var(--foreground))";

/**
 * Status colours for chart marks that carry a status (a "Blocked" segment, an
 * "On track" bar). Theme tokens, so they match the status pills beside the
 * chart and follow dark mode. A status must never borrow an accent series
 * colour: amber for "Blocked" would contradict the red pill in the same card.
 */
export const CHART_SUCCESS = "hsl(var(--success))";
export const CHART_WARNING = "hsl(var(--warning))";
export const CHART_DESTRUCTIVE = "hsl(var(--destructive))";
