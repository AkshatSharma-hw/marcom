/** FR-X1.04. Records the type, the identity check and the deadline. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  IDENTITY_METHODS, IDENTITY_STATES, REQUEST_TYPES, defaultDueOn, emptyRequestDraft, personName, requestFromDraft,
  statutoryDays, validateRequestDraft, type RequestDraft,
} from "@/data/enterprise/privacy";
import type { PrivacyEnv } from "./usePrivacyEnv";

const asOptions = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

export function RequestFormDialog({ env, onClose }: { env: PrivacyEnv; onClose: () => void }) {
  const { clock, names, scopedPeople, input } = env;
  const [draft, setDraft] = useState<RequestDraft>(() => emptyRequestDraft(clock.today));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const change = (patch: Partial<RequestDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const person = scopedPeople.find((p) => p.id === draft.individualId);
  const personBrands = input.relationships
    .filter((r) => r.individualId === draft.individualId && env.brandIds.includes(r.brandId))
    .map((r) => r.brandId);
  const brandOptions = personBrands.length > 0 ? personBrands : env.brandIds;

  const pickPerson = (individualId: string) => {
    const picked = scopedPeople.find((p) => p.id === individualId);
    const brandId = input.relationships.find((r) => r.individualId === individualId && env.brandIds.includes(r.brandId))?.brandId;
    change({
      individualId,
      brandId: brandId ?? draft.brandId,
      dueOn: picked ? defaultDueOn(draft.receivedOn, picked.regionId) : draft.dueOn,
    });
  };

  const save = () => {
    const found = validateRequestDraft(draft, input.individuals, clock.today);
    setErrors(found);
    if (Object.values(found).some(Boolean) || !person) return;
    const id = env.requests.createIn(requestFromDraft(draft, person, env.actorId), "DSR-");
    toast.success(`Request ${id} logged`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>Log a data subject request</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PickList
              label="Person"
              value={draft.individualId}
              onChange={pickPerson}
              error={errors.individualId}
              options={scopedPeople.map((p) => ({ value: p.id, label: personName(p) }))}
            />
            <PickList label="Request type" value={draft.type} onChange={(type) => change({ type })} error={errors.type} options={asOptions(REQUEST_TYPES)} />
            <PickList
              label="Brand"
              value={draft.brandId}
              onChange={(brandId) => change({ brandId })}
              error={errors.brandId}
              options={brandOptions.map((id) => ({ value: id, label: names.brandName(id) }))}
            />
            <PickList
              label="Identity check method"
              value={draft.identityMethod}
              onChange={(identityMethod) => change({ identityMethod })}
              error={errors.identityMethod}
              options={asOptions(IDENTITY_METHODS)}
            />
            <PickList
              label="Identity check result"
              value={draft.identityCheck}
              onChange={(identityCheck) => change({ identityCheck })}
              options={asOptions(IDENTITY_STATES)}
            />
            <Field id="request-received" label="Received on" error={errors.receivedOn}>
              <Input id="request-received" type="date" value={draft.receivedOn} onChange={(e) => change({ receivedOn: e.target.value })} />
            </Field>
            <Field
              id="request-due"
              label="Deadline"
              error={errors.dueOn}
              hint={person ? `${statutoryDays(person.regionId)} days from receipt in ${names.marketName(person.regionId)}.` : "Set from the person's market."}
            >
              <Input id="request-due" type="date" value={draft.dueOn} onChange={(e) => change({ dueOn: e.target.value })} />
            </Field>
          </div>
          <Field id="request-details" label="Details" error={errors.details}>
            <Textarea id="request-details" rows={2} value={draft.details} onChange={(e) => change({ details: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Log request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
