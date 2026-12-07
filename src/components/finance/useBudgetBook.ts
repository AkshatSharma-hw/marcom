/**
 * XC-007. The one budget book, as the signed-in person may see it: the same finance
 * collections /finance reads (lines, moves, allocations, total changes), so a move applied
 * there reads on /budget, the Command center and the Scorecard at once. The rules are in
 * src/data/enterprise/budgetBook.ts.
 */

import { useMemo } from "react";

import { getEnterpriseDB } from "@/data/enterprise";
import { budgetBook, type BookScope } from "@/data/enterprise/budgetBook";
import {
  FINANCE_COLLECTIONS, getFinanceSeed, liveLines, planningRevenue, standingPct, totalFromPct,
  type BrandAllocation, type BudgetLine, type BudgetMove, type TotalChange,
} from "@/data/enterprise/finance";
import { getPlanningSeed, type PlanLine } from "@/data/enterprise/planning";
import type { CascadeOverride } from "@/data/enterprise/types";
import { getSeedDB } from "@/data/seed";
import type { Budget } from "@/data/types";
import { useAccessView, useHeldCollection, useHeldSeed } from "@/data/useLiveDB";

const NO_OVERRIDES: CascadeOverride[] = [];

export function useBudgetBook() {
  const seed = getFinanceSeed();
  const planning = getPlanningSeed();
  const stored = useHeldCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, seed.lines).records;
  const moves = useHeldCollection<BudgetMove>(FINANCE_COLLECTIONS.moves, seed.moves).records;
  const allocations = useHeldCollection<BrandAllocation>(FINANCE_COLLECTIONS.allocations, seed.allocations).records;
  const totalChanges = useHeldCollection<TotalChange>(FINANCE_COLLECTIONS.totalChanges, seed.totalChanges).records;
  const planLines = useHeldCollection<PlanLine>("planning.planLines", planning.planLines).records;
  const overrides = useHeldCollection<CascadeOverride>("strategy.cascadeOverrides", NO_OVERRIDES).records;
  const budgets = useHeldCollection<Budget>("budgets", getSeedDB().budgets);
  const edb = useHeldSeed(getEnterpriseDB());
  const view = useAccessView();

  /* The /finance total: the standing share of planning revenue (useFinanceEnv). */
  const total = useMemo(
    () => totalFromPct(planningRevenue(edb.cascadeNodes, new Map(overrides.map((o) => [o.id, o.target]))), standingPct(totalChanges)),
    [edb.cascadeNodes, overrides, totalChanges],
  );

  const book = useMemo(
    () =>
      budgetBook({
        lines: liveLines(stored, planLines),
        moves,
        commitments: planning.commitments,
        total,
        budgets: budgets.records,
      }),
    [stored, planLines, moves, planning.commitments, total, budgets.records],
  );

  /* A person held to part of the company reads their lines, not the company total. */
  const limits = useMemo<Pick<BookScope, "limited" | "regionLimited">>(
    () => ({ limited: view.restricted, regionLimited: view.restricted && view.regionIds !== null }),
    [view.restricted, view.regionIds],
  );

  return {
    book, allocations, moves, budgets, limits,
    /* The regions a region-held person reads, to name their scope. Null for everyone else. */
    heldRegionIds: view.restricted ? view.regionIds : null,
    fiscalYear: seed.totalChanges[0]?.fiscalYear ?? "",
  };
}

export type BudgetBookEnv = ReturnType<typeof useBudgetBook>;
