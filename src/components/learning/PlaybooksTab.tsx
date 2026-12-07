import { useState } from "react";
import { LibraryBig, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  ROLE_MAPPING_NOTE, buildPlaybook, canMaintainPlaybook, canSeeBrand, currentVersion, draftFromPlaybook,
  emptyPlaybookDraft, newPlaybookVersion, playbookNeedsReview, playbookSources, stepsFromReviews, visiblePlaybooks,
  type Playbook, type PlaybookDraft, type PlaybookErrors,
} from "@/data/enterprise/learning";
import { fmtDate, plural } from "@/lib/format";
import { LearningList, type Column } from "./LearningList";
import { ErrorSummary, Field, NONE, Pick } from "./shared";
import type { Learning } from "./useLearning";
import { useListView } from "./useListView";

function PlaybookForm({ l, initial, onClose }: { l: Learning; initial: PlaybookDraft; onClose: () => void }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<PlaybookErrors>({});
  const update = (patch: Partial<PlaybookDraft>) => setForm((f) => ({ ...f, ...patch }));
  const stored = l.playbooks.records.find((p) => p.id === form.id);
  const reviews = l.reviews.records;
  const sources = playbookSources(reviews, form.brandId);
  const chosen = reviews.filter((r) => form.sourceReviewIds.includes(r.id));

  const toggle = (id: string, on: boolean) =>
    update({ sourceReviewIds: on ? [...form.sourceReviewIds, id] : form.sourceReviewIds.filter((s) => s !== id) });

  const save = () => {
    const actor = l.me?.id ?? "";
    if (stored) {
      const result = newPlaybookVersion(stored, form, reviews, actor);
      if (result.ok === false) return setErrors(result.errors);
      l.playbooks.updateIn(stored.id, result.patch);
      toast.success(`Saved ${stored.id} as version ${currentVersion(stored).version + 1}`);
    } else {
      const result = buildPlaybook(form, reviews, actor);
      if (result.ok === false) return setErrors(result.errors);
      toast.success(`Created ${l.playbooks.createIn(result.record, "PBK-")}`);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stored ? `New version of ${currentVersion(stored).title}` : "New playbook"}</DialogTitle>
          <DialogDescription>
            {stored ? `Saves as version ${currentVersion(stored).version + 1}. Earlier versions stay as they are.` : "A playbook is built from approved reviews."}
          </DialogDescription>
        </DialogHeader>
        <ErrorSummary errors={errors} />
        <Field id="playbook-title" label="Title" required error={errors.title}>
          <Input id="playbook-title" value={form.title} onChange={(e) => update({ title: e.target.value })} />
        </Field>
        <Field id="playbook-summary" label="What this plan is for" required error={errors.summary}>
          <Textarea id="playbook-summary" rows={2} value={form.summary} onChange={(e) => update({ summary: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="playbook-brand" label="Brand" hint={stored ? "Fixed once created." : "With no brand, it is shared with every brand."}>
            <Pick id="playbook-brand" value={form.brandId || NONE} disabled={!!stored} placeholder="Enterprise-wide"
              onChange={(value) => update({ brandId: value === NONE ? "" : value, sourceReviewIds: [] })}
              options={[{ value: NONE, label: "Enterprise-wide" }, ...l.db.brands.map((b) => ({ value: b.id, label: b.name }))]} />
          </Field>
          <Field id="playbook-owner" label="Owner" required error={errors.ownerStakeholderId}>
            <Pick id="playbook-owner" value={form.ownerStakeholderId} onChange={(value) => update({ ownerStakeholderId: value })} placeholder="Choose an owner"
              options={l.db.stakeholders.map((s) => ({ value: s.id, label: `${s.name}, ${s.role}` }))} />
          </Field>
        </div>
        <fieldset className="space-y-1 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Approved reviews<span className="text-destructive"> *</span></legend>
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {sources.map((r) => (
              <label key={r.id} className="flex items-start gap-2 text-sm">
                <Checkbox className="mt-0.5" checked={form.sourceReviewIds.includes(r.id)} onCheckedChange={(on) => toggle(r.id, on === true)} aria-label={r.title} />
                <span>{r.title} <span className="text-xs text-muted-foreground">{l.brandName(r.brandId)}</span></span>
              </label>
            ))}
          </div>
          {errors.sourceReviewIds && <p className="text-xs text-destructive">{errors.sourceReviewIds}</p>}
        </fieldset>
        <Field id="playbook-steps" label="Steps, one per line" required error={errors.stepsText}>
          <Textarea id="playbook-steps" rows={6} value={form.stepsText} onChange={(e) => update({ stepsText: e.target.value })} />
        </Field>
        <Button type="button" size="sm" variant="outline" className="self-start" disabled={chosen.length === 0} onClick={() => update({ stepsText: stepsFromReviews(chosen) })}>
          Fill steps from these lessons
        </Button>
        {stored && (
          <Field id="playbook-note" label="What changed" required error={errors.changeNote} hint="If you reviewed it and nothing needs to change, say so.">
            <Input id="playbook-note" value={form.changeNote} onChange={(e) => update({ changeNote: e.target.value })} />
          </Field>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>{stored ? "Save new version" : "Create playbook"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** FR-9.3.04. */
export function PlaybooksTab({ l }: { l: Learning }) {
  const list = useListView("playbooks");
  const [form, setForm] = useState<PlaybookDraft | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const rows = visiblePlaybooks(l.playbooks.records, l.access, l.scope);
  const opened = rows.find((p) => p.id === openId);
  const maintainer = canMaintainPlaybook(l.role);
  const startNew = () => setForm(emptyPlaybookDraft(l.scope.brandId ?? "", l.me?.id ?? ""));
  const reviewState = (p: Playbook) => (playbookNeedsReview(p) ? "Review due" : "Current");
  const title = (p: Playbook) => currentVersion(p).title;

  const columns: Column<Playbook>[] = [
    { key: "title", label: "Playbook", sort: title, csv: title, cell: (p) => <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => setOpenId(p.id)}>{title(p)}</button> },
    { key: "brand", label: "Brand", sort: (p) => l.brandName(p.brandId), csv: (p) => l.brandName(p.brandId), cell: (p) => <span className="text-sm">{l.brandName(p.brandId)}</span> },
    { key: "version", label: "Version", right: true, sort: (p) => currentVersion(p).version, csv: (p) => currentVersion(p).version, cell: (p) => currentVersion(p).version },
    { key: "owner", label: "Owner", sort: (p) => l.personName(currentVersion(p).ownerStakeholderId), csv: (p) => l.personName(currentVersion(p).ownerStakeholderId), cell: (p) => <span className="text-sm">{l.personName(currentVersion(p).ownerStakeholderId)}</span> },
    { key: "saved", label: "Last saved", sort: (p) => currentVersion(p).savedOn, csv: (p) => currentVersion(p).savedOn, cell: (p) => <span className="whitespace-nowrap text-sm">{fmtDate(currentVersion(p).savedOn)}</span> },
    { key: "sources", label: "Reviews", right: true, sort: (p) => currentVersion(p).sourceReviewIds.length, csv: (p) => currentVersion(p).sourceReviewIds.join("; "), cell: (p) => currentVersion(p).sourceReviewIds.length },
    { key: "state", label: "State", sort: reviewState, csv: reviewState, cell: (p) => (playbookNeedsReview(p) ? <StatusBadge status="Requested">Review due</StatusBadge> : <StatusBadge status="Approved">Current</StatusBadge>) },
  ];

  const sourcesOf = (p: Playbook) => {
    const ids = currentVersion(p).sourceReviewIds;
    const known = l.reviews.records.filter((r) => ids.includes(r.id));
    /* An enterprise-wide plan can draw on any brand, and the viewer may not see them all. */
    const shown = known.filter((r) => canSeeBrand(l.access, r.brandId));
    return { shown, hidden: ids.length - shown.length };
  };

  const current = opened && currentVersion(opened);
  const sources = opened && sourcesOf(opened);

  return (
    <div className="space-y-2">
      {!maintainer && <p className="text-xs text-muted-foreground">Every role can read and reuse a playbook. {ROLE_MAPPING_NOTE}</p>}
      <LearningList
        list={list}
        rows={rows}
        columns={columns}
        text={(p) => `${p.id} ${title(p)} ${currentVersion(p).summary} ${currentVersion(p).steps.join(" ")} ${l.brandName(p.brandId)} ${l.personName(currentVersion(p).ownerStakeholderId)}`}
        statusOf={reviewState}
        searchLabel="Search playbooks"
        empty={
          <EmptyState
            icon={LibraryBig}
            title="No playbooks in this scope"
            hint="A playbook is a reusable plan built from approved reviews."
            action={maintainer ? { label: "New playbook", onClick: startNew } : undefined}
          />
        }
        actions={maintainer && <Button size="sm" onClick={startNew}><Plus className="mr-1 h-3 w-3" /> New playbook</Button>}
      />

      {form && <PlaybookForm l={l} initial={form} onClose={() => setForm(null)} />}

      <Sheet open={!!opened} onOpenChange={(open) => !open && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {opened && current && sources && (
            <>
              <SheetHeader>
                <SheetTitle>{current.title}</SheetTitle>
                <SheetDescription>
                  {opened.id}, version {current.version}, owned by {l.personName(current.ownerStakeholderId)}
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4 space-y-3 text-sm">
                {playbookNeedsReview(opened) && (
                  <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                    <span className="flex items-center gap-2">
                      <StatusBadge status="Requested">Review due</StatusBadge>
                      Last saved {fmtDate(current.savedOn)}, more than 12 months ago.
                    </span>
                    {maintainer && <Button size="sm" onClick={() => { setOpenId(null); setForm(draftFromPlaybook(opened)); }}>Review now</Button>}
                  </div>
                )}
                <p>{current.summary}</p>
                <ol className="list-decimal space-y-1 pl-5">{current.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                <div>
                  <p className="text-muted-foreground">Built from {plural(sources.shown.length + sources.hidden, "review")}</p>
                  <ul className="list-disc pl-5">{sources.shown.map((r) => <li key={r.id}>{r.title}</li>)}</ul>
                  {sources.hidden > 0 && <p className="text-xs text-muted-foreground">{plural(sources.hidden, "further review")} outside your assigned brands.</p>}
                </div>
                <div>
                  <p className="text-muted-foreground">Version history</p>
                  <ul className="space-y-1">
                    {[...opened.versions].reverse().map((v) => (
                      <li key={v.version} className="rounded-md bg-muted p-2">
                        <p className="font-medium">Version {v.version}, {fmtDate(v.savedOn)}, {l.personName(v.savedBy)}</p>
                        <p className="text-xs text-muted-foreground">{v.changeNote} {plural(v.steps.length, "step")}.</p>
                      </li>
                    ))}
                  </ul>
                </div>
                {maintainer && <Button size="sm" variant="outline" onClick={() => { setOpenId(null); setForm(draftFromPlaybook(opened)); }}>Edit as new version</Button>}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
