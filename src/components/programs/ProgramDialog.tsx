/** FR-9.2.01. Create or edit a program and its success criteria. */

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { kpisForBrand } from "@/data/enterprise";
import { amountFieldLabel } from "@/lib/approvalLimits";
import type { ConfidenceLabel, Program } from "@/data/enterprise/loop";
import {
  CONFIDENCE_OPTIONS, draftFromProgram, emptyCriterionDraft, emptyProgramDraft, programFromDraft,
  supersededReadings, validateProgramDraft,
  type CriterionDraft, type DraftErrors, type ProgramDraft,
} from "@/data/enterprise/programs";
import { nextId } from "@/store/DataStore";
import { ErrorSummary, Field, PickList } from "./shared";
import type { ProgramsEnv } from "./useProgramsEnv";

const NO_PERSONA = "none";

function CriterionRow(props: {
  env: ProgramsEnv;
  brandId: string;
  index: number;
  row: CriterionDraft;
  errors: DraftErrors;
  onChange: (patch: Partial<CriterionDraft>) => void;
  onRemove: () => void;
}) {
  const { env, brandId, index, row, errors, onChange, onRemove } = props;
  const error = (field: string) => errors[`criteria.${index}.${field}`];
  const number = index + 1;
  return (
    <div className="space-y-3 rounded-md border p-3" data-testid="criterion-row">
      <div className="grid gap-3 sm:grid-cols-2">
        <PickList
          label={`Measure ${number}`}
          value={row.kpiId}
          onChange={(kpiId) => onChange({ kpiId })}
          options={(brandId ? kpisForBrand(brandId, env.edb) : []).map((k) => ({ value: k.id, label: k.name }))}
          placeholder={brandId ? "Choose a measure" : "Choose a brand first"}
          error={error("kpiId")}
        />
        <PickList
          label={`Persona ${number}`}
          value={row.personaId || NO_PERSONA}
          onChange={(value) => onChange({ personaId: value === NO_PERSONA ? "" : value })}
          options={[
            { value: NO_PERSONA, label: "All personas" },
            ...env.db.customerPersonas.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field id={`target-${index}`} label={`Target ${number}`} error={error("target")}>
          <Input id={`target-${index}`} inputMode="decimal" value={row.target} onChange={(e) => onChange({ target: e.target.value })} />
        </Field>
        <Field id={`actual-${index}`} label={`Actual ${number}`} error={error("actual")}>
          <Input id={`actual-${index}`} inputMode="decimal" value={row.actual} onChange={(e) => onChange({ actual: e.target.value })} />
        </Field>
        <Field id={`source-${index}`} label={`Source date ${number}`} error={error("sourceDate")}>
          <Input id={`source-${index}`} type="date" value={row.sourceDate} onChange={(e) => onChange({ sourceDate: e.target.value })} />
        </Field>
        <PickList
          label={`Confidence ${number}`}
          value={row.confidence}
          onChange={(value) => onChange({ confidence: value as ConfidenceLabel })}
          options={CONFIDENCE_OPTIONS.map((c) => ({ value: c, label: c }))}
          hint="Tested comes from a completed test."
        />
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
        <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Remove measure {number}
      </Button>
    </div>
  );
}

export function ProgramDialog(props: { env: ProgramsEnv; program?: Program; onClose: () => void }) {
  const { env, program, onClose } = props;
  const [draft, setDraft] = useState<ProgramDraft>(() =>
    program ? draftFromProgram(program, env.seed) : emptyProgramDraft(env.actorId, env.scope.brandId),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ProgramDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const changeRow = (index: number, patch: Partial<CriterionDraft>) =>
    change({ criteria: draft.criteria.map((row, i) => (i === index ? { ...row, ...patch } : row)) });

  const brandCampaigns = env.db.campaigns.filter((c) => c.brandId === draft.brandId);

  const save = () => {
    const found = validateProgramDraft(draft, program?.status ?? "Draft", env.edb);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const id = program?.id ?? nextId(env.programs.records, "PRG-");
    const record = programFromDraft(draft, id, program);
    if (program) {
      env.programs.updateIn(id, record);
      for (const reading of supersededReadings(program, record)) {
        if (!env.readings.records.some((r) => r.id === reading.id)) env.readings.createIn(reading);
      }
    } else {
      /* Report R34: whoever registers a program cannot also activate it. */
      env.programs.createIn({ ...record, registeredByStakeholderId: env.actorId });
    }
    toast.success(program ? "Program saved" : "Program added as a draft");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{program ? `Edit ${program.name}` : "New program"}</DialogTitle>
          <DialogDescription>
            A program stays in draft until it has at least one criterion and a review date.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="program-name" label="Name" error={errors.name}>
            <Input id="program-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, campaignIds: [] })}
              options={env.db.brands.filter((b) => env.canEdit(b.id)).map((b) => ({ value: b.id, label: b.name }))}
              error={errors.brandId}
            />
            <PickList
              label="Business unit"
              value={draft.businessUnitId}
              onChange={(businessUnitId) => change({ businessUnitId })}
              options={env.db.businessUnits.map((u) => ({ value: u.id, label: u.name }))}
              error={errors.businessUnitId}
            />
            <PickList
              label="Owner"
              value={draft.ownerStakeholderId}
              onChange={(ownerStakeholderId) => change({ ownerStakeholderId })}
              options={env.db.stakeholders.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))}
              error={errors.ownerStakeholderId}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="program-budget" label={amountFieldLabel("Approved budget")} error={errors.budget}>
              <Input id="program-budget" inputMode="decimal" value={draft.budget} onChange={(e) => change({ budget: e.target.value })} />
            </Field>
            <Field id="program-review" label="Review date" error={errors.reviewDate}>
              <Input id="program-review" type="date" value={draft.reviewDate} onChange={(e) => change({ reviewDate: e.target.value })} />
            </Field>
          </div>
          {brandCampaigns.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Campaigns</legend>
              <div className="grid max-h-32 gap-1 overflow-y-auto sm:grid-cols-2">
                {brandCampaigns.map((campaign) => {
                  const checked = draft.campaignIds.includes(campaign.id);
                  return (
                    <Label key={campaign.id} className="flex items-center gap-2 font-normal">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() =>
                          change({
                            campaignIds: checked
                              ? draft.campaignIds.filter((id) => id !== campaign.id)
                              : [...draft.campaignIds, campaign.id],
                          })
                        }
                      />
                      <span className="truncate">{campaign.name}</span>
                    </Label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Success criteria</span>
              <Button type="button" variant="outline" size="sm" onClick={() => change({ criteria: [...draft.criteria, emptyCriterionDraft()] })}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add measure
              </Button>
            </div>
            {errors.criteria && <p className="text-xs text-destructive">{errors.criteria}</p>}
            {draft.criteria.length === 0 && (
              <p className="text-xs text-muted-foreground">No criteria yet, so this program cannot be activated.</p>
            )}
            {draft.criteria.map((row, index) => (
              <CriterionRow
                key={row.id || index}
                env={env}
                brandId={draft.brandId}
                index={index}
                row={row}
                errors={errors}
                onChange={(patch) => changeRow(index, patch)}
                onRemove={() => change({ criteria: draft.criteria.filter((_, i) => i !== index) })}
              />
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save program</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
