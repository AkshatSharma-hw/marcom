/** Small pieces every tab of the budget governance page uses. */

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { fmtMoney } from "@/data/enterprise/accounts";
import { moneyHint } from "@/data/enterprise/channels";
import {
  amountHint, fmtAmount,
  type BudgetCategory, type BudgetLineStatus, type MoveStatus, type ReconciliationState, type ReserveSpendStatus,
} from "@/data/enterprise/finance";
import type { GateStatus, PoolGate } from "@/data/enterprise/programs";
import { ENTERPRISE_CURRENCY } from "@/data/enterprise/scorecard";
import { GATE_LABEL, GATE_TONE, MOVE_TONE, RECON_TONE } from "./labels";
import { ROW_OPEN } from "./styles";

/** Global convention: the brand's reporting currency, the converted value on hover. */
export function Money({ held, currency = ENTERPRISE_CURRENCY }: { held: number; currency?: string }) {
  return <span className="tabular-nums" title={amountHint(held, currency)}>{fmtAmount(held, currency)}</span>;
}

/** A figure M5.1 already holds in the brand's currency, with the same hover. */
export function BrandCurrency({ value, currency }: { value: number; currency: string }) {
  return <span className="tabular-nums" title={moneyHint(value, currency)}>{fmtMoney(value, currency)}</span>;
}

/** Global convention: a value this viewer cannot see, with no tooltip and nothing to copy. */
export { MaskMark as Masked } from "@/components/marcomm/Masked";

export function CategoryBadge({ category }: { category: BudgetCategory | "" }) {
  if (category === "") return <StatusBadge status="Blocked">No category</StatusBadge>;
  return <Badge variant="outline" className="font-normal">{category}</Badge>;
}

/* An unapproved line waits on a person only once it can be approved, so a draft stays grey. */
export function LineStatusBadge({ status }: { status: BudgetLineStatus }) {
  return <StatusBadge status={status} />;
}

export function MoveStatusBadge({ status }: { status: MoveStatus }) {
  return <StatusBadge status={MOVE_TONE[status]}>{status}</StatusBadge>;
}

export function GateBadge({ gate, status }: { gate: PoolGate; status: GateStatus }) {
  return <StatusBadge status={GATE_TONE[status]}>{`${GATE_LABEL[gate]}: ${status.toLowerCase()}`}</StatusBadge>;
}

export function ReconciliationBadge({ state }: { state: ReconciliationState }) {
  return <StatusBadge status={RECON_TONE[state]}>{state}</StatusBadge>;
}

const SPEND_TONE: Record<ReserveSpendStatus, string> = { Posted: "Completed", Blocked: "Blocked", Recoded: "Completed" };

export function SpendStatusBadge({ status }: { status: ReserveSpendStatus }) {
  return <StatusBadge status={SPEND_TONE[status]}>{status}</StatusBadge>;
}

/** The chevron that ends a grid row and opens the record's read-only detail. */
export function OpenRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} className={ROW_OPEN} onClick={onClick}>
      <ChevronRight className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/** One labelled field in a detail sheet's grid. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}

/** A titled block in a detail sheet, with an optional chip on the right. */
export function DetailSection({ title, chip, children }: { title: string; chip?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {chip}
      </div>
      {children}
    </section>
  );
}
