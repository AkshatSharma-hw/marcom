/** FR-9.1.02. A variant links a content entry to a rule. A failed save keeps what was typed. */

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { BlockNote } from "@/components/guardrails/shared";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  draftFromVariant, emptyVariantDraft, hasErrors, isDeliverable, validateVariantDraft, variantFieldsFromDraft, variantHits,
  type PersonalizationErrors, type Variant, type VariantDraft,
} from "@/data/enterprise/personalization";
import type { PersonalizationEnv } from "./usePersonalizationEnv";

export function VariantDialog(props: { env: PersonalizationEnv; variant?: Variant; onClose: () => void }) {
  const { env, variant, onClose } = props;
  const [draft, setDraft] = useState<VariantDraft>(() => (variant ? draftFromVariant(variant) : emptyVariantDraft()));
  const [errors, setErrors] = useState<PersonalizationErrors>({});
  const change = (patch: Partial<VariantDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const rule = env.rules.records.find((r) => r.id === draft.ruleId);
  const rules = env.scopedRules.filter((r) => env.canSupply(r.brandId));
  const entries = env.entries.records.filter((e) => e.brandId === rule?.brandId && e.state !== "Archived");
  const entry = entries.find((e) => e.id === draft.entryId);
  const hits = useMemo(() => variantHits(variantFieldsFromDraft(draft), env.ctx), [draft, env.ctx]);

  const save = () => {
    const found = validateVariantDraft(draft, env.ctx, variant?.id);
    /* FR-9.1.05. A draft may hold a problem until it is fixed. A live variant may not take one on. */
    if (variant?.status === "Active" && hits.length > 0) found.summary = hits[0].message;
    setErrors(found);
    if (hasErrors(found)) return;
    const fields = variantFieldsFromDraft(draft);
    if (variant) {
      env.variants.updateIn(variant.id, fields);
      toast.success(`${fields.name} saved`);
    } else {
      env.variants.createIn({ ...fields, status: "Draft", ownerStakeholderId: env.actorId }, "PVR");
      toast.success(`${fields.name} created as a draft`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{variant ? `Edit ${variant.name}` : "New variant"}</DialogTitle>
          <DialogDescription>A variant serves a content entry, with optional copy of its own on top.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="variant-name" label="Name" error={errors.name}>
            <Input id="variant-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          {variant ? (
            <Field label="Decision rule" hint="A variant stays with its rule.">
              <p className="text-sm">{env.ruleName(draft.ruleId)}</p>
            </Field>
          ) : (
            <PickList
              label="Decision rule"
              value={draft.ruleId}
              error={errors.ruleId}
              options={rules.map((r) => ({ value: r.id, label: r.name }))}
              onChange={(ruleId) => change({ ruleId, entryId: "" })}
            />
          )}
          <PickList
            label="Content entry"
            value={draft.entryId}
            error={errors.entryId}
            hint={entry && !isDeliverable(entry) ? `This entry is ${entry.state.toLowerCase()}, so the variant cannot be activated until it is approved.` : "Only entries from the rule's brand are offered."}
            options={entries.map((e) => ({ value: e.id, label: `${e.title} (${e.state})` }))}
            onChange={(entryId) => change({ entryId })}
          />
          <Field id="variant-headline" label="Headline for this variant" hint="Leave empty to use the entry's title.">
            <Input id="variant-headline" value={draft.headline} onChange={(e) => change({ headline: e.target.value })} />
          </Field>
          <Field id="variant-summary" label="Summary for this variant" error={errors.summary} hint="Leave empty to use the entry's summary.">
            <Textarea id="variant-summary" rows={2} value={draft.summary} onChange={(e) => change({ summary: e.target.value })} />
          </Field>
          {hits.length > 0 && (
            <BlockNote title="Breaks a brand rule, so it cannot be published or activated" testId="variant-hits">
              <ul className="list-disc pl-4">{hits.map((hit) => <li key={`${hit.ruleId}${hit.fieldKey}`}>{hit.message}</li>)}</ul>
            </BlockNote>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{variant ? "Save variant" : "Create variant"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
