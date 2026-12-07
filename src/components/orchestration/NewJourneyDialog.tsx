/** Starts a draft. A journey belongs to one brand, and that brand cannot change later. */

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  JOURNEY_PATTERNS, emptyJourneyDraft, hasErrors, journeyFromDraft, validateJourneyDraft, type DraftErrors, type JourneyCycle,
  type JourneyDraft,
} from "@/data/enterprise/orchestration";
import { nextId } from "@/store/DataStore";
import { ErrorSummary, Field, PickList } from "./shared";
import type { OrchestrationEnv } from "./useOrchestrationEnv";

interface NewJourneyDialogProps {
  env: OrchestrationEnv;
  onClose: () => void;
  onCreated: (journeyId: string) => void;
}

export function NewJourneyDialog({ env, onClose, onCreated }: NewJourneyDialogProps) {
  const [draft, setDraft] = useState<JourneyDraft>(() => emptyJourneyDraft(env.scope.brandId ?? ""));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<JourneyDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const create = () => {
    const found = validateJourneyDraft(draft, env.journeys.records);
    setErrors(found);
    if (hasErrors(found)) return;
    const id = nextId(env.journeys.records, "JNY-");
    const regions = env.scope.regionId ? [env.scope.regionId] : [];
    if (!env.createJourney(journeyFromDraft(draft, id, env.actorId, regions, env.context))) return;
    toast.success(`${draft.name.trim()} created as a draft`);
    onCreated(id);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New journey</DialogTitle>
          <DialogDescription>Journeys start as drafts. Nothing enters until you activate one.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="journey-name" label="Journey name" error={errors.name}>
            <Input id="journey-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <PickList
            label="Owning brand"
            value={draft.brandId}
            onChange={(brandId) => change({ brandId })}
            options={env.scopedBrands.map((b) => ({ value: b.id, label: b.name }))}
            error={errors.brandId}
          />
          <PickList
            label="Length"
            value={draft.pattern}
            onChange={(pattern) => change({ pattern: pattern as JourneyCycle })}
            options={JOURNEY_PATTERNS.map((p) => ({ value: p.id, label: p.label }))}
            hint="A long cycle on a brand with accounts starts with an event wait step."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={create}>Create draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
