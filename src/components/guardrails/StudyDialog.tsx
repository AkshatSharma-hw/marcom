/** FR-4.2.04. Set up or edit a study. No provider is connected, so its results are simulated. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  BRAND_MEASURES, MEASURE_LABEL, STUDY_CADENCES, draftFromStudy, emptyStudyDraft, studyFromDraft, validateStudyDraft,
  type BrandMeasure, type BrandStudy, type StudyCadence, type StudyDraft,
} from "@/data/enterprise/guardrailsHealth";
import type { DraftErrors } from "@/data/enterprise/programs";
import { nextId } from "@/store/DataStore";
import { CheckList } from "./shared";
import { hasErrors, type GuardrailsEnv } from "./useGuardrailsEnv";

export function StudyDialog(props: { env: GuardrailsEnv; study?: BrandStudy; onClose: (savedId?: string) => void }) {
  const { env, study, onClose } = props;
  const { studies } = env.health;
  const [draft, setDraft] = useState<StudyDraft>(() =>
    study ? draftFromStudy(study) : emptyStudyDraft(env.scope.brandId ?? "", env.scope.regionId ?? ""),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<StudyDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateStudyDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    const record = studyFromDraft(draft, study?.ownerStakeholderId ?? env.actorId);
    const id = study?.id ?? nextId(studies.records, "BHS-");
    if (study) studies.updateIn(id, record);
    else studies.createIn({ ...record, id });
    toast.success(`${id} saved`);
    onClose(id);
  };

  const segments = env.segments.records.filter((s) => s.brandIds.length === 0 || s.brandIds.includes(draft.brandId));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{study ? `Edit ${study.id}` : "Set up a study"}</DialogTitle>
          <DialogDescription>No research provider is connected, so results are a simulated series.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="study-name" label="Study name" error={errors.name}>
            <Input id="study-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, targetSegmentId: "" })}
              options={env.db.brands.map((b) => ({ value: b.id, label: b.name }))}
              error={errors.brandId}
            />
            <PickList label="Market" value={draft.marketId} onChange={(marketId) => change({ marketId })} options={env.marketOptions} error={errors.marketId} />
          </div>
          <CheckList
            label="Measures"
            options={BRAND_MEASURES.map((m) => ({ value: m, label: MEASURE_LABEL[m] }))}
            selected={draft.measures}
            onChange={(next) => change({ measures: next as BrandMeasure[] })}
            error={errors.measures}
          />
          <PickList
            label="Target segment"
            value={draft.targetSegmentId}
            onChange={(targetSegmentId) => change({ targetSegmentId })}
            options={segments.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={draft.brandId ? "Choose a segment" : "Choose a brand first"}
            error={errors.targetSegmentId}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Cadence"
              value={draft.cadence}
              onChange={(value) => change({ cadence: value as StudyCadence })}
              options={STUDY_CADENCES.map((c) => ({ value: c, label: c }))}
            />
            <Field id="study-sample" label="Sample size" error={errors.sampleSize} hint="Sets the confidence interval.">
              <Input id="study-sample" inputMode="numeric" value={draft.sampleSize} onChange={(e) => change({ sampleSize: e.target.value })} />
            </Field>
          </div>
          <Field id="study-provider" label="Provider" error={errors.provider}>
            <Input id="study-provider" value={draft.provider} onChange={(e) => change({ provider: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose()}>Cancel</Button>
          <Button onClick={save}>Save study</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
