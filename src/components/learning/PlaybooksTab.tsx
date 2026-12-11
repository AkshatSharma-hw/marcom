import { useState } from "react";
import { LibraryBig, Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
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
  PLAYBOOK_ASK_PREFIX, PLAYBOOK_DECISION_PREFIX, ROLE_MAPPING_NOTE, buildPlaybook, canApprovePlaybook, canDraftPlaybook, canSeeBrand,
  currentVersion, decidePlaybook, draftFromPlaybook, emptyPlaybookDraft, isDraftPlaybook, newPlaybookVersion, pendingVersion,
  playbookApproverFor, playbookNeedsApproval, playbookNeedsReview, playbookSources, playbookStateOf, playbookWaitingLine,
  stepsFromReviews, visiblePlaybooks,
  type Playbook, type PlaybookDecision, type PlaybookDraft, type PlaybookErrors,
} from "@/data/enterprise/learning";
import { canDecideStep } from "@/data/enterprise/orgApproval";
import { getSeedDB } from "@/data/seed";
import { fmtDate, plural } from "@/lib/format";
import { notify } from "@/lib/notify";
import { LearningList, type Column } from "./LearningList";
import { ErrorSummary, Field, NONE, Pick } from "./shared";
import type { Learning } from "./useLearning";
import { useListView } from "./useListView";

/** LRN-004. The brands this person may draft a playbook for, and whether enterprise-wide is one of them. */
function draftScope(l: Learning) {
  const held = l.me?.brandIds ?? [];
  /* Every brand of the company, not only those in view: enterprise-wide is for whoever holds them all. */
  const all = getSeedDB().brands.map((b) => b.id);
  return {
    brands: l.db.brands.filter((b) => canDraftPlaybook(l.role, b.id, held, all)),
    enterprise: canDraftPlaybook(l.role, "", held, all),
    can: (brandId: string) => canDraftPlaybook(l.role, brandId, held, all),
  };
}

function PlaybookForm({ l, initial, onClose }: { l: Learning; initial: PlaybookDraft; onClose: () => void }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<PlaybookErrors>({});
  const update = (patch: Partial<PlaybookDraft>) => setForm((f) => ({ ...f, ...patch }));
  const stored = l.playbooks.records.find((p) => p.id === form.id);
  const reviews = l.reviews.records;
  const sources = playbookSources(reviews, form.brandId);
  const chosen = reviews.filter((r) => form.sourceReviewIds.includes(r.id));
  const scope = draftScope(l);
  /* LRN-004: anyone but the CMO saves a draft that waits on the VP of Brand (or the CMO). */
  const approver = l.me && playbookNeedsApproval(l.role) ? playbookApproverFor(l.me, form.brandId, l.db.stakeholders) : undefined;
  const nextVersion = stored ? (isDraftPlaybook(stored) ? 1 : currentVersion(stored).version + 1) : 1;

  const toggle = (id: string, on: boolean) =>
    update({ sourceReviewIds: on ? [...form.sourceReviewIds, id] : form.sourceReviewIds.filter((s) => s !== id) });

  const tell = (playbookId: string, title: string, version: number) => {
    if (!approver || !l.me) return;
    l.notifications.createIn(notify({
      id: `${PLAYBOOK_ASK_PREFIX}${playbookId}-v${version}-${approver.id}`,
      to: approver.id,
      kind: "approval-due",
      subjectEntity: "Approval",
      subjectId: playbookId,
      message: `${l.me.name} drafted version ${version} of the playbook ${title} (${playbookId}); it is waiting on your approval.`,
    }));
  };

  const save = () => {
    const actor = l.me?.id ?? "";
    if (!scope.can(form.brandId)) {
      setErrors({ title: "You can draft playbooks only for the brands you hold." });
      return;
    }
    if (stored) {
      const result = newPlaybookVersion(stored, form, reviews, actor, undefined, approver?.id);
      if (result.ok === false) return setErrors(result.errors);
      l.playbooks.updateIn(stored.id, result.patch);
      const saved = result.patch.versions[result.patch.versions.length - 1];
      if (approver) {
        tell(stored.id, saved.title, saved.version);
        toast.success(`Saved version ${saved.version} of ${stored.id} as a draft. Waiting on ${approver.name}.`);
      } else toast.success(`Saved ${stored.id} as version ${saved.version}`);
    } else {
      const result = buildPlaybook(form, reviews, actor, undefined, approver?.id);
      if (result.ok === false) return setErrors(result.errors);
      const id = l.playbooks.createIn(result.record, "PBK-");
      if (approver && id) {
        tell(id, result.record.versions[0].title, 1);
        toast.success(`Saved ${id} as a draft. Waiting on ${approver.name}.`);
      } else toast.success(`Created ${id}`);
    }
    onClose();
  };

  const brandOptions = [
    ...(scope.enterprise || (stored && !stored.brandId) ? [{ value: NONE, label: "Enterprise-wide" }] : []),
    ...(stored ? l.db.brands.filter((b) => b.id === stored.brandId) : scope.brands).map((b) => ({ value: b.id, label: b.name })),
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{stored ? `New version of ${currentVersion(stored).title}` : "New playbook"}</DialogTitle>
          <DialogDescription>
            {stored ? `Saves as version ${nextVersion}. Earlier versions stay as they are.` : "A playbook is built from approved reviews."}
            {approver ? ` It is saved as a draft and becomes the current version once ${approver.name} approves it.` : ""}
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
          <Field id="playbook-brand" label="Brand" hint={stored ? "Fixed once created." : scope.enterprise ? "With no brand, it is shared with every brand." : "The brands you hold."}>
            <Pick id="playbook-brand" value={form.brandId || NONE} disabled={!!stored} placeholder="Choose a brand"
              onChange={(value) => update({ brandId: value === NONE ? "" : value, sourceReviewIds: [] })}
              options={brandOptions} />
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
          <Button onClick={save}>{approver ? "Save draft" : stored ? "Save new version" : "Create playbook"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** FR-9.3.04. LRN-004: drafts by the brand teams wait on the VP of Brand (or the CMO) before they are current. */
export function PlaybooksTab({ l }: { l: Learning }) {
  const list = useListView("playbooks");
  const [form, setForm] = useState<PlaybookDraft | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ playbook: Playbook; decision: PlaybookDecision } | null>(null);

  const rows = visiblePlaybooks(l.playbooks.records, l.access, l.scope);
  const opened = rows.find((p) => p.id === openId);
  const scope = draftScope(l);
  const drafter = scope.brands.length > 0 || scope.enterprise;
  const meId = l.me?.id ?? "";
  const startNew = () => setForm(emptyPlaybookDraft(scope.can(l.scope.brandId ?? "") ? l.scope.brandId ?? "" : scope.brands[0]?.id ?? "", meId));
  const reviewState = (p: Playbook) => playbookStateOf(p);
  const title = (p: Playbook) => currentVersion(p).title;
  /* LRN-004: the routed approver decides; never the drafter. */
  const mayDecide = (p: Playbook) => {
    const pending = pendingVersion(p);
    return !!pending && pending.status === "Draft" && canApprovePlaybook(l.role)
      && canDecideStep({ routedTo: pending.approverStakeholderId ?? "", raisedBy: pending.savedBy }, meId);
  };
  const waitingOnMe = rows.filter(mayDecide);

  const stateBadge = (p: Playbook) => {
    const state = playbookStateOf(p);
    if (state === "Awaiting approval") return <StatusBadge status="Pending approval">Awaiting approval</StatusBadge>;
    if (state === "Changes requested") return <StatusBadge status="Changes requested">Changes requested</StatusBadge>;
    if (state === "Review due") return <StatusBadge status="Requested">Review due</StatusBadge>;
    return <StatusBadge status="Approved">Current</StatusBadge>;
  };

  const columns: Column<Playbook>[] = [
    { key: "title", label: "Playbook", sort: title, csv: title, cell: (p) => <button type="button" className="text-left font-medium text-info hover:underline" onClick={() => setOpenId(p.id)}>{title(p)}</button> },
    { key: "brand", label: "Brand", sort: (p) => l.brandName(p.brandId), csv: (p) => l.brandName(p.brandId), cell: (p) => <span className="text-sm">{l.brandName(p.brandId)}</span> },
    { key: "version", label: "Version", right: true, sort: (p) => currentVersion(p).version, csv: (p) => currentVersion(p).version, cell: (p) => currentVersion(p).version },
    { key: "owner", label: "Owner", sort: (p) => l.personName(currentVersion(p).ownerStakeholderId), csv: (p) => l.personName(currentVersion(p).ownerStakeholderId), cell: (p) => <span className="text-sm">{l.personName(currentVersion(p).ownerStakeholderId)}</span> },
    { key: "saved", label: "Last saved", sort: (p) => currentVersion(p).savedOn, csv: (p) => currentVersion(p).savedOn, cell: (p) => <span className="whitespace-nowrap text-sm">{fmtDate(currentVersion(p).savedOn)}</span> },
    { key: "sources", label: "Reviews", right: true, sort: (p) => currentVersion(p).sourceReviewIds.length, csv: (p) => currentVersion(p).sourceReviewIds.join("; "), cell: (p) => currentVersion(p).sourceReviewIds.length },
    { key: "state", label: "State", sort: reviewState, csv: reviewState, cell: stateBadge },
  ];

  const sourcesOf = (p: Playbook) => {
    const ids = currentVersion(p).sourceReviewIds;
    const known = l.reviews.records.filter((r) => ids.includes(r.id));
    /* An enterprise-wide plan can draw on any brand, and the viewer may not see them all. */
    const shown = known.filter((r) => canSeeBrand(l.access, r.brandId));
    return { shown, hidden: ids.length - shown.length };
  };

  const decide = (playbook: Playbook, decision: PlaybookDecision, note: string) => {
    const result = decidePlaybook(playbook, decision, meId, note);
    if (result.ok === false) return void toast.error(result.error);
    l.playbooks.updateIn(playbook.id, result.patch);
    const v = result.version;
    const decider = l.me?.name ?? "";
    if (v.savedBy && v.savedBy !== meId) {
      l.notifications.createIn(notify({
        id: `${PLAYBOOK_DECISION_PREFIX}${playbook.id}-v${v.version}-${decision === "Approved" ? "approved" : "changes"}-${v.savedBy}`,
        to: v.savedBy,
        subjectEntity: "Approval",
        subjectId: playbook.id,
        message: decision === "Approved"
          ? `Your draft of the playbook ${v.title} (${playbook.id}, version ${v.version}) was approved by ${decider} and is now the current version.`
          : `Your draft of the playbook ${v.title} (${playbook.id}, version ${v.version}) needs changes from ${decider}: ${note.trim().replace(/[.!?]$/, "")}.`,
      }));
    }
    toast.success(decision === "Approved" ? `Approved ${playbook.id} version ${v.version}. It is now the current version.` : `Sent ${playbook.id} version ${v.version} back to ${l.personName(v.savedBy)}`);
  };

  const current = opened && currentVersion(opened);
  const pending = opened && pendingVersion(opened);
  const sources = opened && sourcesOf(opened);
  const canDraftOpened = opened ? scope.can(opened.brandId) : false;
  const draftOnly = opened ? isDraftPlaybook(opened) : false;

  return (
    <div className="space-y-2">
      {!drafter && !canApprovePlaybook(l.role) && <p className="text-xs text-muted-foreground">Every role can read and reuse a playbook. {ROLE_MAPPING_NOTE}</p>}
      {waitingOnMe.length > 0 && (
        <div role="status" data-testid="playbook-queue" className="space-y-1 rounded-md border p-3 text-sm">
          <p className="font-medium">{plural(waitingOnMe.length, "playbook draft")} waiting on your approval</p>
          <ul className="space-y-1">
            {waitingOnMe.map((p) => {
              const draft = pendingVersion(p);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{draft?.title ?? title(p)} <span className="text-xs text-muted-foreground">{p.id}, {draft ? playbookWaitingLine(draft, l.personName) : ""}</span></span>
                  <Button size="sm" variant="outline" onClick={() => setOpenId(p.id)}>Open</Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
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
            action={drafter ? { label: "New playbook", onClick: startNew } : undefined}
          />
        }
        actions={drafter && <Button size="sm" onClick={startNew}><Plus className="mr-1 h-3 w-3" /> New playbook</Button>}
      />

      {form && <PlaybookForm l={l} initial={form} onClose={() => setForm(null)} />}

      <Sheet open={!!opened} onOpenChange={(open) => !open && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {opened && current && sources && (
            <>
              <SheetHeader>
                <SheetTitle>{current.title}</SheetTitle>
                <SheetDescription>
                  {draftOnly ? `${opened.id}, draft, owned by ${l.personName(current.ownerStakeholderId)}` : `${opened.id}, version ${current.version}, owned by ${l.personName(current.ownerStakeholderId)}`}
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4 space-y-3 text-sm">
                {pending && (
                  <div role="status" data-testid="playbook-draft" className="space-y-2 rounded-md border p-3">
                    <p className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={pending.status === "Draft" ? "Pending approval" : "Changes requested"}>{pending.status === "Draft" ? "Awaiting approval" : "Changes requested"}</StatusBadge>
                      {playbookWaitingLine(pending, l.personName)}
                    </p>
                    {!draftOnly && (
                      <>
                        <p className="font-medium">{pending.title}</p>
                        <p className="text-xs text-muted-foreground">{pending.changeNote}</p>
                        <ol className="list-decimal space-y-1 pl-5">{pending.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                      </>
                    )}
                    {mayDecide(opened) && (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => setDeciding({ playbook: opened, decision: "Approved" })}>Approve</Button>
                        <Button size="sm" variant="outline" onClick={() => setDeciding({ playbook: opened, decision: "Changes requested" })}>Request changes</Button>
                      </div>
                    )}
                  </div>
                )}
                {!draftOnly && playbookNeedsReview(opened) && (
                  <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                    <span className="flex items-center gap-2">
                      <StatusBadge status="Requested">Review due</StatusBadge>
                      Last saved {fmtDate(current.savedOn)}, more than 12 months ago.
                    </span>
                    {canDraftOpened && <Button size="sm" onClick={() => { setOpenId(null); setForm(draftFromPlaybook(opened)); }}>Review now</Button>}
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
                        <p className="font-medium">
                          Version {v.version}, {fmtDate(v.savedOn)}, {l.personName(v.savedBy)}
                          {(v.status ?? "Approved") !== "Approved" ? ` (${v.status === "Draft" ? "draft" : "changes requested"})` : v.decidedBy ? `, approved by ${l.personName(v.decidedBy)}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">{v.changeNote} {plural(v.steps.length, "step")}.</p>
                      </li>
                    ))}
                  </ul>
                </div>
                {canDraftOpened && <Button size="sm" variant="outline" onClick={() => { setOpenId(null); setForm(draftFromPlaybook(opened)); }}>{pending ? "Revise the draft" : "Edit as new version"}</Button>}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <DecisionConfirm
        open={deciding !== null}
        verb={deciding?.decision === "Approved" ? "Approve" : "Request changes"}
        object={deciding ? `${deciding.playbook.id} version ${pendingVersion(deciding.playbook)?.version ?? ""}` : ""}
        consequence={deciding?.decision === "Approved"
          ? "The draft becomes the playbook's current version, and its drafter is told."
          : "The draft goes back to its drafter with your note. The current version stays as it is."}
        onConfirm={(note) => {
          const was = deciding;
          setDeciding(null);
          if (was) decide(was.playbook, was.decision, note);
        }}
        onCancel={() => setDeciding(null)}
      />
    </div>
  );
}
