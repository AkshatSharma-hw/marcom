/** FR-3.3.02. An event that is not in the tracking plan can be a draft, never active. */

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hasErrors, type DraftErrors } from "@/data/enterprise/automation";
import {
  EVENT_STATUSES, checkAgainstPlan, draftFromEvent, emptyEventDraft, eventFromDraft, planEntry, validateEventDraft,
  type EventDefinition, type EventDraft, type EventStatus,
} from "@/data/enterprise/personas";
import type { PersonasEnv } from "./usePersonasEnv";

export function EventDialog(props: { env: PersonasEnv; editing: EventDefinition | null; onClose: () => void }) {
  const { env, editing, onClose } = props;
  const plan = env.seed.trackingPlan;
  const [draft, setDraft] = useState<EventDraft>(() =>
    editing ? draftFromEvent(editing) : emptyEventDraft(env.views[0]?.id ?? ""),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<EventDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const typedName = draft.name.trim();
  const check = checkAgainstPlan(draft, plan);
  const properties = planEntry(typedName, plan)?.properties ?? [];

  const save = () => {
    const found = validateEventDraft(draft, plan, env.events.records, editing?.id);
    setErrors(found);
    if (hasErrors(found)) return;
    if (editing) env.events.updateIn(editing.id, eventFromDraft(draft));
    else env.events.createIn(eventFromDraft(draft), "EVD-");
    toast.success(`${typedName} saved as ${draft.status.toLowerCase()}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit event" : "New event"}</DialogTitle>
          <DialogDescription>Each definition is checked against the tracking plan. An active event also drives drift on its persona.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="Persona"
            value={draft.personaId}
            onChange={(value) => change({ personaId: value })}
            options={env.views.map((v) => ({ value: v.id, label: v.persona.name }))}
            error={errors.personaId}
          />
          <Field id="event-name" label="Event name" error={errors.name}>
            <Input id="event-name" list="tracking-plan-events" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
            <datalist id="tracking-plan-events">
              {plan.map((entry) => <option key={entry.id} value={entry.name}>{entry.label}</option>)}
            </datalist>
            {typedName && !check.inPlan && !errors.name && (
              <p className="flex items-start gap-1 text-xs text-warning" data-testid="plan-warning">
                <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> {check.warning}
              </p>
            )}
          </Field>
          <Field
            id="event-property"
            label="Property"
            error={errors.property}
            hint={properties.length > 0 ? `This event carries ${properties.join(", ")}.` : undefined}
          >
            <Input id="event-property" value={draft.property} onChange={(e) => change({ property: e.target.value })} />
          </Field>
          <Field id="event-threshold" label="Drift threshold (percent from baseline)" error={errors.threshold}>
            <Input id="event-threshold" inputMode="decimal" value={draft.threshold} onChange={(e) => change({ threshold: e.target.value })} />
          </Field>
          <PickList
            label="Status"
            value={draft.status}
            onChange={(value) => change({ status: value as EventStatus })}
            options={EVENT_STATUSES.map((s) => ({ value: s, label: s }))}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save event</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
