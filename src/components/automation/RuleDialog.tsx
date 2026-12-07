/** FR-7.2.02. Create or edit a routing rule, with the overlap shown as it forms. */

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  draftFromRule, emptyRuleDraft, hasErrors, ruleFromDraft, territoriesOf, territoryOverlap, validateRuleDraft,
  type DraftErrors, type RoutingRule, type RuleDraft,
} from "@/data/enterprise/automation";
import { showsAccounts } from "@/data/enterprise";
import { nextId } from "@/store/DataStore";
import { ErrorSummary, Field, Note, PickList, WarningNote } from "./shared";
import type { AutomationEnv } from "./useAutomationEnv";

const ANY = "any";

export function RuleDialog(props: { env: AutomationEnv; rule?: RoutingRule; onClose: () => void }) {
  const { env, rule, onClose } = props;
  const nextPriority = Math.max(0, ...env.rules.records.map((r) => r.priority)) + 1;
  const [draft, setDraft] = useState<RuleDraft>(() =>
    rule ? draftFromRule(rule) : emptyRuleDraft(env.scope.brandId, nextPriority),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const brands = env.scopedBrands.filter((b) => showsAccounts(env.funnelModelOf(b.id)));
  const territories = territoriesOf(env.leads.records, draft.brandId);
  const accounts = env.accounts.filter((a) => a.brandIds.includes(draft.brandId));
  const products = env.edb.products.filter((p) => p.brandId === draft.brandId);
  const ownerId = rule?.ownerStakeholderId ?? env.salesOwner?.id ?? "";

  const candidate = ruleFromDraft(draft, rule?.id ?? "NEW", ownerId);
  const overlaps = env.rules.records.flatMap((other) => {
    const overlap = territoryOverlap(candidate, other);
    return overlap ? [{ other, overlap }] : [];
  });

  const save = () => {
    const found = validateRuleDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const id = rule?.id ?? nextId(env.rules.records, "RTE-");
    const record = ruleFromDraft(draft, id, ownerId);
    if (rule) env.rules.updateIn(id, record);
    else env.rules.createIn(record);
    if (!env.held) toast.success(rule ? "Rule saved" : "Rule added");
    onClose();
  };

  const toggle = (territory: string) =>
    change({
      territories: draft.territories.includes(territory)
        ? draft.territories.filter((t) => t !== territory)
        : [...draft.territories, territory],
    });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{rule ? `Edit ${rule.name}` : "New routing rule"}</DialogTitle>
          <DialogDescription>A rule assigns leads by territory, account and score. The lowest priority number runs first.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="rule-name" label="Name" error={errors.name}>
            <Input id="rule-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, territories: [], accountId: "", productId: "" })}
              options={brands.map((b) => ({ value: b.id, label: b.name }))}
              error={errors.brandId}
            />
            <PickList
              label="Account"
              value={draft.accountId || ANY}
              onChange={(value) => change({ accountId: value === ANY ? "" : value })}
              options={[{ value: ANY, label: "Any account" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
            />
            <PickList
              label="Product"
              value={draft.productId || ANY}
              onChange={(value) => change({ productId: value === ANY ? "" : value })}
              options={[{ value: ANY, label: "All products" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Territories</legend>
            {territories.length === 0 && <Note>Choose a brand to see its territories.</Note>}
            <div className="grid max-h-32 gap-1 overflow-y-auto sm:grid-cols-3">
              {territories.map((territory) => (
                <Label key={territory} className="flex items-center gap-2 font-normal">
                  <Checkbox checked={draft.territories.includes(territory)} onCheckedChange={() => toggle(territory)} />
                  <span className="truncate">{territory}</span>
                </Label>
              ))}
            </div>
            {errors.territories && <p className="text-xs text-destructive">{errors.territories}</p>}
          </fieldset>
          {overlaps.length > 0 && (
            <WarningNote testId="draft-conflict">
              {overlaps.map(({ other, overlap }) => (
                <p key={other.id}>Overlaps {other.name} on {overlap.territories.join(", ")} for scores {overlap.scoreFrom} to {overlap.scoreTo}.</p>
              ))}
            </WarningNote>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="rule-min" label="Lowest score" error={errors.minScore}>
              <Input id="rule-min" inputMode="numeric" value={draft.minScore} onChange={(e) => change({ minScore: e.target.value })} />
            </Field>
            <Field id="rule-max" label="Highest score" error={errors.maxScore}>
              <Input id="rule-max" inputMode="numeric" value={draft.maxScore} onChange={(e) => change({ maxScore: e.target.value })} />
            </Field>
            <Field id="rule-priority" label="Priority" error={errors.priority}>
              <Input id="rule-priority" inputMode="numeric" value={draft.priority} onChange={(e) => change({ priority: e.target.value })} />
            </Field>
          </div>
          <Label className="flex items-center gap-2 font-normal">
            <Switch checked={draft.enabled} onCheckedChange={(enabled) => change({ enabled })} aria-label="Rule enabled" />
            Enabled
          </Label>
          <Note>Assigns to {env.personName(ownerId)}. Sales owner maps to the Campaign Manager role.</Note>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save rule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
