/** Plain labels and formatters the budget governance tabs share. */

import { MASKED_FIELD } from "@/lib/restricted";
import type { BudgetLineStatus, MoveStatus, ReconciliationState, TotalChange } from "@/data/enterprise/finance";
import type { GateStatus, PoolGate } from "@/data/enterprise/programs";

/** What a CSV carries in place of a value the viewer cannot see. */
export const MASKED_CSV = MASKED_FIELD;

export const GATE_LABEL: Record<PoolGate, string> = { CFO: "CFO approval", Enterprise: "Enterprise approval" };

/*
 * The shared status each finance state borrows its colour from. Held here, not in
 * the badge components, so a timeline bar or a workflow step reads the same map as
 * the pill beside it.
 */
export const MOVE_TONE: Record<MoveStatus, string> = { "In approval": "In approval", Applied: "Completed", Rejected: "Rejected", "Changes requested": "Changes Requested" };
export const GATE_TONE: Record<GateStatus, string> = { Pending: "In approval", Approved: "Approved", Rejected: "Rejected" };
export const RECON_TONE: Record<ReconciliationState, string> = { Reconciled: "Completed", Unreconciled: "Off track", "Not run": "Planned" };
export const TOTAL_CHANGE_TONE: Record<TotalChange["status"], string> = { "In approval": "In approval", Approved: "Approved", Rejected: "Rejected", "Changes requested": "Changes Requested" };
export const LINE_TONE: Record<BudgetLineStatus, string> = { Draft: "Draft", Approved: "Approved" };

/** Percentages show one decimal place. */
export const fmtPctValue = (value: number | null): string => (value === null ? "No data" : `${value.toFixed(1)}%`);

export const fmtSignedPct = (value: number | null): string =>
  value === null ? "No plan" : `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A month label from a YYYY-MM period, without touching the clock. */
export const monthLabel = (period: string): string => MONTH_NAMES[Number(period.slice(5, 7)) - 1] ?? period;
