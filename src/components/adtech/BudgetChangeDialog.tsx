/** A budget change on a running line. Rejected above the line, and approved by the paid media lead. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fmtMoney } from "@/data/enterprise/accounts";
import { validateBudgetChange, type BudgetChangeDraft, type BudgetRow } from "@/data/enterprise/adtech";
import { hasErrors, type DraftErrors } from "@/data/enterprise/channels";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

export function BudgetChangeDialog({ env, row, onClose }: { env: AdtechEnv; row: BudgetRow; onClose: () => void }) {
  const { line } = row;
  const currency = env.currencyFor(line.brandId);
  const [draft, setDraft] = useState<BudgetChangeDraft>({ amount: String(line.budget), reason: "" });
  const [errors, setErrors] = useState<DraftErrors>({});

  const save = () => {
    const found = validateBudgetChange(draft, line, row.spent, env.budgetCtx, currency);
    setErrors(found);
    if (hasErrors(found)) return;
    const change = adtechActions(env).changeBudget(line, Number(draft.amount), draft.reason.trim());
    toast.success(change.status === "Pending" ? "Sent to the paid media lead for approval." : "Budget changed.");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change budget</DialogTitle>
          <DialogDescription>
            {line.name}. {env.channelName(line.channelId)} holds an approved maximum of {fmtMoney(row.maximum, currency)}.
          </DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="space-y-3">
          <Field id="change-amount" label="New budget" error={errors.amount}>
            <Input id="change-amount" inputMode="decimal" value={draft.amount} onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))} />
          </Field>
          <Field id="change-reason" label="Reason" error={errors.reason}>
            <Textarea id="change-reason" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{env.canDecide && !env.hasOtherDecider(row.line.brandId) ? "Change budget" : "Send for approval"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
