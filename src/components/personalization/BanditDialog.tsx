/** FR-9.1.03. Starts a test on a published rule. The minimum share is checked before it saves. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  banditFromDraft, emptyBanditDraft, hasErrors, servableVariants, validateBanditDraft,
  type BanditDraft, type PersonalizationErrors,
} from "@/data/enterprise/personalization";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

export function BanditDialog(props: { env: PersonalizationEnv; onClose: () => void; onCreated: (id: string) => void }) {
  const { env, onClose, onCreated } = props;
  const [draft, setDraft] = useState<BanditDraft>(emptyBanditDraft);
  const [errors, setErrors] = useState<PersonalizationErrors>({});
  const change = (patch: Partial<BanditDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const rules = env.scopedRules.filter((r) => r.status === "Published");

  const save = () => {
    const found = validateBanditDraft(draft, env.ctx);
    setErrors(found);
    if (hasErrors(found)) return;
    const rule = rules.find((r) => r.id === draft.ruleId);
    if (!rule) return;
    const id = env.tests.createIn(banditFromDraft(draft, rule, servableVariants(rule.id, env.ctx), env.modelOf(rule.brandId)), "BDT");
    toast.success(`Test started on ${rule.name}`);
    onCreated(id);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New bandit test</DialogTitle>
          <DialogDescription>Traffic moves towards the better variants, and each one keeps the minimum share.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="Decision rule"
            value={draft.ruleId}
            error={errors.ruleId}
            options={rules.map((r) => ({ value: r.id, label: r.name }))}
            onChange={(ruleId) => change({ ruleId })}
          />
          <Field id="bandit-share" label="Minimum share per variant, percent" error={errors.minimumSharePct}>
            <Input id="bandit-share" inputMode="decimal" className="w-28" value={draft.minimumSharePct} onChange={(e) => change({ minimumSharePct: e.target.value })} />
          </Field>
          <Field id="bandit-traffic" label="Exposures per simulated step" error={errors.trafficPerStep}>
            <Input id="bandit-traffic" inputMode="numeric" className="w-28" value={draft.trafficPerStep} onChange={(e) => change({ trafficPerStep: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Start test</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
