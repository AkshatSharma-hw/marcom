/** FR-3.3.05. Points by behaviour and profile, a score cap and a time decay, with a live preview. */

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { hasErrors, type DraftErrors } from "@/data/enterprise/automation";
import {
  PROFILE_ATTRIBUTES, draftFromRuleSet, editPatch, emptyRuleSetDraft, newRuleSet, profileValues, rulesFromDraft,
  validateRuleSetDraft, type ProfileAttribute, type RuleSetDraft, type ScoringRuleSet,
} from "@/data/enterprise/personas";
import { PreviewCountsPanel } from "./PreviewCountsPanel";
import type { PersonasEnv } from "./usePersonasEnv";

const ALL_BRANDS = "all";

function RowSelect(props: { label: string; value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[] }) {
  return (
    <Select value={props.value} onValueChange={props.onChange}>
      <SelectTrigger className="h-8" aria-label={props.label}><SelectValue placeholder="Choose" /></SelectTrigger>
      <SelectContent>
        {props.options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** `editing` changes a set in place. `base` starts a new set from a published one. */
export function RuleSetDialog(props: { env: PersonasEnv; editing?: ScoringRuleSet; base?: ScoringRuleSet; onClose: () => void }) {
  const { env, editing, base, onClose } = props;
  const plan = env.seed.trackingPlan;
  const [draft, setDraft] = useState<RuleSetDraft>(() => {
    if (editing) return draftFromRuleSet(editing);
    if (base) return { ...draftFromRuleSet(base), name: `${base.name}, revised` };
    return emptyRuleSetDraft(env.scope.brandId ?? "");
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<RuleSetDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const setBehaviour = (index: number, patch: Partial<RuleSetDraft["behaviourRules"][number]>) =>
    change({ behaviourRules: draft.behaviourRules.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
  const setProfile = (index: number, patch: Partial<RuleSetDraft["profileRules"][number]>) =>
    change({ profileRules: draft.profileRules.map((r, i) => (i === index ? { ...r, ...patch } : r)) });

  /* The name is not a rule, so a set can be previewed before it is named. */
  const previewable = !hasErrors({ ...validateRuleSetDraft(draft, plan), name: undefined });

  const save = () => {
    const found = validateRuleSetDraft(draft, plan);
    setErrors(found);
    if (hasErrors(found)) return;
    if (editing) env.ruleSets.updateIn(editing.id, editPatch(editing, draft));
    else env.ruleSets.createIn(newRuleSet(draft, env.actorId), "RST-");
    toast.success(`${draft.name.trim()} saved as a draft`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "New rule set"}</DialogTitle>
          <DialogDescription>
            {editing ? `Saving makes this revision ${editing.revision + 1}, back at draft. Any earlier approval stops counting.` : "A rule set starts as a draft and needs a CRM admin's approval before it can publish."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rule-set-name" label="Name" error={errors.name}>
              <Input id="rule-set-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
            </Field>
            <PickList
              label="Brands covered"
              value={draft.brandId || ALL_BRANDS}
              onChange={(value) => change({ brandId: value === ALL_BRANDS ? "" : value })}
              options={[{ value: ALL_BRANDS, label: "All brands" }, ...env.db.brands.map((b) => ({ value: b.id, label: b.name }))]}
              hint="A brand's own published set wins over one for all brands."
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Behaviour points</legend>
            {errors.behaviour && <p className="text-xs text-destructive">{errors.behaviour}</p>}
            {draft.behaviourRules.map((rule, index) => (
              <div key={index} className="space-y-1">
                <div className="grid grid-cols-[1fr_6rem_2rem] items-center gap-2">
                  <RowSelect
                    label={`Behaviour rule ${index + 1} event`}
                    value={rule.eventName}
                    onChange={(eventName) => setBehaviour(index, { eventName })}
                    options={plan.map((e) => ({ value: e.name, label: e.label }))}
                  />
                  <Input className="h-8" aria-label={`Behaviour rule ${index + 1} points`} inputMode="numeric" value={rule.points} onChange={(e) => setBehaviour(index, { points: e.target.value })} />
                  <Button type="button" size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Remove behaviour rule ${index + 1}`} onClick={() => change({ behaviourRules: draft.behaviourRules.filter((_, i) => i !== index) })}>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </Button>
                </div>
                {errors[`behaviour-${index}`] && <p className="text-xs text-destructive">{errors[`behaviour-${index}`]}</p>}
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => change({ behaviourRules: [...draft.behaviourRules, { eventName: "", points: "10" }] })}>
              <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add behaviour rule
            </Button>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Profile points</legend>
            {errors.profile && <p className="text-xs text-destructive">{errors.profile}</p>}
            {draft.profileRules.map((rule, index) => (
              <div key={index} className="space-y-1">
                <div className="grid grid-cols-[1fr_1fr_6rem_2rem] items-center gap-2">
                  <RowSelect
                    label={`Profile rule ${index + 1} attribute`}
                    value={rule.attribute}
                    onChange={(value) => {
                      const attribute = value as ProfileAttribute;
                      setProfile(index, { attribute, value: profileValues(attribute)[0] });
                    }}
                    options={PROFILE_ATTRIBUTES.map((a) => ({ value: a, label: a }))}
                  />
                  <RowSelect
                    label={`Profile rule ${index + 1} value`}
                    value={rule.value}
                    onChange={(value) => setProfile(index, { value })}
                    options={profileValues(rule.attribute).map((v) => ({ value: v, label: v }))}
                  />
                  <Input className="h-8" aria-label={`Profile rule ${index + 1} points`} inputMode="numeric" value={rule.points} onChange={(e) => setProfile(index, { points: e.target.value })} />
                  <Button type="button" size="sm" variant="ghost" className="h-8 w-8 p-0" aria-label={`Remove profile rule ${index + 1}`} onClick={() => change({ profileRules: draft.profileRules.filter((_, i) => i !== index) })}>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </Button>
                </div>
                {errors[`profile-${index}`] && <p className="text-xs text-destructive">{errors[`profile-${index}`]}</p>}
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => change({ profileRules: [...draft.profileRules, { attribute: "Role type", value: profileValues("Role type")[0], points: "10" }] })}>
              <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add profile rule
            </Button>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="rule-set-cap" label="Score cap" error={errors.scoreCap}>
              <Input id="rule-set-cap" inputMode="numeric" value={draft.scoreCap} onChange={(e) => change({ scoreCap: e.target.value })} />
            </Field>
            <Field id="rule-set-decay" label="Time decay half-life (days)" error={errors.halfLifeDays} hint="Behaviour points halve after this many days. Profile points do not decay.">
              <Input id="rule-set-decay" inputMode="numeric" value={draft.halfLifeDays} onChange={(e) => change({ halfLifeDays: e.target.value })} />
            </Field>
          </div>

          {previewable ? (
            <PreviewCountsPanel env={env} rules={rulesFromDraft(draft)} />
          ) : (
            <p className="text-xs text-muted-foreground" data-testid="scoring-preview-off">Fix the rules above to see the preview.</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
