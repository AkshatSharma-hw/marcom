/** FR-4.2.01. Create or edit a rule. The id is what assets cite. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isSelectableClaim, type GuardrailType } from "@/data/enterprise/brandMarket";
import {
  GUARDRAIL_TYPES, USAGE_TAGS, claimsForBrand, draftFromRule, emptyRuleDraft, ruleFromDraft, validateRuleDraft,
  type RuleDraft, type RuleRecord,
} from "@/data/enterprise/guardrails";
import type { DraftErrors } from "@/data/enterprise/programs";
import { ruleEditNotice } from "@/data/enterprise/ruleRetirement";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { nextId } from "@/store/DataStore";
import { CheckList } from "./shared";
import { hasErrors, type GuardrailsEnv } from "./useGuardrailsEnv";

const CORPORATE = "corporate";
const ALL_PRODUCTS = "all";

export function RuleDialog(props: { env: GuardrailsEnv; rule?: RuleRecord; onClose: () => void }) {
  const { env, rule, onClose } = props;
  const brands = env.db.brands.filter((b) => env.canEditRuleFor(b.id));
  const [draft, setDraft] = useState<RuleDraft>(() =>
    rule ? draftFromRule(rule) : emptyRuleDraft(env.scope.brandId && env.canEditRuleFor(env.scope.brandId) ? env.scope.brandId : (brands[0]?.id ?? "")),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateRuleDraft(draft, { claims: env.claims.records, products: env.edb.products });
    setErrors(found);
    if (hasErrors(found)) return;
    const next = ruleFromDraft(draft);
    if (rule) {
      env.rules.updateIn(rule.id, next);
      /* GRD-015: Claims Counsel hears of every change to a corporate or claim rule. */
      const notice = env.me ? ruleEditNotice(rule, next, { actor: env.me, at: DEMO_NOW_ISO, people: env.db.stakeholders }) : null;
      if (notice) env.notify([notice]);
      toast.success(`${rule.id} saved`);
    } else {
      /* GRD-016: the store assigns the id from the whole register; the toast names what it stored. */
      const id = env.rules.createIn({ ...next, id: nextId(env.rules.records, "GRD-") }, "GRD-");
      if (!id) return;
      toast.success(`${id} added: ${next.type} for ${next.brandId ? env.brandName(next.brandId) : "every brand"}, '${next.wording}'`);
    }
    onClose();
  };

  const brandOptions = [
    ...(env.canEditRuleFor("") ? [{ value: CORPORATE, label: "Corporate, shared by every brand" }] : []),
    ...brands.map((b) => ({ value: b.id, label: b.name })),
  ];
  const products = env.edb.products.filter((p) => p.brandId === draft.brandId);
  const proofs = claimsForBrand(env.claims.records, draft.brandId).filter((c) => isSelectableClaim(c));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? `Edit ${rule.id}` : "New rule"}</DialogTitle>
          <DialogDescription>Assets cite a rule by its id. A corporate rule binds every brand.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Applies to"
              value={draft.brandId || CORPORATE}
              onChange={(value) => change({ brandId: value === CORPORATE ? "" : value, productId: "", claimId: "" })}
              options={brandOptions}
            />
            <PickList
              label="Product"
              value={draft.productId || ALL_PRODUCTS}
              onChange={(value) => change({ productId: value === ALL_PRODUCTS ? "" : value })}
              options={[{ value: ALL_PRODUCTS, label: "All products" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
              error={errors.productId}
            />
          </div>
          <PickList
            label="Type"
            value={draft.type}
            onChange={(value) => change({ type: value as GuardrailType })}
            options={GUARDRAIL_TYPES.map((t) => ({ value: t, label: t }))}
          />
          <Field
            id="rule-wording"
            label="Wording"
            error={errors.wording}
            hint={draft.type === "Prohibited claim" ? "The phrase the text scan looks for." : undefined}
          >
            <Textarea id="rule-wording" rows={2} value={draft.wording} onChange={(e) => change({ wording: e.target.value })} />
          </Field>
          <Field
            id="rule-condition"
            label="Condition"
            error={errors.condition}
            hint={draft.type === "Prohibited claim" ? "Start with \"Unless\" if a current approved claim can lift the ban." : undefined}
          >
            <Input id="rule-condition" value={draft.condition} onChange={(e) => change({ condition: e.target.value })} />
          </Field>
          {draft.type === "Allowed claim" && (
            <PickList
              label="Approved proof"
              value={draft.claimId}
              onChange={(claimId) => change({ claimId })}
              options={proofs.map((c) => ({ value: c.id, label: `${c.id}: ${c.wording}` }))}
              placeholder="Choose an approved claim"
              error={errors.claimId}
            />
          )}
          {draft.type === "Usage rule" && (
            <CheckList
              label="Usage tags that break this rule"
              options={USAGE_TAGS.map((t) => ({ value: t.id, label: t.label }))}
              selected={draft.blockedTags}
              onChange={(blockedTags) => change({ blockedTags })}
              error={errors.blockedTags}
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save rule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
