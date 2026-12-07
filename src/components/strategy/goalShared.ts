/** What the goal views share: how a goal's status and values are read. */

import type { GoalStatus, KpiDefinition } from "@/data/enterprise";
import { fmtCompact, fmtCurrency } from "@/lib/format";

/**
 * `Active` is the crisis word in the shared tone map, where it reads red. A
 * goal that is simply running borrows the green status and keeps its own label,
 * as an active program does.
 */
export const GOAL_TONE: Record<GoalStatus, string> = { Active: "On track", Retired: "Retired" };

export const pct1 = (value: number): string => `${value.toFixed(1)}%`;

/** A goal's value in its KPI's own format. */
export function formatKpiValue(value: number, kpi: KpiDefinition | undefined): string {
  switch (kpi?.format) {
    case "currency":
      return fmtCurrency(value);
    case "percent":
      return pct1(value);
    case "days":
      return `${Math.round(value)} days`;
    case "index":
      return value.toFixed(1);
    default:
      return fmtCompact(value);
  }
}

/**
 * STRAT-005. A goal's current value against its target, in its measure's words:
 * "Gross margin 72.1% of 72.0%", "Trade spend 22.6% of gross sales, target 20.0%",
 * and "Trial rate: 3.9% of 6.0%" for a measure with no short name.
 */
export function goalReading(
  goal: { currentValue: number; targetValue: number },
  kpi: KpiDefinition | undefined,
): string {
  const current = formatKpiValue(goal.currentValue, kpi);
  const target = formatKpiValue(goal.targetValue, kpi);
  if (kpi?.shortName && kpi.basis) return `${kpi.shortName} ${current} ${kpi.basis}, target ${target}`;
  if (kpi?.shortName) return `${kpi.shortName} ${current} of ${target}`;
  return `${kpi?.name ?? ""}: ${current} of ${target}`;
}
