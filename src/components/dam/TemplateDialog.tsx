/** FR-6.3.04. A template: its sizes, and the text areas each size holds. */

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  TEXT_FIELDS, areaCapacity, blankArea, blankSize, validateTemplateDraft,
  type TemplateDraft, type TemplateSize, type TemplateTextArea, type TextFieldId, type VariantTemplate,
} from "@/data/enterprise/dam";
import type { DraftErrors } from "@/data/enterprise/programs";
import { hasErrors, type DamEnv } from "./useDamEnv";

const ENTERPRISE = "enterprise";

function NumberBox(props: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <Input
      type="number"
      min={0}
      className="h-8 w-20"
      aria-label={props.label}
      placeholder={props.label.split(" ").pop()}
      value={props.value || ""}
      onChange={(e) => props.onChange(Number(e.target.value))}
    />
  );
}

function AreaRow(props: {
  name: string;
  area: TemplateTextArea;
  onChange: (patch: Partial<TemplateTextArea>) => void;
  onRemove: () => void;
}) {
  const { name, area, onChange, onRemove } = props;
  return (
    <div className="flex flex-wrap items-center gap-2 pl-4">
      <Select value={area.field} onValueChange={(field) => onChange({ field: field as TextFieldId })}>
        <SelectTrigger className="h-8 w-40" aria-label={`${name} field`}><SelectValue /></SelectTrigger>
        <SelectContent>
          {TEXT_FIELDS.map((f) => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <NumberBox label={`${name} width`} value={area.width} onChange={(width) => onChange({ width })} />
      <NumberBox label={`${name} height`} value={area.height} onChange={(height) => onChange({ height })} />
      <NumberBox label={`${name} font`} value={area.fontPx} onChange={(fontPx) => onChange({ fontPx })} />
      <span className="text-xs text-muted-foreground">Fits {areaCapacity(area)} characters</span>
      <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${name}`} onClick={onRemove}>
        <Trash2 className="h-3 w-3" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function TemplateDialog({ env, template, onClose }: { env: DamEnv; template?: VariantTemplate; onClose: () => void }) {
  const [draft, setDraft] = useState<TemplateDraft>(() => ({
    name: template?.name ?? "",
    brandId: template?.brandId ?? "",
    sizes: template?.sizes ?? [blankSize("SZ-1", "web")],
  }));
  const [errors, setErrors] = useState<DraftErrors>({});
  const channels = env.channelOptionsFor(draft.brandId);

  const setSize = (index: number, patch: Partial<TemplateSize>) =>
    setDraft((d) => ({ ...d, sizes: d.sizes.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  const setArea = (sizeIndex: number, areaIndex: number, patch: Partial<TemplateTextArea>) =>
    setSize(sizeIndex, { areas: draft.sizes[sizeIndex].areas.map((a, i) => (i === areaIndex ? { ...a, ...patch } : a)) });
  const addSize = () =>
    setDraft((d) => ({ ...d, sizes: [...d.sizes, blankSize(`SZ-${d.sizes.length + 1}`, channels[0]?.value ?? "web")] }));

  const save = () => {
    const found = validateTemplateDraft(draft);
    setErrors(found);
    if (hasErrors(found)) return;
    env.saveTemplate(draft, template);
    toast.success(`${draft.name.trim()} saved`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{template ? `Edit ${template.name}` : "New template"}</DialogTitle>
          <DialogDescription>Sizes and text areas are in pixels. Text that exceeds an area's capacity is flagged when variants are generated.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="dam-template-name" label="Template name" error={errors.name}>
              <Input id="dam-template-name" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
            </Field>
            <PickList
              label="Owner scope"
              value={draft.brandId || ENTERPRISE}
              onChange={(value) => setDraft((d) => ({ ...d, brandId: value === ENTERPRISE ? "" : value }))}
              options={[{ value: ENTERPRISE, label: "Enterprise, every brand" }, ...env.brandOptions]}
            />
          </div>
          {draft.sizes.map((size, index) => {
            const name = `Size ${index + 1}`;
            return (
              <div key={size.id} className="space-y-2 rounded-md border p-2" data-testid="dam-template-size">
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="h-8 w-44" aria-label={`${name} name`} placeholder="Size name" value={size.label} onChange={(e) => setSize(index, { label: e.target.value })} />
                  <NumberBox label={`${name} width`} value={size.width} onChange={(width) => setSize(index, { width })} />
                  <NumberBox label={`${name} height`} value={size.height} onChange={(height) => setSize(index, { height })} />
                  <Select value={size.channelKind} onValueChange={(channelKind) => setSize(index, { channelKind })}>
                    <SelectTrigger className="h-8 w-44" aria-label={`${name} channel`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {channels.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${name}`}
                    onClick={() => setDraft((d) => ({ ...d, sizes: d.sizes.filter((_, i) => i !== index) }))}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </Button>
                </div>
                {size.areas.map((area, areaIndex) => (
                  <AreaRow
                    key={areaIndex}
                    name={`${name} area ${areaIndex + 1}`}
                    area={area}
                    onChange={(patch) => setArea(index, areaIndex, patch)}
                    onRemove={() => setSize(index, { areas: size.areas.filter((_, i) => i !== areaIndex) })}
                  />
                ))}
                <Button type="button" variant="ghost" size="sm" className="ml-3" onClick={() => setSize(index, { areas: [...size.areas, blankArea()] })}>
                  <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add text area
                </Button>
              </div>
            );
          })}
          {errors.sizes && <p className="text-xs text-destructive">{errors.sizes}</p>}
          <Button type="button" variant="outline" size="sm" onClick={addSize}>
            <Plus className="mr-1 h-3 w-3" aria-hidden="true" /> Add size
          </Button>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save template</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
