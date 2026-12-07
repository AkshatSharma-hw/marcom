/** FR-8.1.01. Changing a brand's default shows the before and after, then logs it. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  modelLabel, modelShifts, validateModelChange, type DraftErrors, type ModelChangeDraft,
} from "@/data/enterprise/attribution";
import { ATTRIBUTION_MODELS, type AttributionModelKey } from "@/services/attribution";
import { ShiftTable } from "./shared";
import type { AttributionEnv } from "./useAttributionEnv";

export function DefaultModelDialog(props: { env: AttributionEnv; current: AttributionModelKey; onClose: () => void }) {
  const { env, current, onClose } = props;
  const [draft, setDraft] = useState<ModelChangeDraft>({ to: "", reason: "" });
  const [errors, setErrors] = useState<DraftErrors>({});

  const save = () => {
    const found = validateModelChange(draft, current);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const result = env.setDefaultModel(env.brandId, draft);
    if (result.ok === false) {
      setErrors(result.errors);
      return;
    }
    toast.success(`Default model for ${env.brandName(env.brandId)} is now ${modelLabel(result.setting.modelKey)}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl" data-testid="default-model-dialog">
        <DialogHeader>
          <DialogTitle>Change the default model for {env.brandName(env.brandId)}</DialogTitle>
          <DialogDescription>Currently {modelLabel(current)}. The change is logged with this comparison.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            id="default-model-to"
            label="New default model"
            value={draft.to}
            error={errors.to}
            onChange={(to) => setDraft((d) => ({ ...d, to: to as AttributionModelKey }))}
            options={ATTRIBUTION_MODELS.map((m) => ({ value: m.key, label: m.label }))}
          />
          <Field id="default-model-reason" label="Reason" error={errors.reason}>
            <Textarea id="default-model-reason" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
          </Field>
          {draft.to && draft.to !== current && <ShiftTable shifts={modelShifts(env.comparison.rows, current, draft.to)} />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save and log the change</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
