/**
 * WF-007 (APPR-004, PLAN-008). The store budget lines on /budget: what each store account
 * has, what its Store Marketing Manager has cleared against it, and what is left. The same
 * rule decides Approve on Approvals, so the two pages cannot disagree.
 */

import { Store } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { CardHeading } from "@/components/platform/CardHeading";
import { CountChip } from "@/components/platform/CountChip";
import { Card, CardContent } from "@/components/ui/card";
import { getEnterpriseDB } from "@/data/enterprise";
import type { PlanRequest } from "@/data/enterprise/planning";
import { STORE_BUDGET_COLLECTION, storeBudgetSeed, type StoreBudget } from "@/data/enterprise/storeBudget";
import { storeBudgetLines } from "@/data/enterprise/storePromotion";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { HELD_CURRENCY, fmtMoneyIn } from "@/lib/money";
import { useRole } from "@/lib/rbac";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

const money = (held: number) => fmtMoneyIn(held, HELD_CURRENCY);

function standing(r: PlanRequest): string {
  if (r.status === "Approved") return "In the annual plan";
  if (r.leadReview?.state === "Waiting" && r.leadReview.clearedBy) return "Cleared, with the Trade Events Manager";
  return "Cleared, waiting on CMO";
}

export function StoreBudgetCard() {
  const db = useLiveDB();
  const { role, userId } = useRole();
  const budgets = useHeldCollection<StoreBudget>(STORE_BUDGET_COLLECTION, storeBudgetSeed());
  const requests = useHeldCollection<PlanRequest>("intakeRequests", getEnterpriseDB().intakeRequests);
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const lines = storeBudgetLines(me, budgets.records, requests.records);
  if (lines.length === 0) return null;

  return (
    <Card data-testid="store-budget-card">
      <CardHeading
        icon={<Store />}
        title="Store promotion budgets"
        description="Each store account's budget, less what its Store Marketing Manager has cleared. A request above what is left cannot be cleared at store level."
        right={<CountChip>{lines.length} {lines.length === 1 ? "store" : "stores"}</CountChip>}
        className="pb-2"
      />
      <CardContent className="space-y-4">
        {lines.map((line) => (
          <div key={line.budget.id} className="space-y-2" data-testid="store-budget-line" data-row-id={line.budget.id}>
            <p className="text-sm font-medium">
              {line.store} store promotions {line.budget.fiscalYear}: {money(line.budget.amount)} proposed · {money(line.cleared)} cleared ·{" "}
              <span className={line.remaining < 0 ? "text-destructive" : undefined}>{money(line.remaining)} remaining</span>
            </p>
            <p className="text-xs text-muted-foreground">{line.budget.basis}</p>
            {line.charged.length + line.waiting.length > 0 && (
              <ul className="divide-y text-sm">
                {line.charged.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">{r.name} <span className="text-xs text-muted-foreground">{r.id}</span></span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status={r.status === "Approved" ? "Approved" : "Requested"}>{standing(r)}</StatusBadge>
                      <span className="tabular-nums">{money(r.requestedBudget)}</span>
                    </span>
                  </li>
                ))}
                {line.waiting.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-muted-foreground">
                    <span className="min-w-0 truncate">{r.name} <span className="text-xs">{r.id}</span></span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status="Draft">Waiting on the store, not yet charged</StatusBadge>
                      <span className="tabular-nums">{money(r.requestedBudget)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
