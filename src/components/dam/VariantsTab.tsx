/**
 * FR-6.3.04. Templates, the generator, and the two lists it feeds. A variant whose
 * text overflows is flagged and held back; only a variant that fits is listed.
 */

import { useState } from "react";
import { LayoutTemplate, Layers, Plus } from "lucide-react";
import { toast } from "sonner";

import { BlockNote } from "@/components/guardrails/shared";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { DataList, type Column } from "@/components/programs/DataList";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  TEMPLATE_OWNER_ROLE, areaFits, flaggedVariants, generatorMasters, listedVariants, overflowsOf, pickerPreview, templateFields,
  templatesForBrand, textFieldLabel, validateGeneratorDraft, variantDecisionBlock,
  type AssetVariant, type TemplateTextArea, type TextFieldId, type VariantTemplate, type VariantTexts,
} from "@/data/enterprise/dam";
import type { DraftErrors } from "@/data/enterprise/programs";
import { fmtDateShort, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DesignThumb } from "@/components/platform/DesignPreview";
import { variantFormat } from "./previewRules";
import { VariantPreviewDialog } from "./previews";
import { VariantBadge } from "./shared";
import { TemplateDialog } from "./TemplateDialog";
import { hasErrors, type DamEnv } from "./useDamEnv";
import { OVERRIDE_BLOCKED, ownerScopeOf } from "@/data/enterprise/accessOwnerScope";

/** Each text area's count against its capacity, as the text changes. */
function FitList({ label, areas, texts }: { label: string; areas: readonly TemplateTextArea[]; texts: VariantTexts }) {
  return (
    <li className="text-xs" data-testid="dam-fit">
      <span className="font-medium">{label}: </span>
      {areaFits(areas, texts).map((fit) => (
        <span key={fit.field} className={cn("mr-3 tabular-nums", fit.over > 0 ? "text-destructive" : "text-muted-foreground")}>
          {textFieldLabel(fit.field)} {fit.length}/{fit.capacity}{fit.over > 0 ? `, over by ${fit.over}` : ""}
        </span>
      ))}
    </li>
  );
}

function Generator({ env }: { env: DamEnv }) {
  const masters = generatorMasters(pickerPreview(env.reachable, undefined, ""), env.myBrandIds);
  const [masterId, setMasterId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [texts, setTexts] = useState<VariantTexts>({});
  const [errors, setErrors] = useState<DraftErrors>({});
  const master = masters.find((m) => m.id === masterId);
  const options = master ? templatesForBrand(env.scopedTemplates, master.brandId) : [];
  const template = options.find((t) => t.id === templateId);

  const generate = () => {
    const found = validateGeneratorDraft(masterId, template, texts);
    setErrors(found);
    if (hasErrors(found) || !master || !template) return;
    const made = env.generate(master, template, texts);
    const flagged = flaggedVariants(made).length;
    if (flagged > 0) toast.warning(`${plural(flagged, "variant")} flagged for overflow and held back from the approval list`);
    else toast.success(`${plural(made.length, "variant")} listed for approval`);
  };

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <p className="text-sm font-medium">Generate variants from a master</p>
        <ErrorSummary errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <PickList
            label="Master asset"
            value={masterId}
            onChange={(id) => { setMasterId(id); setTemplateId(""); }}
            options={masters.map((m) => ({ value: m.id, label: `${m.id} ${m.name}` }))}
            error={errors.master}
            hint="Only an approved, in-date asset can be a master."
          />
          <PickList
            label="Template"
            value={templateId}
            onChange={setTemplateId}
            options={options.map((t) => ({ value: t.id, label: t.name }))}
            error={errors.template}
            hint={master ? "Enterprise templates and this brand's own." : "Choose a master first."}
          />
        </div>
        {template && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              {templateFields(template).map((field: TextFieldId) => (
                <Field key={field} id={`dam-text-${field}`} label={textFieldLabel(field)} error={errors[field]}>
                  <Input id={`dam-text-${field}`} value={texts[field] ?? ""} onChange={(e) => setTexts((t) => ({ ...t, [field]: e.target.value }))} />
                </Field>
              ))}
            </div>
            <ul className="space-y-0.5">
              {template.sizes.map((size) => <FitList key={size.id} label={`${size.label} ${size.width} x ${size.height}`} areas={size.areas} texts={texts} />)}
            </ul>
          </>
        )}
        <Button size="sm" onClick={generate}>Generate variants</Button>
      </CardContent>
    </Card>
  );
}

function FixDialog({ env, variant, onClose }: { env: DamEnv; variant: AssetVariant; onClose: () => void }) {
  const [texts, setTexts] = useState<VariantTexts>(variant.texts);
  const still = overflowsOf(areaFits(variant.areas, texts));
  const save = () => {
    const { status } = env.refit(variant, texts);
    if (status === "Flagged") toast.warning(`${variant.id} still overflows`);
    else toast.success(`${variant.id} listed for approval`);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Fix {variant.id}</DialogTitle>
          <DialogDescription>{variant.sizeLabel}, {variant.width} x {variant.height}. It is listed for approval once its text fits.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {variant.areas.map((area) => (
            <Field key={area.field} id={`dam-fix-${area.field}`} label={textFieldLabel(area.field)}>
              <Input id={`dam-fix-${area.field}`} value={texts[area.field] ?? ""} onChange={(e) => setTexts((t) => ({ ...t, [area.field]: e.target.value }))} />
            </Field>
          ))}
          <ul><FitList label="Fit" areas={variant.areas} texts={texts} /></ul>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{still.length > 0 ? "Save, still flagged" : "Save and list"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Flagged({ env, onPreview }: { env: DamEnv; onPreview: (id: string) => void }) {
  const [fixing, setFixing] = useState<AssetVariant | null>(null);
  const rows = flaggedVariants(env.scopedVariants);
  if (rows.length === 0) return null;
  return (
    <BlockNote title={`${plural(rows.length, "variant")} flagged before listing`} testId="dam-flagged">
      <ul className="space-y-1">
        {rows.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-2" data-testid="dam-flagged-row" data-row-id={v.id}>
            <span className="font-mono">{v.id}</span> {v.sizeLabel}:
            {v.overflows.map((o) => <span key={o.field}>{textFieldLabel(o.field)} is {o.length} characters, the area fits {o.capacity}.</span>)}
            <Button variant="ghost" size="sm" aria-label={`Preview ${v.id}`} onClick={() => onPreview(v.id)}>Preview</Button>
            {env.canGenerate && <Button variant="outline" size="sm" aria-label={`Fix ${v.id}`} onClick={() => setFixing(v)}>Fix text</Button>}
          </li>
        ))}
      </ul>
      {fixing && <FixDialog env={env} variant={fixing} onClose={() => setFixing(null)} />}
    </BlockNote>
  );
}

export function VariantsTab({ env }: { env: DamEnv }) {
  const [editing, setEditing] = useState<VariantTemplate | "new" | null>(null);
  /* Held by id, so the preview shows the variant as it is now, after a fix or a decision. */
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewing = env.scopedVariants.find((v) => v.id === previewId);
  const masterBrand = (v: AssetVariant) => env.viewOf(v.masterAssetId)?.brandId ?? "";
  const textOf = (v: AssetVariant) => Object.values(v.texts).join(" / ");
  const sizeText = (t: VariantTemplate) => t.sizes.map((s) => `${s.label} ${s.width} x ${s.height}`).join(", ");
  const areaCount = (t: VariantTemplate) => t.sizes.reduce((sum, s) => sum + s.areas.length, 0);

  const decide = (variant: AssetVariant, status: "Approved" | "Rejected") => {
    const blocked = variantDecisionBlock(variant);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    env.decideVariant(variant, status);
    toast.success(`${variant.id} ${status.toLowerCase()}`);
  };

  const templateColumns: Column<VariantTemplate>[] = [
    { key: "name", label: "Template", cell: (t) => <><span className="block">{t.name}</span><span className="font-mono text-xs text-muted-foreground">{t.id}</span></>, sort: (t) => t.name, csv: (t) => `${t.id} ${t.name}` },
    { key: "scope", label: "Owner scope", cell: (t) => (t.brandId ? `${t.ownerScope}: ${env.brandName(t.brandId)}` : t.ownerScope), sort: (t) => t.ownerScope, csv: (t) => t.ownerScope },
    { key: "sizes", label: "Sizes", cell: sizeText, csv: sizeText },
    { key: "areas", label: "Text areas", cell: areaCount, sort: areaCount, csv: areaCount, right: true },
    { key: "owner", label: "Template owner", cell: (t) => env.personName(t.ownerStakeholderId), csv: (t) => env.personName(t.ownerStakeholderId) },
    {
      key: "edit",
      label: "Actions",
      cell: (t) => (env.canEditTemplateFor(t)
        ? <Button variant="ghost" size="sm" aria-label={`Edit ${t.id}`} onClick={() => setEditing(t)}>Edit</Button>
        : <span className="text-xs text-muted-foreground">{ownerScopeOf(t) === "Enterprise" ? OVERRIDE_BLOCKED : "View only"}</span>),
    },
  ];

  const variantColumns: Column<AssetVariant>[] = [
    {
      key: "thumb",
      label: "Preview",
      cell: (v) => (
        <button
          type="button"
          className="block rounded-md transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Preview ${v.id}`}
          onClick={() => setPreviewId(v.id)}
        >
          {/* Seeded by the master, so a variant wears its master's artwork. */}
          <DesignThumb format={variantFormat(v.channelKind)} seed={v.masterAssetId} className="aspect-auto h-10 w-14" />
        </button>
      ),
    },
    { key: "id", label: "Variant", cell: (v) => <span className="font-mono text-xs">{v.id}</span>, sort: (v) => v.id, csv: (v) => v.id },
    { key: "master", label: "Master", cell: (v) => `${v.masterAssetId} v${v.masterVersion}`, sort: (v) => v.masterAssetId, csv: (v) => `${v.masterAssetId} v${v.masterVersion}` },
    { key: "size", label: "Size", cell: (v) => `${v.sizeLabel} ${v.width} x ${v.height}`, sort: (v) => v.sizeLabel, csv: (v) => `${v.sizeLabel} ${v.width} x ${v.height}` },
    { key: "channel", label: "Channel", cell: (v) => env.channelName(v.channelKind), csv: (v) => env.channelName(v.channelKind) },
    { key: "text", label: "Text", cell: (v) => <span className="block max-w-sm truncate" title={textOf(v)}>{textOf(v)}</span>, csv: textOf },
    { key: "status", label: "Status", cell: (v) => <VariantBadge status={v.status} />, sort: (v) => v.status, csv: (v) => v.status },
    { key: "generated", label: "Generated", cell: (v) => fmtDateShort(v.generatedOn), sort: (v) => v.generatedOn, csv: (v) => v.generatedOn },
    {
      key: "actions",
      label: "Actions",
      cell: (v) => (env.canApproveVariantFor(masterBrand(v)) && v.status === "Waiting for approval" ? (
        <div className="flex gap-1">
          <Button size="sm" aria-label={`Approve ${v.id}`} onClick={() => decide(v, "Approved")}>Approve</Button>
          <Button variant="outline" size="sm" aria-label={`Reject ${v.id}`} onClick={() => decide(v, "Rejected")}>Reject</Button>
        </div>
      ) : null),
    },
  ];

  return (
    <div className="space-y-4">
      <DataList
        id="dam-templates"
        rows={env.scopedTemplates}
        columns={templateColumns}
        text={(t) => `${t.id} ${t.name} ${sizeText(t)}`}
        actions={env.canManageTemplates ? <Button size="sm" onClick={() => setEditing("new")}><Plus className="mr-1 h-3 w-3" aria-hidden="true" /> New template</Button> : undefined}
        empty={
          <EmptyState
            icon={LayoutTemplate}
            title="A template sets the sizes and text areas variants are generated into."
            {...(env.canManageTemplates ? { action: { label: "New template", onClick: () => setEditing("new") } } : {})}
          />
        }
      />
      {env.canGenerate && <Generator env={env} />}
      <Flagged env={env} onPreview={setPreviewId} />
      <div className="space-y-2">
        <p className="text-sm font-medium">Variants for approval</p>
        <p className="text-xs text-muted-foreground">Decided by the template owner: the {TEMPLATE_OWNER_ROLE} of the master's brand.</p>
        <DataList
          id="dam-variants"
          rows={listedVariants(env.scopedVariants)}
          columns={variantColumns}
          text={(v) => `${v.id} ${v.masterAssetId} ${v.sizeLabel} ${textOf(v)}`}
          statusOf={(v) => v.status}
          statusLabel="statuses"
          empty={<EmptyState icon={Layers} title="Generated variants that fit their text areas are listed here for approval." />}
        />
      </div>
      {editing && <TemplateDialog env={env} template={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {previewing && <VariantPreviewDialog env={env} variant={previewing} onClose={() => setPreviewId(null)} />}
    </div>
  );
}
