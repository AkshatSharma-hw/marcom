/**
 * FR-6.2.02. Form-based editing beside a live preview. A blocked publish lists
 * what is missing at the top and highlights each field, and the list shrinks as
 * the fields are filled in.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ExternalLink, FileText } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { RecordAuditTrail } from "@/components/marcomm/RecordAuditTrail";
import { CardHeading } from "@/components/platform/CardHeading";
import { ErrorSummary, Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ContentEntry } from "@/data/enterprise/channelCreative";
import {
  ASSET_REFERENCE, DESCRIPTION_LIMIT, PUBLISHED_SAVE_NOTE, brandPersonaIds, heroAssetChoices, SEO_KEYS, TITLE_LIMIT, formFrom, formIsDirty, isEditable, personaKey, personasFor, readingOf,
  saveNeedsReview, seoCheck, validateForm,
  type ContentField, type DxpErrors, type EntryForm, type PageRecord,
} from "@/data/enterprise/dxp";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { EntryPreview } from "./EntryPreview";
import { BlockList, HIGHLIGHT, StateBadge, WarningLine } from "./shared";
import type { DxpEnv } from "./useDxpEnv";
import { WorkflowPanel } from "./WorkflowPanel";

const NO_REFERENCE = "none";

function FieldInput(props: {
  target: ContentField;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled: boolean;
  options: { value: string; label: string }[];
}) {
  const { target, label, value, onChange, error, disabled, options } = props;
  const id = `dxp-field-${label.replace(/\W+/g, "-").toLowerCase()}`;
  const shared = {
    id,
    disabled,
    value,
    "aria-invalid": Boolean(error),
    "data-field": target.key,
    className: cn(error && HIGHLIGHT),
  };
  const heading = `${label}${target.required ? " (required)" : ""}${target.deprecated ? " (deprecated)" : ""}`;
  const hint = target.maxLength > 0 ? `${value.length} of ${target.maxLength} characters` : undefined;
  return (
    <Field id={id} label={heading} error={error} hint={hint}>
      {target.kind === "Long text" && <Textarea {...shared} rows={target.key === "body" ? 6 : 3} onChange={(e) => onChange(e.target.value)} />}
      {target.kind === "Short text" && <Input {...shared} onChange={(e) => onChange(e.target.value)} />}
      {target.kind === "URL" && <Input {...shared} inputMode="url" placeholder="https://" onChange={(e) => onChange(e.target.value)} />}
      {target.kind === "Date" && <Input {...shared} type="date" onChange={(e) => onChange(e.target.value)} />}
      {target.kind === "Reference" && (
        <Select value={value || NO_REFERENCE} disabled={disabled} onValueChange={(next) => onChange(next === NO_REFERENCE ? "" : next)}>
          <SelectTrigger id={id} aria-label={heading} aria-invalid={Boolean(error)} data-field={target.key} className={cn(error && HIGHLIGHT)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_REFERENCE}>No reference</SelectItem>
            {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

const pageOfForm = (page: PageRecord, form: EntryForm): PageRecord => ({
  ...page,
  slug: form.slug,
  seoTitle: form.seoTitle,
  seoDescription: form.seoDescription,
  outline: form.outline,
});

export function EntryEditor({ env, entry, onBack }: { env: DxpEnv; entry: ContentEntry; onBack: () => void }) {
  const type = env.typeOf(entry.typeId);
  const page = env.pageOf(entry);
  const [form, setForm] = useState<EntryForm>(() => formFrom(entry, page));
  const [attempted, setAttempted] = useState(false);
  const [saveErrors, setSaveErrors] = useState<DxpErrors>({});

  if (!type) {
    return <EmptyState icon={FileText} title={`Content type ${entry.typeId} is not in the model.`} action={{ label: "Back to entries", onClick: onBack }} />;
  }

  const model = env.modelOf(entry.brandId);
  const formPage = pageOfForm(page, form);
  const check = env.checkFor(entry, form.fields, formPage);
  const seo = seoCheck(form.fields, formPage);
  const dirty = formIsDirty(entry, page, form);
  const open = isEditable(entry.state);
  const contentLocked = !env.canEditEntry(entry) || !open;
  const seoLocked = !env.canEditSeo || !open;

  const setField = (key: string, value: string) => {
    setForm((f) => ({ ...f, fields: { ...f.fields, [key]: value } }));
    setSaveErrors((e) => ({ ...e, [key]: undefined }));
  };
  const setSeo = (patch: Partial<EntryForm>) => setForm((f) => ({ ...f, ...patch }));
  const errorOf = (key: string): string | undefined => saveErrors[key] ?? (attempted ? check.fieldErrors[key] : undefined);

  const shownFields = type.fields.filter((f) => !f.deprecated || (form.fields[f.key] ?? "").trim() !== "");
  const personalised = type.fields.filter((f) => f.personalised && !f.deprecated);
  /* DXP-006: only personas of the entry's brand, each by name. */
  const personas = personasFor(model, env.market.personas).map((p) => p.id);
  const personaChoices = brandPersonaIds(entry.brandId, [...new Set([...personas, ...form.personaIds])], env.personaRecords);

  const referenceOptions = (target: ContentField) =>
    target.referenceTypeId === ASSET_REFERENCE
      ? heroAssetChoices(entry.brandId, env.managedAssets).map((a) => ({ value: a.id, label: a.name }))
      : env.entries.records
      .filter((e) => e.typeId === target.referenceTypeId && e.brandId === entry.brandId && e.id !== entry.id && e.state !== "Archived")
      .map((e) => ({ value: e.id, label: e.title }));

  const save = () => {
    const found = validateForm(form);
    setSaveErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const backToDraft = saveNeedsReview(entry, form);
    env.saveEntry(entry, form);
    /* DXP-003: a save on a live entry changes the working copy, not what is live. */
    toast.success(
      backToDraft
        ? "Saved. The entry is back in draft and needs review again."
        : entry.state === "Published" ? PUBLISHED_SAVE_NOTE : "Saved",
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Entries
        </Button>
        <h2 className="text-base font-medium">{entry.title}</h2>
        <StateBadge state={entry.state} />
        <span className="text-xs text-muted-foreground">
          {readingOf(type, model)} · {env.brandName(entry.brandId)} · {entry.locale}
        </span>
        {env.inStudio(entry.id) && (
          <Button variant="outline" size="sm" className="ml-auto" asChild>
            <Link to={`/content/${entry.id}`}><ExternalLink className="mr-1 h-3 w-3" aria-hidden="true" /> Open in content studio</Link>
          </Button>
        )}
      </div>

      <ErrorSummary errors={saveErrors} />
      {attempted && (
        <BlockList
          testId="publish-block"
          title={`Publishing is blocked: ${plural(check.summary.length, "item")} to fix`}
          items={check.summary}
        />
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeading title="Content" className="pb-2" />
            <CardContent className="space-y-3">
              {!open && <p className="text-xs text-muted-foreground">Archived entries are closed. Restore this one to edit it.</p>}
              {shownFields.map((target) => (
                <FieldInput
                  key={target.key}
                  target={target}
                  label={target.label}
                  value={form.fields[target.key] ?? ""}
                  onChange={(value) => setField(target.key, value)}
                  error={errorOf(target.key)}
                  disabled={contentLocked || target.deprecated}
                  options={referenceOptions(target)}
                />
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeading title="Personalised blocks" className="pb-2" />
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">Pick a persona to write a block for it. Anyone else gets the default content.</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {personaChoices.map((id) => (
                  <label key={id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      disabled={contentLocked}
                      checked={form.personaIds.includes(id)}
                      onCheckedChange={(on) =>
                        setForm((f) => ({ ...f, personaIds: on ? [...f.personaIds, id] : f.personaIds.filter((p) => p !== id) }))
                      }
                    />
                    {env.personaName(id)}
                  </label>
                ))}
              </div>
              {form.personaIds.flatMap((id) =>
                personalised.map((target) => (
                  <FieldInput
                    key={`${target.key}-${id}`}
                    target={{ ...target, required: false, maxLength: 0, kind: "Long text" }}
                    label={`${target.label} for ${env.personaName(id)}`}
                    value={form.fields[personaKey(target.key, id)] ?? ""}
                    onChange={(value) => setField(personaKey(target.key, id), value)}
                    disabled={contentLocked}
                    options={[]}
                  />
                )),
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeading title="SEO metadata" className="pb-2" />
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">Saving metadata alone keeps the entry in its current state.</p>
              <Field
                id="dxp-seo-title"
                label="Page title"
                error={errorOf(SEO_KEYS.title)}
                hint={`${seo.titleLength} of ${TITLE_LIMIT} characters${form.seoTitle.trim() ? "" : ", using the entry title"}`}
              >
                <Input
                  id="dxp-seo-title"
                  disabled={seoLocked}
                  value={form.seoTitle}
                  placeholder={form.fields.title ?? ""}
                  aria-invalid={Boolean(errorOf(SEO_KEYS.title))}
                  className={cn(errorOf(SEO_KEYS.title) && HIGHLIGHT)}
                  onChange={(e) => setSeo({ seoTitle: e.target.value })}
                />
              </Field>
              {seo.titleOver && <WarningLine>Page title is above the {TITLE_LIMIT} limit. This does not block publishing.</WarningLine>}
              <Field
                id="dxp-seo-description"
                label="Description"
                error={errorOf(SEO_KEYS.description)}
                hint={`${seo.descriptionLength} of ${DESCRIPTION_LIMIT} characters${form.seoDescription.trim() ? "" : ", using the summary"}`}
              >
                <Textarea
                  id="dxp-seo-description"
                  rows={2}
                  disabled={seoLocked}
                  value={form.seoDescription}
                  placeholder={form.fields.summary ?? ""}
                  aria-invalid={Boolean(errorOf(SEO_KEYS.description))}
                  className={cn(errorOf(SEO_KEYS.description) && HIGHLIGHT)}
                  onChange={(e) => setSeo({ seoDescription: e.target.value })}
                />
              </Field>
              {seo.descriptionOver && <WarningLine>Description is above the {DESCRIPTION_LIMIT} limit. This does not block publishing.</WarningLine>}
              <Field id="dxp-seo-slug" label="Page address" error={errorOf(SEO_KEYS.slug)}>
                <Input
                  id="dxp-seo-slug"
                  disabled={seoLocked}
                  value={form.slug}
                  aria-invalid={Boolean(errorOf(SEO_KEYS.slug))}
                  className={cn(errorOf(SEO_KEYS.slug) && HIGHLIGHT)}
                  onChange={(e) => setSeo({ slug: e.target.value })}
                />
              </Field>
              <Field id="dxp-seo-outline" label="Page headings" error={errorOf(SEO_KEYS.outline)} hint="One per line, written #, ## or ###. Headings in the body count too.">
                <Textarea
                  id="dxp-seo-outline"
                  rows={4}
                  disabled={seoLocked}
                  value={form.outline}
                  aria-invalid={Boolean(errorOf(SEO_KEYS.outline))}
                  className={cn("font-mono text-xs", errorOf(SEO_KEYS.outline) && HIGHLIGHT)}
                  onChange={(e) => setSeo({ outline: e.target.value })}
                />
              </Field>
              {seo.headingProblems.map((problem) => <WarningLine key={problem}>{problem}</WarningLine>)}
            </CardContent>
          </Card>

          {(env.canEdit || env.canEditSeo) && open && (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={save} disabled={!dirty}>Save changes</Button>
              {saveNeedsReview(entry, form) && (
                <span className="text-xs text-muted-foreground">
                  Saving sends this entry back to draft, so it needs review again.
                  {env.liveOf(entry.id) ? " The live version stays up until the new one is published." : ""}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <WorkflowPanel env={env} entry={entry} check={check} dirty={dirty} onBlocked={() => setAttempted(true)} onPublished={() => setAttempted(false)} />
          <EntryPreview env={env} entry={entry} type={type} form={form} />
          <RecordAuditTrail entity="Content" id={entry.id} />
        </div>
      </div>
    </div>
  );
}
