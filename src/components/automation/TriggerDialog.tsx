/** FR-7.2.01. Create or edit a trigger. No event source, no save. */

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  MESSAGE_CHANNELS, emptyTriggerDraft, eventSourceOptions, hasErrors, personaIdsFor, triggerTypesFor,
  validateTriggerDraft,
  type DraftErrors, type MessageChannel, type Trigger, type TriggerDraft, type TriggerStatus,
} from "@/data/enterprise/automation";
import { nextId } from "@/store/DataStore";
import { ErrorSummary, Field, Note, PickList } from "./shared";
import type { AutomationEnv } from "./useAutomationEnv";

const ALL_PRODUCTS = "all";

export function TriggerDialog(props: { env: AutomationEnv; trigger?: Trigger; onClose: () => void }) {
  const { env, trigger, onClose } = props;
  const [draft, setDraft] = useState<TriggerDraft>(() => trigger ?? emptyTriggerDraft(env.scope.brandId));
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<TriggerDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const model = draft.brandId ? env.funnelModelOf(draft.brandId) : null;
  const types = model ? triggerTypesFor(model, env.edb) : [];
  const personas = draft.brandId ? personaIdsFor(draft.brandId, draft.typeId, env.context) : [];
  const products = env.edb.products.filter((p) => p.brandId === draft.brandId);

  const save = () => {
    const found = validateTriggerDraft(draft, model, env.connectors.records);
    setErrors(found);
    if (hasErrors(found)) return;
    const record = { ...draft, name: draft.name.trim(), message: draft.message.trim() };
    if (trigger) env.triggers.updateIn(trigger.id, record);
    else env.triggers.createIn({ ...record, id: nextId(env.triggers.records, "TRG-") });
    if (!env.held) toast.success(trigger ? "Trigger saved" : "Trigger added");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{trigger ? `Edit ${trigger.name}` : "New trigger"}</DialogTitle>
          <DialogDescription>A trigger belongs to one brand and one persona, and needs an event source to save.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <Field id="trigger-name" label="Name" error={errors.name}>
            <Input id="trigger-name" value={draft.name} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId, typeId: "", personaId: "", productId: "" })}
              options={env.scopedBrands.map((b) => ({ value: b.id, label: b.name }))}
              error={errors.brandId}
            />
            <PickList
              label="Product"
              value={draft.productId || ALL_PRODUCTS}
              onChange={(value) => change({ productId: value === ALL_PRODUCTS ? "" : value })}
              options={[{ value: ALL_PRODUCTS, label: "All products" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
            />
            <PickList
              label="Trigger type"
              value={draft.typeId}
              onChange={(typeId) => change({ typeId, personaId: "" })}
              options={types.map((t) => ({ value: t.id, label: `${t.family}: ${t.name}` }))}
              placeholder={model ? "Choose a type" : "Choose a brand first"}
              error={errors.typeId}
            />
            <PickList
              label="Persona"
              value={draft.personaId}
              onChange={(personaId) => change({ personaId })}
              options={personas.map((id) => ({ value: id, label: env.personaName(id) }))}
              placeholder={personas.length > 0 ? "Choose a persona" : "No persona on this brand yet"}
              error={errors.personaId}
            />
            <PickList
              label="Event source"
              value={draft.eventSource}
              onChange={(eventSource) => change({ eventSource })}
              options={eventSourceOptions(env.connectors.records).map((c) => ({ value: c.id, label: `${c.name} (${c.status})` }))}
              placeholder="Choose an event source"
              error={errors.eventSource}
            />
            <PickList
              label="Channel"
              value={draft.channel}
              onChange={(channel) => change({ channel: channel as MessageChannel })}
              options={MESSAGE_CHANNELS.map((c) => ({ value: c, label: c }))}
            />
          </div>
          <Field id="trigger-message" label="Message" error={errors.message}>
            <Input id="trigger-message" value={draft.message} onChange={(e) => change({ message: e.target.value })} />
          </Field>
          <PickList
            label="Status"
            value={draft.status}
            onChange={(status) => change({ status: status as TriggerStatus })}
            options={[{ value: "Active", label: "Active" }, { value: "Paused", label: "Paused" }]}
          />
          {model === "mixed" && <Note>This is a mixed brand, so both B2C and B2B trigger types are on offer.</Note>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save trigger</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
