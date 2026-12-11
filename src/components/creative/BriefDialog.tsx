/**
 * FR-6.1.01. The brief form, and the two stage changes that have a gate. Entered data
 * stays in the form when a save or a stage change is refused.
 */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  BRIEF_GUIDES, LEAD_APPROVAL_WAIT, closeBlockers, draftForBrand, draftFromBrief, emptyBriefDraft, formSidesFor, moveToConceptBlockers, toneOptions,
  validateBriefDraft, type BriefDraft, type BriefSide, type CreativeBrief,
} from "@/data/enterprise/creative";
import type { DraftErrors } from "@/data/enterprise/programs";
import { hasErrors } from "@/data/enterprise/stp";
import { fmtDateShort } from "@/lib/format";
import { LeadReviewBadge } from "@/components/approvals/LeadReviewBadge";
import { CopyDeckSection, CreativeHandoffLine } from "./CreativeHandoff";
import { BriefRoute } from "./previews";
import { BlockedNote, CheckList, ClaimReviewBadge, DecisionLine, ProgressBadge } from "./shared";
import type { CreativeEnv } from "./useCreativeEnv";

interface DialogProps {
  env: CreativeEnv;
  brief?: CreativeBrief;
  onClose: () => void;
}

export function BriefDialog({ env, brief, onClose }: DialogProps) {
  const editable = brief ? env.canWork(brief) : env.canCreate;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-testid="brief-dialog">
        <DialogHeader>
          <DialogTitle>{brief ? `${brief.id}: ${brief.title}` : "New brief"}</DialogTitle>
          <DialogDescription>
            {brief ? `${env.brandName(brief.brandId)} · ${env.productName(brief.productId)} · ${env.campaignName(brief.campaignId)}` : "A brief links to a brand, a product and a campaign."}
          </DialogDescription>
        </DialogHeader>
        {editable ? <BriefForm env={env} brief={brief} onClose={onClose} /> : brief && <BriefSummary env={env} brief={brief} />}
      </DialogContent>
    </Dialog>
  );
}

function BriefForm({ env, brief, onClose }: DialogProps) {
  const startBrand = env.defaultBrandId;
  const [draft, setDraft] = useState<BriefDraft>(() =>
    brief ? draftFromBrief(brief) : emptyBriefDraft(startBrand, startBrand ? formSidesFor(env.modelOf(startBrand))[0] : "B2B"),
  );
  const [errors, setErrors] = useState<DraftErrors>({});
  const [blocked, setBlocked] = useState<{ title: string; items: string[] } | null>(null);
  const change = (patch: Partial<BriefDraft>) => { setDraft((d) => ({ ...d, ...patch })); setBlocked(null); };
  /* CRE-003: the brand's Creative Lead unless the owner picks someone else on its creative team. */
  const [assignee, setAssignee] = useState(() => (brief ? brief.assigneeStakeholderId ?? env.defaultAssigneeFor(brief.brandId) : ""));

  const guide = BRIEF_GUIDES[draft.side];
  const model = draft.brandId ? env.modelOf(draft.brandId) : "mixed";
  /* CRE-004: the styles on offer; a retailer-selling company's mixed brand briefs as B2C. */
  const sides = formSidesFor(model, brief ? brief.side : null);
  const products = env.productOptionsFor(draft.brandId);
  const owner = brief ? env.isOwner(brief) : env.canCreate;
  /* CRE-002 (Assumption): a brief with a lead moves on once the lead approves it. */
  const waitsOnLead = !!brief?.leadReview && brief.leadReview.state !== "Approved";

  const changeBrand = (brandId: string) => {
    setDraft((d) => draftForBrand(d, brandId, formSidesFor(env.modelOf(brandId))[0]));
    setBlocked(null);
  };

  const persist = (): string | null => {
    const found = validateBriefDraft(draft, env.draftContext(draft));
    setErrors(found);
    return hasErrors(found) ? null : env.saveBrief(draft, brief, owner ? assignee : undefined);
  };

  const save = () => {
    const id = persist();
    if (!id) return;
    toast.success(`${id} saved.`);
    onClose();
  };

  /* The check reads the form as it stands, so a proof point typed just now counts. */
  const move = () => {
    if (!brief) return;
    const merged = { ...brief, ...draft };
    const blockers = moveToConceptBlockers(merged, env.claims.records, undefined, env.role);
    setBlocked(blockers.length > 0 ? { title: "Cannot move to concept stage", items: blockers } : null);
    if (blockers.length > 0 || !persist()) return;
    env.moveToConcept(merged);
    toast.success(`${brief.id} moved to concept stage.`);
    onClose();
  };

  const send = () => {
    if (!brief || !persist()) return;
    const refused = env.sendForReview({ ...brief, ...draft });
    if (refused) return void toast.error(refused);
    toast.success(`${brief.id} sent for review.`);
    onClose();
  };

  /* CRE-003: the assignee hears the brief is theirs, with its due date. */
  const sendCreative = () => {
    if (!brief || !persist()) return;
    const refused = env.sendBriefToCreative({ ...brief, ...draft }, assignee);
    if (refused) return void toast.error(refused);
    toast.success(`${brief.id} sent to ${env.personName(assignee)}.`);
    onClose();
  };

  const close = () => {
    if (!brief) return;
    const blockers = closeBlockers(brief, env.tests.records);
    setBlocked(blockers.length > 0 ? { title: "Cannot close this brief", items: blockers } : null);
    if (blockers.length > 0) return;
    env.closeBrief(brief);
    toast.success(`${brief.id} closed.`);
    onClose();
  };

  return (
    <div className="space-y-3">
      {brief && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <ProgressBadge progress={env.progressOf(brief)} />
          {brief.claimIds.length > 0 && <>Claims <ClaimReviewBadge state={brief.claimReview.state} /></>}
        </div>
      )}
      {brief && <LeadReviewLine env={env} brief={brief} />}
      {brief && <BriefRoute env={env} brief={brief} />}
      {brief && <DecisionLine env={env} brief={brief} />}
      {brief && <CreativeHandoffLine env={env} brief={brief} />}
      <p className="text-xs text-muted-foreground">Fields marked * are required. {draft.side} briefs read {guide.label.toLowerCase()}.</p>
      <ErrorSummary errors={errors} />
      {blocked && <BlockedNote title={blocked.title} items={blocked.items} />}

      <Field id="brief-title" label="Title *" error={errors.title}>
        <Input id="brief-title" value={draft.title} onChange={(e) => change({ title: e.target.value })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        {brief ? (
          <Field label="Brand"><p className="text-sm">{env.brandName(draft.brandId)}</p></Field>
        ) : (
          <PickList label="Brand *" value={draft.brandId} onChange={changeBrand} options={env.brandOptions} error={errors.brandId} />
        )}
        {products.length > 0 ? (
          <PickList label="Product *" value={draft.productId} onChange={(productId) => change({ productId })} options={products} error={errors.productId} />
        ) : (
          <Field label="Product"><p className="text-xs text-muted-foreground">This brand has no products, so the brief links to the brand alone.</p></Field>
        )}
        <PickList label="Campaign *" value={draft.campaignId} onChange={(campaignId) => change({ campaignId })} options={env.campaignOptionsFor(draft.brandId)} error={errors.campaignId} />
        {sides.length > 1 ? (
          <PickList
            label="Brief style *"
            value={draft.side}
            onChange={(side) => change({ side: side as BriefSide, tone: "" })}
            options={sides.map((s) => ({ value: s, label: `${s}: ${BRIEF_GUIDES[s].label}` }))}
            error={errors.side}
            hint="This brand serves both, so choose one."
          />
        ) : (
          <Field label="Brief style"><p className="text-sm">{draft.side}: {guide.label}</p></Field>
        )}
      </div>
      <Field id="brief-objective" label="Objective *" error={errors.objective} hint={guide.objective}>
        <Textarea id="brief-objective" rows={2} value={draft.objective} onChange={(e) => change({ objective: e.target.value })} />
      </Field>
      <Field id="brief-audience" label="Audience *" error={errors.audience}>
        <Input id="brief-audience" value={draft.audience} onChange={(e) => change({ audience: e.target.value })} />
      </Field>
      <Field id="brief-message" label="Message *" error={errors.message} hint={guide.message}>
        <Textarea id="brief-message" rows={2} value={draft.message} onChange={(e) => change({ message: e.target.value })} />
      </Field>
      <Field id="brief-proof" label="Proof point * (needed for concept stage)" error={errors.proofPoint} hint={guide.proof}>
        <Textarea id="brief-proof" rows={2} value={draft.proofPoint} onChange={(e) => change({ proofPoint: e.target.value })} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="brief-cta" label="Call to action *" error={errors.callToAction} hint={guide.cta}>
          <Input id="brief-cta" value={draft.callToAction} onChange={(e) => change({ callToAction: e.target.value })} />
        </Field>
        <PickList label="Tone *" value={draft.tone} onChange={(tone) => change({ tone })} options={toneOptions(draft.side).map((t) => ({ value: t, label: t }))} error={errors.tone} />
        <Field id="brief-deadline" label="Deadline *" error={errors.deadline}>
          <Input id="brief-deadline" type="date" value={draft.deadline} onChange={(e) => change({ deadline: e.target.value })} />
        </Field>
      </div>
      <CheckList
        label="Channels *"
        hint="Only channels this brand's business model may use."
        options={env.channelOptionsFor(draft.brandId, brief?.channelIds)}
        selected={draft.channelIds}
        onChange={(channelIds) => change({ channelIds })}
        error={errors.channelIds}
        columns
      />
      <CheckList
        label="Mandatory claims"
        hint="Approved, in-date claims of this brand and corporate ones. Changing them sends the brief back to legal."
        options={env.claimOptionsFor(draft.brandId)}
        selected={draft.claimIds}
        onChange={(claimIds) => change({ claimIds })}
        error={errors.claimIds}
      />
      {brief && owner && brief.stage !== "Closed" && (
        <PickList
          label="Assign to"
          value={assignee}
          onChange={setAssignee}
          options={env.assigneeOptionsFor(brief.brandId)}
          hint="Who on the brand's creative team makes the work. Send to creative tells them."
        />
      )}
      {brief && <CopyDeckSection env={env} brief={brief} />}

      <DialogFooter className="flex-wrap gap-2 sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {brief?.stage === "Draft" && owner && (
            <Button variant="outline" onClick={move} disabled={waitsOnLead} title={waitsOnLead ? LEAD_APPROVAL_WAIT : undefined}>Move to concept stage</Button>
          )}
          {brief?.stage === "Draft" && owner && waitsOnLead && <span className="self-center text-xs text-muted-foreground">{LEAD_APPROVAL_WAIT}</span>}
          {brief && env.canSend(brief) && <Button variant="outline" onClick={send}>Send for review</Button>}
          {brief?.stage === "Concept" && owner && <Button variant="outline" onClick={sendCreative} disabled={!assignee}>Send to creative</Button>}
          {brief?.stage === "Concept" && owner && <Button variant="outline" onClick={close}>Close brief</Button>}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save brief</Button>
        </div>
      </DialogFooter>
    </div>
  );
}

/** CRE-002. Where the brief stands with the lead it went to, and the lead's note when it came back. */
function LeadReviewLine({ env, brief }: { env: CreativeEnv; brief: CreativeBrief }) {
  const review = brief.leadReview;
  if (!review) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="brief-lead-review">
      <LeadReviewBadge review={review} personName={env.personName} />
      {review.state === "Waiting" && <span className="text-muted-foreground">In review since {fmtDateShort(review.submittedAt)}</span>}
      {review.state === "Approved" && review.decidedAt && <span className="text-muted-foreground">Approved {fmtDateShort(review.decidedAt)}</span>}
      {review.state === "Changes requested" && review.note && <span>{review.note}</span>}
    </div>
  );
}

function BriefSummary({ env, brief }: { env: CreativeEnv; brief: CreativeBrief }) {
  const rows: [string, string][] = [
    ["Brand", env.brandName(brief.brandId)],
    ["Product", env.productName(brief.productId)],
    ["Campaign", env.campaignName(brief.campaignId)],
    ["Brief style", `${brief.side}: ${BRIEF_GUIDES[brief.side].label}`],
    ["Objective", brief.objective],
    ["Audience", brief.audience],
    ["Message", brief.message],
    ["Proof point", brief.proofPoint || "None yet"],
    ["Call to action", brief.callToAction],
    ["Tone", brief.tone],
    ["Channels", brief.channelIds.map(env.channelName).join(", ")],
    ["Mandatory claims", brief.claimIds.join(", ") || "None"],
    ["Deadline", fmtDateShort(brief.deadline)],
    ["Owner", env.personName(brief.ownerStakeholderId)],
    ...(brief.assigneeStakeholderId ? [["Assigned to", env.personName(brief.assigneeStakeholderId)] as [string, string]] : []),
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <ProgressBadge progress={env.progressOf(brief)} />
        <span>{brief.stage === "Closed" ? "This brief is closed." : "View only for your role."}</span>
      </div>
      <LeadReviewLine env={env} brief={brief} />
      <BriefRoute env={env} brief={brief} />
      <DecisionLine env={env} brief={brief} />
      <CreativeHandoffLine env={env} brief={brief} />
      <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[10rem_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <CopyDeckSection env={env} brief={brief} />
    </div>
  );
}
