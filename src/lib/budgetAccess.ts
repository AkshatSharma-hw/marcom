/**
 * XC-019 and SCORE-003. The one rule for a budget figure, on every page and in every
 * export: Campaigns, Planning, Performance, Execution, Scorecard, AdTech, Channels,
 * Learning. It sits here, with no data imports, because the data modules that mask money
 * (aiContext, scorecard, execution, learning) import one another.
 */
import { BUDGET_VIEW_ROLES } from "@/lib/orgRoles";
import { canSeeNav, type AppRole } from "@/lib/rbac";

/** Who reads budget actuals and committed spend, each for their own lines. */
export const BUDGET_LINE_ROLES: readonly AppRole[] = [
  ...new Set<AppRole>([
    "CMO",
    "Campaign Manager",
    "Executive",
    "Platform Admin",
    "Brand Manager",
    ...(BUDGET_VIEW_ROLES as readonly AppRole[]),
  ]),
];

/**
 * An agency never sees the client's budget or commercial results. Otherwise a role sees
 * budgets if it holds the budget field or the budget module (the two lists agree but for
 * the Finance Analyst, who owns the money and so sees it). Which lines a role sees is its
 * scope's business: this rule is only whether a figure in scope is shown.
 */
export function canSeeBudgetLine(role: AppRole): boolean {
  if (role === "Agency User") return false;
  return BUDGET_LINE_ROLES.includes(role) || canSeeNav(role, "budget");
}

/**
 * ADT-006 and PERF-002. Media money: a media line's budget, its daily cap and the spend
 * delivered on it. The roles that read budgets read it, and so do the two whose job is
 * that money: the Media Buyer, for the lines it runs (its scope gives it only those), and
 * the Performance Marketing Analyst, who reads spend to compute every ratio (view only).
 * **Assumption** from the fix list. A campaign's or a plan's total budget is not media
 * money: it stays with `canSeeBudgetLine`, so both still read the mask on Campaigns.
 */
export const MEDIA_MONEY_ROLES: readonly AppRole[] = ["Media Buyer", "Performance Marketing Analyst"];

export function canSeeMediaMoney(role: AppRole): boolean {
  return canSeeBudgetLine(role) || MEDIA_MONEY_ROLES.includes(role);
}
