import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { channelsForBrand } from "@/data/enterprise";
import {
  REVIEW_TAG_KINDS, TAG_KIND_LABEL, buildReview, canShareEnterpriseWide, lessonSourcesFor, reviewApproverFor, reviewOwnerOptions, reviewSubmittedNotice,
  type LessonSource, type ReviewDraft, type ReviewErrors, type ReviewTagKind,
} from "@/data/enterprise/learning";
import { campaignsInScope } from "@/data/selectors";
import { routablePeople } from "@/data/enterprise/access";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { ErrorSummary, Field, NONE, Pick, TagChip } from "./shared";
import type { Learning } from "./useLearning";

interface Choice {
  id: string;
  label: string;
}

function TagPicker({ kind, choices, selected, onChange }: { kind: ReviewTagKind; choices: Choice[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const id = `review-tag-${kind}`;
  const label = TAG_KIND_LABEL[kind];
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value="" onValueChange={(value) => onChange([...selected, value])}>
        <SelectTrigger id={id} className="h-8"><SelectValue placeholder={`Add ${label.toLowerCase()}`} /></SelectTrigger>
        <SelectContent>
          {choices.filter((c) => !selected.includes(c.id)).map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
        </SelectContent>
      </Select>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((value) => (
            <TagChip key={value} label={choices.find((c) => c.id === value)?.label ?? value} onRemove={() => onChange(selected.filter((v) => v !== value))} />
          ))}
        </div>
      )}
    </div>
  );
}

/** FR-9.3.01. Everything entered stays in the form when a save is refused. */
export function ReviewForm({ l, initial, onClose }: { l: Learning; initial: ReviewDraft; onClose: () => void }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<ReviewErrors>({});
  const alertRef = useRef<HTMLDivElement>(null);
  const stored = l.reviews.records.find((r) => r.id === form.id);
  const isDraft = !stored || stored.status === "Draft";

  /* The buttons sit at the foot of a long form and the summary at its head. */
  useEffect(() => {
    alertRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [errors]);

  const update = (patch: Partial<ReviewDraft>) => setForm((f) => ({ ...f, ...patch }));

  /* A new brand can rule out the source and products already chosen. */
  const moveTo = (brandId: string, patch: Partial<ReviewDraft> = {}) =>
    setForm((f) => {
      const sources = lessonSourcesFor(brandId, l.edb);
      const product = f.tags.product.filter((id) => !brandId || l.edb.products.find((p) => p.id === id)?.brandId === brandId);
      return {
        ...f,
        ...patch,
        brandId,
        learnedFrom: sources.includes(f.learnedFrom) ? f.learnedFrom : sources[0],
        tags: { ...f.tags, product },
      };
    });

  const pickCampaign = (value: string) => {
    if (value === NONE) return update({ campaignId: "" });
    moveTo(l.db.campaigns.find((c) => c.id === value)?.brandId ?? form.brandId, { campaignId: value });
  };

  const save = (status: "Draft" | "Submitted") => {
    const result = buildReview(form, status, l.db.campaigns);
    if (result.ok === false) return setErrors(result.errors);
    setErrors({});
    /* LRN-003: a review submitted now goes to its author's VP or head, who is told. */
    const submitting = status === "Submitted" && (!stored || stored.status === "Draft");
    const approver = submitting && l.me ? reviewApproverFor(l.me, l.db.stakeholders) : undefined;
    const routed = submitting
      ? { ...result.record, submittedBy: l.me?.id ?? "", approverStakeholderId: approver?.id ?? "", changesRequested: undefined }
      : result.record;
    let id = stored?.id ?? "";
    if (stored) {
      l.reviews.updateIn(stored.id, routed);
      toast.success(submitting ? `Submitted ${stored.id}` : `Saved ${stored.id}`);
    } else {
      id = l.reviews.createIn(routed, "PLR-");
      toast.success(status === "Submitted" ? `Submitted ${id}` : `Draft ${id} saved`);
    }
    if (submitting && id) {
      const notice = reviewSubmittedNotice({ id, title: routed.title, approverStakeholderId: approver?.id }, l.me?.name ?? l.role, DEMO_NOW_ISO);
      if (notice) l.notifications.createIn(notice);
    }
    onClose();
  };

  const choicesFor = (kind: ReviewTagKind): Choice[] => {
    if (kind === "channel") {
      const channels = form.brandId ? channelsForBrand(form.brandId, l.edb) : l.edb.channelProfiles;
      return channels.map((c) => ({ id: c.kind, label: c.name }));
    }
    if (kind === "product") {
      return l.edb.products.filter((p) => !form.brandId || p.brandId === form.brandId).map((p) => ({ id: p.id, label: p.name }));
    }
    return l.options.filter((o) => o.kind === kind);
  };

  /* LRN-006: Enterprise-wide is for the CMO and the Head of Brand; others pick among their brands. */
  const enterpriseWide = !l.me || canShareEnterpriseWide(l.me, routablePeople());
  const brandChoices = enterpriseWide || !l.me ? l.db.brands : l.db.brands.filter((b) => l.me?.brandIds.includes(b.id) || b.id === form.brandId);

  /* LRN-003: the author, and the people who answer to the author; never someone above. */
  const ownerChoices = l.me ? reviewOwnerOptions(l.me, l.db.stakeholders) : l.db.stakeholders;
  const campaigns = [...campaignsInScope(l.db, l.scope)].sort((a, b) => a.name.localeCompare(b.name, DEFAULT_LOCALE));
  const setLesson = (index: number, value: string) => update({ lessons: form.lessons.map((lesson, i) => (i === index ? value : lesson)) });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stored ? stored.title || "Untitled review" : "New post-launch review"}</DialogTitle>
          <DialogDescription>Fields marked with an asterisk are needed to submit. A draft needs only a title.</DialogDescription>
        </DialogHeader>

        <div ref={alertRef}><ErrorSummary errors={errors} /></div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="review-title" label="Title" required error={errors.title}>
              <Input id="review-title" value={form.title} onChange={(e) => update({ title: e.target.value })} />
            </Field>
          </div>
          <Field id="review-campaign" label="Campaign" hint="Leave empty for a lesson that is not about one campaign. A live campaign is linked once it has ended." error={errors.campaignId}>
            <Pick id="review-campaign" value={form.campaignId || NONE} onChange={pickCampaign} placeholder="No campaign"
              options={[{ value: NONE, label: "No campaign" }, ...campaigns.map((c) => ({ value: c.id, label: c.name }))]} />
          </Field>
          <Field id="review-brand" label="Brand" hint={form.campaignId ? "Set by the campaign." : enterpriseWide ? "With no brand, the review is shared with every brand." : undefined}>
            <Pick id="review-brand" value={form.brandId || NONE} disabled={!!form.campaignId} onChange={(value) => moveTo(value === NONE ? "" : value)} placeholder="Choose a brand"
              options={[...(enterpriseWide || !form.brandId ? [{ value: NONE, label: "Enterprise-wide" }] : []), ...brandChoices.map((b) => ({ value: b.id, label: b.name }))]} />
          </Field>
          <Field id="review-owner" label="Owner" required error={errors.ownerStakeholderId}>
            <Pick id="review-owner" value={form.ownerStakeholderId} onChange={(value) => update({ ownerStakeholderId: value })} placeholder="Choose an owner"
              options={ownerChoices.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))} />
          </Field>
          <Field id="review-source" label="Learned from">
            <Pick id="review-source" value={form.learnedFrom} onChange={(value) => update({ learnedFrom: value as LessonSource })} placeholder="Choose"
              options={lessonSourcesFor(form.brandId, l.edb).map((s) => ({ value: s, label: s }))} />
          </Field>
        </div>

        <Field id="review-worked" label="What worked" required error={errors.whatWorked}>
          <Textarea id="review-worked" rows={2} value={form.whatWorked} onChange={(e) => update({ whatWorked: e.target.value })} />
        </Field>
        <Field id="review-slipped" label="What slipped" required error={errors.whatSlipped}>
          <Textarea id="review-slipped" rows={2} value={form.whatSlipped} onChange={(e) => update({ whatSlipped: e.target.value })} />
        </Field>
        <Field id="review-change" label="What to change" required error={errors.whatToChange}>
          <Textarea id="review-change" rows={2} value={form.whatToChange} onChange={(e) => update({ whatToChange: e.target.value })} />
        </Field>

        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Lessons<span className="text-destructive"> *</span></legend>
          {form.lessons.map((lesson, index) => (
            <div key={index} className="flex gap-2">
              <Input id={`review-lesson-${index}`} aria-label={`Lesson ${index + 1}`} value={lesson} onChange={(e) => setLesson(index, e.target.value)} />
              {form.lessons.length > 1 && (
                <Button type="button" size="icon" variant="ghost" aria-label={`Remove lesson ${index + 1}`} onClick={() => update({ lessons: form.lessons.filter((_, i) => i !== index) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => update({ lessons: [...form.lessons, ""] })}>
            <Plus className="mr-1 h-3 w-3" /> Add lesson
          </Button>
          {errors.lessons && <p className="text-xs text-destructive">{errors.lessons}</p>}
        </fieldset>

        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Tags<span className="text-destructive"> *</span></legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {REVIEW_TAG_KINDS.map((kind) => (
              <TagPicker key={kind} kind={kind} choices={choicesFor(kind)} selected={form.tags[kind]} onChange={(ids) => update({ tags: { ...form.tags, [kind]: ids } })} />
            ))}
          </div>
          {errors.tags && <p className="text-xs text-destructive">{errors.tags}</p>}
        </fieldset>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {isDraft && <Button variant="outline" onClick={() => save("Draft")}>Save draft</Button>}
          <Button onClick={() => save("Submitted")}>{isDraft ? "Submit review" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
