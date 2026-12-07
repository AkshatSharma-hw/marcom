/** FR-3.3.01. Typed fields, which exist only where a brand has no event data. */

import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  TYPED_FIELDS, typedEntryBlockers, typedRecordId, type PersonaView, type TypedBehaviour, type TypedFieldId,
} from "@/data/enterprise/personas";
import { TODAY } from "@/data/selectors/campaignSelectors";
import type { PersonasEnv } from "./usePersonasEnv";

export function TypedBehaviourDialog(props: { env: PersonasEnv; view: PersonaView; brandId: string; onClose: () => void }) {
  const { env, view, brandId, onClose } = props;
  const id = typedRecordId(view.id, brandId);
  const existing = env.typed.records.find((t) => t.id === id);
  const [values, setValues] = useState<TypedBehaviour["values"]>(existing?.values ?? {});
  const blockers = typedEntryBlockers(view.id, brandId, env.ctx);
  const set = (field: TypedFieldId, value: string) => setValues((current) => ({ ...current, [field]: value }));

  const save = () => {
    if (blockers.length > 0) return;
    const patch = { values, enteredByStakeholderId: env.actorId, enteredOn: TODAY };
    if (existing) env.typed.updateIn(id, patch);
    else env.typed.createIn({ ...patch, id, personaId: view.id, brandId });
    toast.success("Behaviour saved", { description: "Event data will replace these fields once it exists." });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Type behaviour</DialogTitle>
          <DialogDescription>{view.persona.name} on {env.brandName(brandId)}. Event data replaces these fields as soon as it exists.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {TYPED_FIELDS.map((field) => (
            <Field key={field.id} id={`typed-${field.id}`} label={field.label}>
              {field.id === "summary" ? (
                <Textarea id={`typed-${field.id}`} rows={3} value={values[field.id] ?? ""} onChange={(e) => set(field.id, e.target.value)} />
              ) : (
                <Input id={`typed-${field.id}`} value={values[field.id] ?? ""} onChange={(e) => set(field.id, e.target.value)} />
              )}
            </Field>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={blockers.length > 0}>Save behaviour</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
