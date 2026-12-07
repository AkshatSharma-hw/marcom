/** The per-program guardrails. M9.2 has no bid rules, so the paid media lead keeps them here. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BID_STRATEGIES, draftFromRule, validateBidRule, type BidRule, type BidRuleDraft, type BidStrategy } from "@/data/enterprise/adtech";
import { hasErrors, type DraftErrors } from "@/data/enterprise/channels";
import type { Program } from "@/data/enterprise/loop";
import { adtechActions, type AdtechEnv } from "./useAdtechEnv";

export function BidRuleDialog(props: { env: AdtechEnv; program: Program; rule?: BidRule; onClose: () => void }) {
  const { env, program, rule, onClose } = props;
  const [draft, setDraft] = useState<BidRuleDraft>(() => draftFromRule(rule));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<BidRuleDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const toggle = (strategy: BidStrategy, on: boolean) =>
    change({ strategies: on ? [...draft.strategies, strategy] : draft.strategies.filter((s) => s !== strategy) });

  const save = () => {
    const found = validateBidRule(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    adtechActions(env).saveRule(program.id, draft);
    toast.success(`Guardrails saved for ${program.name}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Program bid rules</DialogTitle>
          <DialogDescription>{program.name}. Amounts are in {env.currencyFor(program.brandId)}.</DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <div className="space-y-3">
          <Field id="rule-bid" label="Maximum bid (CPM)" error={errors.maxBid}>
            <Input id="rule-bid" inputMode="decimal" value={draft.maxBid} onChange={(e) => change({ maxBid: e.target.value })} />
          </Field>
          <Field id="rule-daily" label="Maximum daily cap" error={errors.maxDailyCap}>
            <Input id="rule-daily" inputMode="decimal" value={draft.maxDailyCap} onChange={(e) => change({ maxDailyCap: e.target.value })} />
          </Field>
          <Field id="rule-frequency" label="Maximum frequency a week" error={errors.maxFrequency}>
            <Input id="rule-frequency" inputMode="numeric" value={draft.maxFrequency} onChange={(e) => change({ maxFrequency: e.target.value })} />
          </Field>
          <Field label="Strategies allowed" error={errors.strategies}>
            <div className="space-y-1">
              {BID_STRATEGIES.map((strategy) => (
                <div key={strategy} className="flex items-center gap-2">
                  <Checkbox
                    id={`rule-${strategy}`}
                    checked={draft.strategies.includes(strategy)}
                    onCheckedChange={(on) => toggle(strategy, on === true)}
                  />
                  <Label htmlFor={`rule-${strategy}`} className="font-normal">{strategy}</Label>
                </div>
              ))}
            </div>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save rules</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
