/** Creating content: the existing content studio can only read it. */

import { useState } from "react";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  emptyEntryDraft, modelReading, personasFor, readingOf, validateEntryDraft, type DxpErrors, type EntryDraft,
} from "@/data/enterprise/dxp";
import { SUPPORTED_LOCALES } from "@/lib/i18n";

import type { DxpEnv } from "./useDxpEnv";

export function NewEntryDialog({ env, onClose, onCreated }: { env: DxpEnv; onClose: () => void; onCreated: (id: string) => void }) {
  const [draft, setDraft] = useState<EntryDraft>(() => emptyEntryDraft(env.scopeBrandId ?? ""));
  const [errors, setErrors] = useState<DxpErrors>({});
  const change = (patch: Partial<EntryDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const model = draft.brandId ? env.modelOf(draft.brandId) : null;
  const personas = model ? personasFor(model, env.market.personas) : [];

  const submit = () => {
    const found = validateEntryDraft(draft);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    onCreated(env.createEntry(draft));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New entry</DialogTitle>
          <DialogDescription>It starts as a draft. Content types are shared, the entry belongs to one brand.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="dxp-new-title" label="Title" error={errors.title}>
            <Input id="dxp-new-title" value={draft.title} aria-invalid={Boolean(errors.title)} onChange={(e) => change({ title: e.target.value })} />
          </Field>
          <PickList
            label="Brand"
            value={draft.brandId}
            onChange={(brandId) => change({ brandId, personaIds: [] })}
            options={env.scopedBrands.map((b) => ({ value: b.id, label: b.name }))}
            error={errors.brandId}
          />
          <PickList
            label="Content type"
            value={draft.typeId}
            onChange={(typeId) => change({ typeId })}
            options={env.types.records.map((t) => ({ value: t.id, label: model ? readingOf(t, model) : t.name }))}
            error={errors.typeId}
            hint={model ? modelReading(model) : undefined}
          />
          <PickList
            label="Language"
            value={draft.locale}
            onChange={(locale) => change({ locale })}
            options={[...new Set([draft.locale, ...SUPPORTED_LOCALES.map((l) => l.code)])].map((code) => ({ value: code, label: code }))}
          />
          {personas.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Personas</legend>
              {personas.map((persona) => (
                <label key={persona.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={draft.personaIds.includes(persona.id)}
                    onCheckedChange={(on) =>
                      change({ personaIds: on ? [...draft.personaIds, persona.id] : draft.personaIds.filter((id) => id !== persona.id) })
                    }
                  />
                  {env.personaName(persona.id)}
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Create entry</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
