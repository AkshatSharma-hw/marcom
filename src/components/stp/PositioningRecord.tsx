/**
 * FR-3.2.04. The statement builder and the record itself. The status on screen is
 * always the live one, so a returned test result changes it under the open form
 * without touching what is being typed.
 */

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ApprovalState, Positioning, ProofLink } from "@/data/enterprise/brandMarket";
import { segmentOfBrand } from "@/data/enterprise/creative";
import {
  approvalBlockers, canApprovePositioning, conceptTestFrom, draftChanged, draftFromPositioning, emptyPositioningDraft,
  hasErrors, offeredProof, positioningFromDraft, positioningSentence, proofLinkProblem, sendToTestBlockers,
  statusAfterEdit, validatePositioningDraft, type PositioningDraft, type StpErrors,
} from "@/data/enterprise/stp";
import { ConceptTestPanel } from "./ConceptTestPanel";
import type { StpEnv } from "./useStpEnv";

const NO_PRODUCT = "none";

interface RecordProps {
  env: StpEnv;
  positioning?: Positioning;
  onCreated: (id: string) => void;
  onClose: () => void;
}

function linkLabel(env: StpEnv, link: ProofLink): string {
  if (link.kind === "insight") {
    const title = env.insights.find((i) => i.id === link.id)?.title;
    return title ? `${link.id}: ${title}` : link.id;
  }
  const test = env.tests.records.find((t) => t.id === link.id);
  return test?.outcome ? `${link.id}: concept test ${test.outcome.toLowerCase()} at ${test.topBoxPct?.toFixed(1)}% (simulated)` : link.id;
}

/** The three states a statement moves through, in order, read from its live status. */
const STATUS_ROUTE: readonly ApprovalState[] = ["Draft", "In review", "Approved"];

function statusSteps(status: ApprovalState): WorkflowStep[] {
  const at = STATUS_ROUTE.indexOf(status);
  return STATUS_ROUTE.map((step, index) => ({
    id: step,
    label: step,
    /* An approved statement has nothing left to do, so its last step is done rather than current. */
    state: index < at || status === "Approved" ? "done" : index === at ? "current" : "upcoming",
    owner: step === "Draft" ? "Brand Manager or strategy lead" : step === "Approved" ? "Strategy lead" : undefined,
  }));
}

export function PositioningRecord({ env, positioning, onCreated, onClose }: RecordProps) {
  const [draft, setDraft] = useState<PositioningDraft>(() =>
    positioning ? draftFromPositioning(positioning) : emptyPositioningDraft(env.scope.brandId ?? ""),
  );
  const [errors, setErrors] = useState<StpErrors>({});
  const [blocked, setBlocked] = useState<{ title: string; items: string[] } | null>(null);
  const change = (patch: Partial<PositioningDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const id = positioning?.id ?? "";
  const canEdit = positioning ? env.canEditPositioning(positioning.brandId) : true;
  const canApprove = Boolean(positioning) && canApprovePositioning(env.role, draft.brandId, env.actorBrandIds);
  const products = env.edb.products.filter((p) => p.brandId === draft.brandId);
  const others = env.positionings.records.filter((p) => p.id !== id);
  const offers = offeredProof({ id, brandId: draft.brandId, proofLinks: draft.proofLinks }, env.insights, env.tests.records, env.db.brands);
  const segment = env.segments.records.find((s) => s.id === draft.targetSegmentId);
  const dirty = positioning ? draftChanged(positioning, draft) : true;

  /* Status is passed only by an action that decides it; a plain save derives it. */
  const persist = (status?: ApprovalState): boolean => {
    const found = validatePositioningDraft(draft, others, products.map((p) => p.id));
    setErrors(found);
    if (hasErrors(found)) return false;
    const fields = positioningFromDraft(draft);
    if (positioning) {
      env.positionings.updateIn(positioning.id, { ...fields, status: status ?? statusAfterEdit(positioning, draft) });
    } else {
      onCreated(env.positionings.createIn({ ...fields, status: status ?? "Draft" }, "POS-"));
    }
    return true;
  };

  const save = () => {
    setBlocked(null);
    if (!persist()) return;
    const reopened = positioning?.status === "Approved" && dirty;
    toast.success(reopened ? "Saved. The wording changed, so the statement is back in draft." : "Statement saved.");
  };

  const submit = () => {
    setBlocked(null);
    if (persist("In review")) toast.success("Sent for review.");
  };

  const approve = () => {
    const blockers = approvalBlockers(draft, id, env.proof);
    setBlocked(blockers.length > 0 ? { title: "Approval blocked", items: blockers } : null);
    if (blockers.length > 0) return;
    if (persist("Approved")) toast.success("Statement approved.");
  };

  const send = () => {
    if (!positioning) return;
    const blockers = sendToTestBlockers(draft, positioning.id, env.tests.records);
    setBlocked(blockers.length > 0 ? { title: "Not sent", items: blockers } : null);
    if (blockers.length > 0 || !persist()) return;
    const created = env.tests.createIn(conceptTestFrom({ ...positioning, ...positioningFromDraft(draft) }, segment?.personaIds ?? [], env.actorId), "CPT-");
    toast.success(`${created} created. Simulated, so nothing left this app.`);
  };

  const addProof = (value: string) => {
    const offer = offers.find((o) => `${o.link.kind}:${o.link.id}` === value);
    if (!offer) return;
    change({ proofLinks: [...draft.proofLinks, offer.link], proof: draft.proof.trim() ? draft.proof : offer.wording });
    setBlocked(null);
  };

  return (
    <Card data-testid="positioning-record">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            {positioning ? positioning.id : "New positioning"}
            {positioning && <span data-testid="record-status"><StatusBadge status={positioning.status} /></span>}
          </CardTitle>
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {positioning && <WorkflowPreview label={`Approval route of ${positioning.id}`} steps={statusSteps(positioning.status)} />}
        <ErrorSummary errors={errors} />
        {blocked && (
          <div role="alert" data-testid="positioning-block" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <p className="font-medium">{blocked.title}</p>
            <ul className="mt-1 list-disc pl-4">{blocked.items.map((text) => <li key={text}>{text}</li>)}</ul>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <fieldset className="space-y-3" disabled={!canEdit}>
            <legend className="sr-only">Statement fields</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <PickList
                id="pos-brand"
                label="Brand"
                value={draft.brandId}
                onChange={(brandId) => change({ brandId, productId: "" })}
                options={env.db.brands
                  .filter((b) => b.id === positioning?.brandId || (env.scopeBrandIds.includes(b.id) && env.canEditPositioning(b.id)))
                  .map((b) => ({ value: b.id, label: b.name }))}
                error={errors.brandId}
              />
              <PickList
                id="pos-product"
                label="Product"
                value={draft.productId || (products.length > 0 ? "" : NO_PRODUCT)}
                onChange={(value) => change({ productId: value === NO_PRODUCT ? "" : value })}
                options={products.length > 0 ? products.map((p) => ({ value: p.id, label: p.name })) : [{ value: NO_PRODUCT, label: "Brand level: no products" }]}
                error={errors.productId}
              />
            </div>
            <PickList
              id="pos-segment"
              label="Target segment"
              value={draft.targetSegmentId}
              onChange={(targetSegmentId) =>
                change({ targetSegmentId, target: draft.target.trim() ? draft.target : env.segmentName(targetSegmentId) })
              }
              options={env.scopedSegments
                /* CRE-015: only the record's brand's segments (a stored pick stays listed). */
                .filter((s) => !draft.brandId || segmentOfBrand(s, draft.brandId) || s.id === positioning?.targetSegmentId)
                .map((s) => ({ value: s.id, label: s.isTarget ? `${s.name} (target)` : s.name }))}
              hint={segment && segment.personaIds.length > 0 ? `Personas: ${segment.personaIds.map(env.personaLabel).join(", ")}` : undefined}
              error={errors.targetSegmentId}
            />
            <Field id="pos-target" label="Target" error={errors.target}>
              <Input id="pos-target" value={draft.target} onChange={(e) => change({ target: e.target.value })} />
            </Field>
            <Field id="pos-category" label="Category" error={errors.category}>
              <Input id="pos-category" value={draft.category} onChange={(e) => change({ category: e.target.value })} />
            </Field>
            <Field id="pos-benefit" label="Benefit" error={errors.benefit}>
              <Textarea id="pos-benefit" rows={2} value={draft.benefit} onChange={(e) => change({ benefit: e.target.value })} />
            </Field>
            <Field id="pos-proof" label="Proof" hint="This is the wording. Approval also needs a linked source.">
              <Textarea id="pos-proof" rows={2} value={draft.proof} onChange={(e) => change({ proof: e.target.value })} />
            </Field>
          </fieldset>

          <div className="space-y-3">
            <section className="rounded-md border bg-muted/40 p-3" aria-label="Statement preview">
              <p className="text-xs text-muted-foreground">Full statement</p>
              <p className="mt-1 text-sm" data-testid="statement-preview" aria-live="polite">{positioningSentence(draft)}</p>
            </section>

            <section className="space-y-2 rounded-md border p-3" aria-label="Linked proof" data-testid="proof-links">
              <p className="text-sm font-medium">Linked proof</p>
              {draft.proofLinks.length === 0 && (
                <p className="text-xs text-destructive">No linked proof. This statement cannot be approved until it has one.</p>
              )}
              <ul className="space-y-1">
                {draft.proofLinks.map((link) => {
                  const problem = proofLinkProblem(link, id, env.proof);
                  return (
                    <li key={`${link.kind}:${link.id}`} className="flex items-start justify-between gap-2 text-xs">
                      <span>
                        {linkLabel(env, link)}
                        {problem && <span className="block text-destructive">{problem}</span>}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`Remove ${link.id}`}
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => change({ proofLinks: draft.proofLinks.filter((l) => l !== link) })}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {canEdit && (
                offers.length > 0 ? (
                  <PickList
                    id="pos-add-proof"
                    label="Add proof"
                    value=""
                    onChange={addProof}
                    options={offers.map((o) => ({ value: `${o.link.kind}:${o.link.id}`, label: o.label }))}
                    placeholder="Choose an insight or a passed test"
                    hint="M2.1 insights on this brand or its parent and child brands, and this statement's passed concept tests."
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">No M2.1 insight covers this brand yet. A passed concept test can serve as proof instead.</p>
                )
              )}
            </section>

            {positioning && <ConceptTestPanel env={env} positioning={positioning} canEdit={canEdit} onSend={send} />}
          </div>
        </div>

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={save} disabled={!dirty}>{positioning ? "Save changes" : "Create statement"}</Button>
            {positioning?.status === "Draft" && <Button size="sm" variant="outline" onClick={submit}>Submit for review</Button>}
            {canApprove && positioning?.status !== "Approved" && <Button size="sm" onClick={approve}>Approve statement</Button>}
            {!canApprove && positioning && <span className="text-xs text-muted-foreground">A strategy lead approves this statement.</span>}
            {positioning?.status === "Approved" && dirty && (
              <span className="text-xs text-muted-foreground">Saving these changes returns the statement to draft.</span>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Your role can read this statement. A strategy lead or the brand's Brand Manager edits it.</p>
        )}
      </CardContent>
    </Card>
  );
}
