/** SC-14. The enterprise allocates the total to brands. Budgets read per brand and product. */

import { HELD_CURRENCY } from "@/lib/money";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Building2 } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { CountChip } from "@/components/platform/CountChip";
import { SectionHeading } from "@/components/platform/SectionHeading";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { businessModelOf } from "@/data/enterprise";
import {
  allocationPatches, amountIn, basisSummary, brandRevenue, hasErrors, productRollup, unassignedPool, validateAllocationDraft,
  type BrandPosition, type DraftErrors, type ProductRollupRow,
} from "@/data/enterprise/finance";
import { poolBalances, poolTotals } from "@/data/enterprise/programs";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { plural } from "@/lib/format";
import { Masked, Money } from "./shared";
import { CARD_HEAD } from "./styles";
import type { FinanceEnv } from "./useFinanceEnv";

function AllocationDialog({ env, onClose }: { env: FinanceEnv; onClose: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(env.positions.map((p) => [p.brandId, String(Math.round(amountIn(p.allocated, env.currencyOfBrand(p.brandId))))])),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const context = {
    total: env.total,
    positions: env.positions,
    allocations: env.allocations.records,
    currencyOf: env.currencyOfBrand,
  };

  const save = () => {
    const found = validateAllocationDraft(draft, context);
    setErrors(found);
    if (hasErrors(found) || !env.canSetAllocations) return;
    for (const { brandId, amount } of allocationPatches(draft, context)) {
      env.allocations.updateIn(`ALL-${brandId}`, { amount, setByStakeholderId: env.actorId, setOn: TODAY });
    }
    toast.success("Allocations saved");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Allocate the total to brands</DialogTitle>
          <DialogDescription>A brand cannot fall below what its approved lines hold. Anything not allocated stays with the enterprise.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          {env.positions.map(({ brandId }) => (
            <Field key={brandId} id={`alloc-${brandId}`} label={`${env.brandName(brandId)} (${env.currencyOfBrand(brandId)})`} error={errors[brandId]}>
              <Input id={`alloc-${brandId}`} inputMode="decimal" value={draft[brandId] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [brandId]: e.target.value }))} />
            </Field>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save allocations</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AllocationPanel({ env }: { env: FinanceEnv }) {
  const [open, setOpen] = useState(false);
  const rows = env.positions
    .filter((p) => env.scopedBrands.includes(p.brandId))
    .map((p) => ({ id: p.brandId, ...p }));
  const inBrand = (row: BrandPosition) => env.currencyOfBrand(row.brandId);
  const basis = (row: BrandPosition) =>
    basisSummary(
      businessModelOf(row.brandId, env.edb),
      row.allocated,
      brandRevenue(row.brandId, env.edb.cascadeNodes, env.overrideMap),
      env.lines.filter((l) => l.brandId === row.brandId),
      env.allMoves,
    );
  /* FIN-005: what is available, of what stops released, as Program review > Reallocation reads them. */
  const pool = poolTotals(poolBalances(env.pool.records));
  const products = productRollup(env.scopedLines, env.allMoves);

  const columns: Column<(typeof rows)[number]>[] = [
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => <span className="font-medium">{env.brandName(r.brandId)}</span> },
    { key: "basis", label: "Budget basis", csv: basis, cell: (r) => <span className="text-xs">{basis(r)}</span> },
    { key: "allocated", label: "Allocated", right: true, money: HELD_CURRENCY, sort: (r) => r.allocated, csv: (r) => r.allocated, cell: (r) => <Money held={r.allocated} currency={inBrand(r)} /> },
    { key: "approved", label: "Approved lines", right: true, money: HELD_CURRENCY, sort: (r) => r.approved, csv: (r) => r.approved, cell: (r) => <Money held={r.approved} currency={inBrand(r)} /> },
    { key: "draft", label: "Draft lines", right: true, money: HELD_CURRENCY, sort: (r) => r.draft, csv: (r) => r.draft, cell: (r) => <Money held={r.draft} currency={inBrand(r)} /> },
    { key: "headroom", label: "Headroom", right: true, money: HELD_CURRENCY, sort: (r) => r.headroom, csv: (r) => r.headroom, cell: (r) => <Money held={r.headroom} currency={inBrand(r)} /> },
  ];
  const productColumns: Column<ProductRollupRow>[] = [
    { key: "brand", label: "Brand", sort: (r) => env.brandName(r.brandId), csv: (r) => env.brandName(r.brandId), cell: (r) => env.brandName(r.brandId) },
    { key: "product", label: "Product", sort: (r) => env.productName(r.productId), csv: (r) => env.productName(r.productId), cell: (r) => env.productName(r.productId) },
    { key: "lines", label: "Lines", right: true, sort: (r) => r.lines, csv: (r) => r.lines, cell: (r) => r.lines },
    { key: "budget", label: "Budget", right: true, money: HELD_CURRENCY, sort: (r) => r.budget, csv: (r) => r.budget, cell: (r) => <Money held={r.budget} currency={env.currencyOfBrand(r.brandId)} /> },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeading
          title="Allocation to brands"
          description="What the enterprise has given each brand, against its approved and draft lines. Headroom is what a brand can still approve."
          right={
            <>
              <div className="flex shrink-0 items-center gap-2">
                <CountChip>{plural(rows.length, "brand")}</CountChip>
                {env.canSetAllocations && <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Set allocations</Button>}
              </div>
            </>
          }
          className="pb-2"
        />
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2" data-testid="enterprise-pool">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Held by the enterprise</div>
              <div className="text-sm font-medium">{env.seesEnterprise ? <Money held={unassignedPool(env.total, env.allocations.records)} /> : <Masked />}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Available in the pool</div>
              <div className="text-sm font-medium" data-testid="pool-available">
                {env.seesEnterprise
                  ? <><Money held={pool.available} /> <span className="font-normal text-muted-foreground">(of <Money held={pool.released} /> released by stopped programs and cancelled campaigns)</span></>
                  : <Masked />}{" "}
                <Link to="/programs?tab=reallocation" className="rounded-sm text-xs font-normal text-info underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Open the pool</Link>
              </div>
            </div>
          </div>
          <DataList
            id="finance-allocations"
            rows={rows}
            columns={columns}
            text={(r) => env.brandName(r.brandId)}
            empty={<EmptyState icon={Building2} title="No brands in this scope" hint="Allocations show what the enterprise has given each brand." />}
          />
        </CardContent>
      </Card>
      <div className="space-y-2">
        <SectionHeading icon={<Building2 />} title="Budgets by brand and product" summary={`${plural(products.length, "row")} from ${plural(env.scopedLines.length, "budget line")}`} />
        <DataList
          id="finance-products"
          rows={products}
          columns={productColumns}
          text={(r) => `${env.brandName(r.brandId)} ${env.productName(r.productId)}`}
          empty={<EmptyState icon={Building2} title="No budgets in this scope" hint="This list adds up budget lines by brand and product." />}
        />
      </div>
      {open && <AllocationDialog env={env} onClose={() => setOpen(false)} />}
    </div>
  );
}
