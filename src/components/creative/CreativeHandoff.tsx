/**
 * CRE-003 and CRE-006. Handing a brief to creative: who it is with, the copy deck the
 * Copywriter sends to the Creative Lead, and the visual a concept asks of the Graphic
 * Designer. Every rule is in `creative.ts`; these only show it and store the result.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { LeadReviewBadge } from "@/components/approvals/LeadReviewBadge";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  copyDeckDraftOf, validateCopyDeck, validateVisualDraft,
  type CopyDeckDraft, type CreativeBrief, type CreativeConcept, type VisualDraft,
} from "@/data/enterprise/creative";
import type { DraftErrors } from "@/data/enterprise/programs";
import { hasErrors } from "@/data/enterprise/stp";
import { TODAY } from "@/data/selectors/campaignSelectors";
import { fmtDateShort } from "@/lib/format";
import type { CreativeEnv } from "./useCreativeEnv";

/** CRE-003. Who the brief is with, once it was sent to creative, and where they add concepts. */
export function CreativeHandoffLine({ env, brief }: { env: CreativeEnv; brief: CreativeBrief }) {
  const sent = brief.sentToCreative;
  const concepts = !env.canWork(brief) && env.canConcept(brief);
  if (!sent && !concepts) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="brief-handoff">
      {sent && brief.assigneeStakeholderId && (
        <>With creative: {env.personName(brief.assigneeStakeholderId)}, sent by {env.personName(sent.by)} on {fmtDateShort(sent.at)}. </>
      )}
      {concepts && (
        <>
          You add and edit concepts on this brief.{" "}
          <Link className="underline underline-offset-2" to={`/creative?tab=concepts&brief=${brief.id}`}>Open the concept board</Link>
        </>
      )}
    </p>
  );
}

/**
 * CRE-006 (Assumption). The copy deck: the Copywriter writes and submits it; everyone who
 * opens the brief reads it and where it stands with the Creative Lead.
 */
export function CopyDeckSection({ env, brief }: { env: CreativeEnv; brief: CreativeBrief }) {
  const writer = env.canWriteDeck(brief);
  const deck = brief.copyDeck;
  const [draft, setDraft] = useState<CopyDeckDraft>(() => copyDeckDraftOf(deck));
  const [errors, setErrors] = useState<DraftErrors>({});
  if (!writer && !deck) return null;
  const change = (patch: Partial<CopyDeckDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const headline = (i: number, value: string) => change({ headlines: draft.headlines.map((h, j) => (j === i ? value : h)) });

  const check = (): boolean => {
    const found = validateCopyDeck(draft, brief.brandId, env.claims.records);
    setErrors(found);
    return !hasErrors(found);
  };
  const save = () => {
    if (!check()) return;
    const refused = env.saveCopyDeck(brief, draft);
    if (refused) return void toast.error(refused);
    toast.success(`Copy deck on ${brief.id} saved.`);
  };
  const submit = () => {
    if (!check()) return;
    const refused = env.submitDeck(brief, draft);
    if (refused) return void toast.error(refused);
    toast.success(`Copy deck on ${brief.id} sent for review.`);
  };

  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="Copy deck" data-testid="copy-deck">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">Copy deck</h3>
        {deck?.review && <LeadReviewBadge review={deck.review} personName={env.personName} />}
        {deck?.review?.state === "Changes requested" && deck.review.note && <span className="text-xs">{deck.review.note}</span>}
      </div>
      {writer ? (
        <>
          <ErrorSummary errors={errors} />
          {draft.headlines.map((h, i) => (
            <Field key={i} id={`deck-headline-${i}`} label={i === 0 ? "Headline variant 1 *" : `Headline variant ${i + 1}`} error={i === 0 ? errors.headlines : undefined}>
              <Input id={`deck-headline-${i}`} value={h} onChange={(e) => headline(i, e.target.value)} />
            </Field>
          ))}
          <Field id="deck-body" label="Body copy *" error={errors.body}>
            <Textarea id="deck-body" rows={3} value={draft.body} onChange={(e) => change({ body: e.target.value })} />
          </Field>
          <Field id="deck-claim" label="Claim wording" error={errors.claimWording} hint="Optional. Claim wording names the library claim it comes from.">
            <Textarea id="deck-claim" rows={2} value={draft.claimWording} onChange={(e) => change({ claimWording: e.target.value })} />
          </Field>
          <PickList
            label="Claim source"
            value={draft.claimId}
            onChange={(claimId) => change({ claimId })}
            options={env.claimOptionsFor(brief.brandId)}
            placeholder="No claim"
            error={errors.claimId}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={save}>Save copy deck</Button>
            <Button size="sm" variant="outline" onClick={submit}>Submit copy deck</Button>
          </div>
        </>
      ) : (
        deck && (
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-xs text-muted-foreground">Headlines</dt>
            <dd>{deck.headlines.join(" / ")}</dd>
            <dt className="text-xs text-muted-foreground">Body copy</dt>
            <dd>{deck.body}</dd>
            <dt className="text-xs text-muted-foreground">Claim wording</dt>
            <dd>{deck.claimWording ? `${deck.claimWording} (${deck.claimId})` : "None"}</dd>
            <dt className="text-xs text-muted-foreground">Written by</dt>
            <dd>{env.personName(deck.authorStakeholderId)}</dd>
          </dl>
        )
      )}
    </section>
  );
}

/** CRE-003. "Visual needed" on a concept card, and the asset it became. */
export function VisualLine({ env, concept }: { env: CreativeEnv; concept: CreativeConcept }) {
  const visual = concept.visual;
  if (!visual) return null;
  return (
    <p className="text-xs" data-testid="concept-visual">
      {visual.assetId
        ? `Visual: ${visual.assetName ?? visual.assetId} (${visual.assetId}), from ${env.personName(visual.assigneeStakeholderId)}`
        : `Visual needed: ${env.personName(visual.assigneeStakeholderId)}, due ${fmtDateShort(visual.due)}`}
    </p>
  );
}

export function RequestVisualDialog({ env, brief, concept, onClose }: { env: CreativeEnv; brief: CreativeBrief; concept: CreativeConcept; onClose: () => void }) {
  const designers = env.designerOptionsFor(brief.brandId);
  const [draft, setDraft] = useState<VisualDraft>({ assigneeStakeholderId: designers[0]?.value ?? "", due: "", note: "" });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [refused, setRefused] = useState<string | null>(null);
  const change = (patch: Partial<VisualDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const found = validateVisualDraft(draft, brief.brandId, env.db.stakeholders, TODAY);
    setErrors(found);
    if (hasErrors(found)) return;
    const blocked = env.requestVisual(brief, concept, draft);
    setRefused(blocked);
    if (blocked) return;
    toast.success(`Visual requested from ${env.personName(draft.assigneeStakeholderId)}.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="visual-request-dialog">
        <DialogHeader>
          <DialogTitle>Visual needed: {concept.id}</DialogTitle>
          <DialogDescription>{concept.headline}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          {refused && <p className="text-xs text-destructive" role="alert">{refused}</p>}
          <PickList
            label="Assign to *"
            value={draft.assigneeStakeholderId}
            onChange={(assigneeStakeholderId) => change({ assigneeStakeholderId })}
            options={designers}
            error={errors.assigneeStakeholderId}
          />
          <Field id="visual-due" label="Due date *" error={errors.due}>
            <Input id="visual-due" type="date" value={draft.due} onChange={(e) => change({ due: e.target.value })} />
          </Field>
          <Field id="visual-note" label="What the visual needs">
            <Textarea id="visual-note" rows={2} value={draft.note} onChange={(e) => change({ note: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Request visual</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LinkVisualDialog({ env, brief, concept, onClose }: { env: CreativeEnv; brief: CreativeBrief; concept: CreativeConcept; onClose: () => void }) {
  const options = env.visualAssetsFor(brief.brandId);
  const [assetId, setAssetId] = useState("");
  const [refused, setRefused] = useState<string | null>(null);

  const save = () => {
    const blocked = env.deliverVisual(brief, concept, assetId);
    setRefused(blocked);
    if (blocked) return;
    toast.success(`${assetId} linked to ${concept.id}.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="visual-link-dialog">
        <DialogHeader>
          <DialogTitle>Link the visual: {concept.id}</DialogTitle>
          <DialogDescription>The asset keeps its own approval in Asset operations.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {refused && <p className="text-xs text-destructive" role="alert">{refused}</p>}
          <PickList
            label="Asset *"
            value={assetId}
            onChange={setAssetId}
            options={options.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` }))}
            hint="Assets of this brief's brand that have not expired or retired."
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!assetId}>Link visual</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
