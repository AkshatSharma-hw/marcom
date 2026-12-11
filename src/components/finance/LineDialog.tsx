/** FR-X8.01. Add a budget line, or finish a draft. A draft may save without a category. */

import { shownCurrency } from "@/lib/money";
import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { selectableChannels } from "@/data/enterprise/channelCreative";
import {
  ALL_REGIONS, BUDGET_CATEGORIES, draftFromLine, emptyLineDraft, financeModel, hasErrors, lineEditProblem, lineFromDraft, nextFinanceId,
  validateLineDraft,
  type BudgetCategory, type BudgetLine, type DraftErrors, type LineDraft,
} from "@/data/enterprise/finance";
import { businessModelOf } from "@/data/enterprise";
import type { FinanceEnv } from "./useFinanceEnv";

const NONE = "none";

export function LineDialog({ env, line, onClose }: { env: FinanceEnv; line?: BudgetLine; onClose: () => void }) {
  const fixedBrand = env.scope.brandId ?? "";
  const [draft, setDraft] = useState<LineDraft>(() =>
    line ? draftFromLine(line, env.currencyOfBrand(line.brandId)) : emptyLineDraft(env.actorId, fixedBrand),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<LineDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const fromPlan = line?.source === "Plan";
  const fromReserve = line?.source === "Reserve";
  const brands = env.db.brands.filter((b) => env.visibleBrands.includes(b.id) && env.canEditLine(b.id));
  const model = draft.brandId ? businessModelOf(draft.brandId, env.edb) : "mixed";
  const currency = draft.brandId ? env.currencyOfBrand(draft.brandId) : env.scopeCurrency;

  const save = () => {
    const found = validateLineDraft(draft, { lines: env.lines, id: line?.id });
    if (!env.canEditLine(draft.brandId)) found.brandId = "You hold no budget rights on this brand.";
    const id = line?.id ?? nextFinanceId("BGL", env.storedLines.records);
    const built = lineFromDraft(draft, id, model, currency, line);
    /* An amount left as it was shown keeps the held figure, so a save that changes no money changes none. */
    const record = line && draft.amount === draftFromLine(line, env.currencyOfBrand(line.brandId)).amount ? { ...built, amount: line.amount } : built;
    /* Report R01: an approved line's money goes back through approval as a move, not an edit. */
    const reapproval = found.amount ? null : lineEditProblem(line, record);
    if (reapproval) found.amount = reapproval;
    setErrors(found);
    if (hasErrors(found)) return;
    if (line) env.storedLines.updateIn(line.id, record);
    /* A new line is a draft, so it holds no forecast until it is approved. */
    else env.storedLines.createIn({ ...record, raisedByStakeholderId: env.actorId });
    toast.success(line ? "Line saved" : "Line added as a draft");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{line ? "Edit budget line" : "Add budget line"}</DialogTitle>
          <DialogDescription>
            Set by brand, business unit, region, channel and category. A line without a category can be saved but not approved.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="line-name" label="Line name" error={errors.name}>
            <Input id="line-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, productId: "", channelId: "" })}
              options={brands.map((b) => ({ value: b.id, label: b.name }))}
              error={errors.brandId}
            />
            <PickList
              label="Product"
              value={draft.productId || NONE}
              onChange={(value) => change({ productId: value === NONE ? "" : value })}
              options={[
                { value: NONE, label: "Brand-wide" },
                ...env.edb.products.filter((p) => p.brandId === draft.brandId).map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            <PickList
              label="Business unit"
              value={draft.businessUnitId}
              onChange={(businessUnitId) => change({ businessUnitId })}
              options={env.db.businessUnits.map((u) => ({ value: u.id, label: u.name }))}
              error={errors.businessUnitId}
            />
            <PickList
              label="Region"
              value={draft.regionId}
              onChange={(regionId) => change({ regionId })}
              options={[{ value: ALL_REGIONS, label: "All regions" }, ...env.db.regions.map((r) => ({ value: r.id, label: r.name }))]}
              error={errors.regionId}
            />
            <PickList
              label="Channel"
              value={draft.channelId}
              onChange={(channelId) => change({ channelId })}
              /* FIN-011: a brand sold through retailers is offered its consumer and trade channels only. */
              options={selectableChannels(env.register, financeModel(model)).map((c) => ({ value: c.id, label: c.name }))}
              error={errors.channelId}
            />
            <PickList
              label="Category"
              value={draft.category || NONE}
              onChange={(value) => change({ category: value === NONE ? "" : (value as BudgetCategory) })}
              options={[{ value: NONE, label: "Not set" }, ...BUDGET_CATEGORIES.map((c) => ({ value: c, label: c }))]}
              hint="Needed before this line can be approved."
            />
          </div>
          <Field
            id="line-amount"
            label={`Amount (${shownCurrency(currency)})`}
            error={errors.amount}
            hint={fromPlan ? "This amount comes from the plan line, so it changes in Planning." : undefined}
          >
            <Input
              id="line-amount"
              inputMode="decimal"
              disabled={fromPlan || fromReserve}
              value={draft.amount}
              onChange={(e) => change({ amount: e.target.value })}
            />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save line</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
