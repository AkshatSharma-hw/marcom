/** The content model's forms: a new type, a field, and the delete check. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  FIELD_KINDS, deleteFieldPatch, draftFromField, emptyFieldDraft, emptyTypeDraft, fieldDeleteDecision, fieldFromDraft,
  typeFromDraft, upsertFieldPatch, validateFieldDraft, validateTypeDraft,
  type ContentField, type ContentTypeDef, type DxpErrors, type FieldDraft, type FieldKind, type TypeDraft,
} from "@/data/enterprise/dxp";

import type { DxpEnv } from "./useDxpEnv";

const hasErrors = (errors: DxpErrors): boolean => Object.values(errors).some(Boolean);

export function TypeDialog({ env, onClose, onCreated }: { env: DxpEnv; onClose: () => void; onCreated: (id: string) => void }) {
  const [draft, setDraft] = useState<TypeDraft>(emptyTypeDraft);
  const [errors, setErrors] = useState<DxpErrors>({});
  const change = (patch: Partial<TypeDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = () => {
    const found = validateTypeDraft(draft, env.types.records);
    setErrors(found);
    if (hasErrors(found)) return;
    const created = typeFromDraft(draft);
    env.types.createIn(created);
    toast.success(`${created.name} added, shared with every brand`);
    onCreated(created.id);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New content type</DialogTitle>
          <DialogDescription>It starts with a title, summary and body, and every brand can use it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="dxp-type-name" label="Name" error={errors.name}>
            <Input id="dxp-type-name" value={draft.name} aria-invalid={Boolean(errors.name)} onChange={(e) => change({ name: e.target.value })} />
          </Field>
          <Field id="dxp-type-description" label="Description">
            <Input id="dxp-type-description" value={draft.description} onChange={(e) => change({ description: e.target.value })} />
          </Field>
          <Field id="dxp-type-b2b" label="Reads as for B2B brands" hint="Leave empty to use the name.">
            <Input id="dxp-type-b2b" value={draft.readsAsB2B} onChange={(e) => change({ readsAsB2B: e.target.value })} />
          </Field>
          <Field id="dxp-type-b2c" label="Reads as for B2C brands" hint="Leave empty to use the name.">
            <Input id="dxp-type-b2c" value={draft.readsAsB2C} onChange={(e) => change({ readsAsB2C: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Add content type</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FieldDialog(props: { env: DxpEnv; type: ContentTypeDef; editing?: ContentField; onClose: () => void }) {
  const { env, type, editing, onClose } = props;
  const [draft, setDraft] = useState<FieldDraft>(() => (editing ? draftFromField(editing) : emptyFieldDraft()));
  const [errors, setErrors] = useState<DxpErrors>({});
  const change = (patch: Partial<FieldDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = () => {
    const found = validateFieldDraft(draft, type, editing?.key);
    setErrors(found);
    if (hasErrors(found)) return;
    env.types.updateIn(type.id, upsertFieldPatch(type, fieldFromDraft(draft, editing)));
    toast.success(editing ? `${draft.label} updated` : `${draft.label} added to ${type.name}`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.label}` : `Add a field to ${type.name}`}</DialogTitle>
          <DialogDescription>Making a field required blocks the next publish of any entry that leaves it empty. Live versions stay up.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <Field id="dxp-field-label" label="Label" error={errors.label}>
            <Input id="dxp-field-label" value={draft.label} aria-invalid={Boolean(errors.label)} onChange={(e) => change({ label: e.target.value })} />
          </Field>
          <Field id="dxp-field-key" label="Key" error={errors.key} hint={editing ? "The key cannot change, because entries store values under it." : "What entries store the value under."}>
            <Input id="dxp-field-key" value={draft.key} disabled={Boolean(editing)} aria-invalid={Boolean(errors.key)} onChange={(e) => change({ key: e.target.value })} />
          </Field>
          <PickList
            label="Kind"
            value={draft.kind}
            onChange={(kind) => change({ kind: kind as FieldKind })}
            options={FIELD_KINDS.map((kind) => ({ value: kind, label: kind }))}
          />
          {draft.kind === "Reference" && (
            <PickList
              label="Points at"
              value={draft.referenceTypeId}
              onChange={(referenceTypeId) => change({ referenceTypeId })}
              options={env.types.records.map((t) => ({ value: t.id, label: t.name }))}
              error={errors.referenceTypeId}
            />
          )}
          {(draft.kind === "Short text" || draft.kind === "Long text") && (
            <Field id="dxp-field-max" label="Maximum length" error={errors.maxLength} hint="Leave empty for no limit.">
              <Input id="dxp-field-max" inputMode="numeric" value={draft.maxLength} aria-invalid={Boolean(errors.maxLength)} onChange={(e) => change({ maxLength: e.target.value })} />
            </Field>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={draft.required} onCheckedChange={(on) => change({ required: on === true })} />
            Required to publish
          </label>
          {draft.kind === "Long text" && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={draft.personalised} onCheckedChange={(on) => change({ personalised: on === true })} />
              Takes a block per persona
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{editing ? "Save field" : "Add field"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** FR-6.2.01. Refuses a field in use and offers deprecation. Otherwise it asks first. */
export function FieldDeleteDialog(props: {
  env: DxpEnv;
  type: ContentTypeDef;
  target: ContentField;
  onClose: () => void;
  onDeprecate: () => void;
}) {
  const { env, type, target, onClose, onDeprecate } = props;
  const decision = fieldDeleteDecision(type, target.key, env.entries.records);

  const remove = () => {
    const patch = deleteFieldPatch(type, target.key, env.entries.records);
    if (!patch) return;
    env.types.updateIn(type.id, patch);
    toast.success(`${target.label} deleted`);
    onClose();
  };

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{decision.allowed ? `Delete ${target.label}?` : `${target.label} cannot be deleted`}</AlertDialogTitle>
          <AlertDialogDescription>
            {decision.allowed
              ? "No entry uses this field, so nothing is lost. This cannot be undone."
              : `${decision.reason}${decision.offerDeprecation ? " Deprecate it instead: entries keep their values, and new entries no longer show the field." : ""}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {decision.usedBy.length > 0 && (
          <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-muted-foreground" data-testid="field-used-by">
            {decision.usedBy.map((entry) => <li key={entry.id}>{entry.title} ({env.brandName(entry.brandId)})</li>)}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{decision.allowed ? "Cancel" : "Close"}</AlertDialogCancel>
          {decision.allowed && <AlertDialogAction onClick={remove}>Delete field</AlertDialogAction>}
          {decision.offerDeprecation && <AlertDialogAction onClick={onDeprecate}>Deprecate instead</AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
