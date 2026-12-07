/** FR-9.1.01. Create or edit a decision rule. A failed save keeps everything entered. */

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { CheckList } from "@/components/guardrails/shared";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  audienceCount, draftFromRule, emptyRuleDraft, hasErrors, nextPriority, offerOptions, ruleFieldsFromDraft,
  surfacesFor, validateRuleDraft, variantsOfRule,
  type DecisionRule, type PersonalizationErrors, type RuleDraft, type Surface,
} from "@/data/enterprise/personalization";
import { RULE_FIELDS, parseRule } from "@/data/enterprise/stp";
import { NONE, fromPick, toPick } from "./picks";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

export function RuleDialog(props: { env: PersonalizationEnv; rule?: DecisionRule; onClose: () => void }) {
  const { env, rule, onClose } = props;
  const editableBrands = env.brandIds.filter((id) => env.canEditRules(id));
  const [draft, setDraft] = useState<RuleDraft>(() => {
    if (rule) return draftFromRule(rule);
    const brandId = editableBrands[0] ?? "";
    return { ...emptyRuleDraft(brandId), priority: String(nextPriority(brandId, env.rules.records)) };
  });
  const [errors, setErrors] = useState<PersonalizationErrors>({});
  const change = (patch: Partial<RuleDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const model = env.modelOf(draft.brandId);
  const offers = offerOptions(draft.brandId, env.edb, env.entries.records);
  const own = rule ? variantsOfRule(rule.id, env.variants.records) : [];
  const variantOptions = [{ value: NONE, label: "None yet" }, ...own.map((v) => ({ value: v.id, label: v.name }))];
  const personas = [...new Set(
    env.sample.relationships.filter((r) => r.brandId === draft.brandId && r.personaId).map((r) => r.personaId as string),
  )];

  const parsed = useMemo(() => parseRule(draft.condition), [draft.condition]);
  const reach = useMemo(() => {
    if (!parsed.readable || !draft.brandId) return null;
    const preview = { ...ruleFieldsFromDraft(draft), id: "draft", status: "Draft", ownerStakeholderId: "", placementId: "", publishedOn: "" } as DecisionRule;
    return audienceCount(preview, env.sample, env.regionId);
  }, [parsed.readable, draft, env.sample, env.regionId]);

  const save = () => {
    const found = validateRuleDraft(draft, env.ctx, model, offers.map((o) => o.value), rule);
    setErrors(found);
    if (hasErrors(found)) return;
    const fields = ruleFieldsFromDraft(draft);
    if (rule) {
      env.rules.updateIn(rule.id, fields);
      toast.success(`${fields.name} saved`);
    } else {
      env.rules.createIn(
        { ...fields, status: "Draft", ownerStakeholderId: env.actorId, placementId: "", publishedOn: "" },
        "PRL",
      );
      toast.success(`${fields.name} created as a draft`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{rule ? `Edit ${rule.name}` : "New decision rule"}</DialogTitle>
          <DialogDescription>
            A rule joins an audience, offers and a priority. It decides for one brand only.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="rule-name" label="Name" error={errors.name}>
            <Input id="rule-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {rule ? (
              <Field label="Brand" hint="A rule stays with its brand.">
                <p className="text-sm">{env.brandName(draft.brandId)}</p>
              </Field>
            ) : (
              <PickList
                label="Brand"
                value={draft.brandId}
                error={errors.brandId}
                options={editableBrands.map((id) => ({ value: id, label: env.brandName(id) }))}
                onChange={(brandId) => change({
                  brandId, offerIds: [], surface: "", personaId: "", priority: String(nextPriority(brandId, env.rules.records)),
                })}
              />
            )}
            <PickList
              label="Surface"
              value={draft.surface}
              error={errors.surface}
              hint={model === "B2B" ? "B2B brands use account pages and gated content." : model === "B2C" ? "B2C brands use recommendations and offers." : undefined}
              options={surfacesFor(model).map((s) => ({ value: s, label: s }))}
              onChange={(surface) => change({ surface: surface as Surface })}
            />
            <PickList
              label="Region"
              value={toPick(draft.regionId)}
              options={[{ value: NONE, label: "All regions" }, ...env.db.regions.map((r) => ({ value: r.id, label: r.name }))]}
              onChange={(v) => change({ regionId: fromPick(v) })}
            />
            <PickList
              label="Persona"
              value={toPick(draft.personaId)}
              hint={personas.length > 0 ? "Next best action for one persona, or leave open." : "No sample person holds a persona for this brand, so this rule serves every persona."}
              options={[{ value: NONE, label: "All personas" }, ...personas.map((id) => ({ value: id, label: env.personaName(id) }))]}
              onChange={(v) => change({ personaId: fromPick(v) })}
            />
          </div>
          <Field
            id="rule-condition"
            label="Audience condition"
            error={errors.condition}
            hint={`Fields: ${RULE_FIELDS.map((f) => f.key).join(", ")}. Join clauses with AND and OR.`}
          >
            <Textarea
              id="rule-condition"
              rows={2}
              className="font-mono text-xs"
              value={draft.condition}
              onChange={(e) => change({ condition: e.target.value })}
            />
          </Field>
          <p className="text-xs text-muted-foreground" data-testid="rule-reach">
            {reach
              ? `Reaches ${reach.matched} of ${reach.people} sample people with valid consent.`
              : draft.condition.trim()
                ? "Not readable yet."
                : "Enter a condition to see who it reaches."}
          </p>
          <CheckList
            label="Offers"
            options={offers}
            selected={draft.offerIds}
            error={errors.offerIds}
            onChange={(offerIds) => change({ offerIds })}
          />
          <Field id="rule-priority" label="Priority" error={errors.priority} hint="1 is decided first. Each priority is used once per brand.">
            <Input id="rule-priority" inputMode="numeric" className="w-28" value={draft.priority} onChange={(e) => change({ priority: e.target.value })} />
          </Field>
          {rule ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <PickList
                label="Fallback variant"
                value={toPick(draft.fallbackVariantId)}
                error={errors.fallbackVariantId}
                hint="Shown when nobody qualifies or consent is missing."
                options={variantOptions}
                onChange={(v) => change({ fallbackVariantId: fromPick(v) })}
              />
              <PickList
                label="Control variant"
                value={toPick(draft.controlVariantId)}
                error={errors.controlVariantId}
                hint="What the lift report measures against."
                options={variantOptions}
                onChange={(v) => change({ controlVariantId: fromPick(v) })}
              />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Add variants once the rule exists, then choose its fallback and control.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{rule ? "Save rule" : "Create rule"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
