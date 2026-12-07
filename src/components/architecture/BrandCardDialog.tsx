/** FR-4.1.02. One brand card with its role. A card moves to approved only with a target and an owner. */

import { useRef, useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field } from "@/components/programs/shared";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  BRAND_ROLES, CMO_ROLE, ENDORSEMENT_PRESETS, VP_BRAND_ROLE, cardApprovalBlockers, cardPatch, draftFromCard,
  endorsedByCorporate, endorsementKind, endorserOf, hasErrors, orphanGap, ownerOptions, positioningOptions, targetSegmentOptions,
  validateCardDraft,
  type BrandRoleKind, type CardDraft, type FieldErrors,
} from "@/data/enterprise/architecture";
import type { BrandCard, BrandCardStatus } from "@/data/enterprise/brandMarket";
import { businessModelOf } from "@/data/enterprise";
import { routablePeople } from "@/data/enterprise/access";
import { BusinessModelTag, GatedLink, LockNotice, PickList } from "./shared";
import type { ArchitectureEnv } from "./useArchitectureEnv";

const NONE = "none";
const STATUSES: readonly BrandCardStatus[] = ["Draft", "Approved", "Retired"];

export function BrandCardDialog(props: {
  env: ArchitectureEnv;
  card: BrandCard;
  onClose: () => void;
  onOpenVersions: () => void;
}) {
  const { env, card, onClose, onOpenVersions } = props;
  const roleRecord = env.roles.records.find((r) => r.brandId === card.brandId);
  const [draft, setDraft] = useState<CardDraft>(() => draftFromCard(card, roleRecord));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmRetire, setConfirmRetire] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const change = (patch: Partial<CardDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const brand = env.db.brands.find((b) => b.id === card.brandId);
  const editable = env.canEdit && !env.lockReason;
  const readOnly = !editable;
  const name = brand?.name ?? card.brandId;

  const endorser = brand ? endorserOf(brand, draft.endorsementRule, env.db.brands) : undefined;
  const kind = endorsementKind(draft.endorsementRule);
  const corporate = endorsedByCorporate(draft.endorsementRule, env.db.org.name);
  const readsAs =
    corporate
      ? `The map reads this as endorsed by ${env.db.org.name}, the corporate brand.`
      : kind === "endorsed"
      ? endorser ? `The map reads this as endorsed by ${env.brandName(endorser)}.` : "This endorses, but names no brand and there is no parent, so the map draws no line."
      : kind === "standalone" ? "The map reads this as standing alone." : "The map draws no endorsement line for this rule.";
  const gap = brand ? orphanGap(brand, draft.role, { endorserId: endorser, status: draft.status }) : null;
  const blockers = draft.status === "Draft" ? cardApprovalBlockers(draft, env.cardContext) : [];

  const commit = () => {
    env.cards.updateIn(card.id, cardPatch(draft));
    const rolePatch = { role: draft.role, personaIds: draft.personaIds };
    if (roleRecord) env.roles.updateIn(roleRecord.id, rolePatch);
    else env.roles.createIn({ id: `BRL-${card.brandId}`, brandId: card.brandId, ...rolePatch });
    toast.success(`${name} card saved`, { description: draft.status === card.status ? undefined : `Status is now ${draft.status}.` });
    onClose();
  };

  const save = () => {
    const found = validateCardDraft(draft, card, env.role, env.cardContext);
    setErrors(found);
    /* Save sits at the foot of a long form, so bring the summary into view. */
    if (hasErrors(found)) topRef.current?.scrollIntoView?.({ block: "start" });
    if (hasErrors(found) || readOnly) return;
    if (draft.status === "Retired" && card.status !== "Retired") setConfirmRetire(true);
    else commit();
  };

  const togglePersona = (id: string, on: boolean) =>
    change({ personaIds: on ? [...draft.personaIds, id] : draft.personaIds.filter((p) => p !== id) });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>Brand card {card.id}. Fields here feed the architecture version that is open.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4" ref={topRef}>
          <ErrorSummary errors={errors} />
          {env.lockReason && <LockNotice reason={env.lockReason} onOpenVersions={() => { onClose(); onOpenVersions(); }} />}
          {!env.canEdit && (
            <p role="status" className="rounded-md border p-3 text-xs text-muted-foreground">
              The {VP_BRAND_ROLE} (VP Brand) and the {CMO_ROLE} edit brand cards. This card is read-only for you.
            </p>
          )}
          {blockers.length > 0 && (
            <div data-testid="approval-blockers" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              <p className="font-medium">This card cannot move to approved yet</p>
              <ul className="mt-1 list-disc pl-4">
                {blockers.map((b) => <li key={b.field}>{b.message}</li>)}
              </ul>
            </div>
          )}

          <Field id="card-name" label="Name" hint="The name comes from the brand record.">
            <Input id="card-name" value={name} disabled />
          </Field>
          <Field id="card-job" label="Job" error={errors.job}>
            <Textarea id="card-job" rows={2} value={draft.job} disabled={readOnly} onChange={(e) => change({ job: e.target.value })} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <PickList
              label="Target segment"
              value={draft.targetSegmentId}
              onChange={(targetSegmentId) => change({ targetSegmentId })}
              options={targetSegmentOptions(card.brandId, env.segments.records, card.targetSegmentId).map((s) => ({ value: s.id, label: s.name }))}
              placeholder="Choose a target segment"
              error={errors.targetSegmentId}
              hint={<>Read live from <GatedLink role={env.role} to="/stp">targeting</GatedLink>.</>}
              disabled={readOnly}
            />
            <PickList
              label="Owner"
              value={draft.ownerStakeholderId}
              onChange={(ownerStakeholderId) => change({ ownerStakeholderId })}
              options={ownerOptions(routablePeople(), card.brandId, card.ownerStakeholderId).map((s) => ({ value: s.id, label: s.name }))}
              placeholder="Choose an owner"
              error={errors.ownerStakeholderId}
              disabled={readOnly}
            />
          </div>

          <Field id="card-rule" label="Endorsement rule" hint={readsAs}>
            <Textarea id="card-rule" rows={2} value={draft.endorsementRule} disabled={readOnly} onChange={(e) => change({ endorsementRule: e.target.value })} />
          </Field>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => change({ endorsementRule: ENDORSEMENT_PRESETS.standalone })}>Use: stands alone</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => change({ endorsementRule: ENDORSEMENT_PRESETS.endorsed })}>Use: endorsed by parent</Button>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <PickList
              label="Positioning"
              value={draft.positioningId || NONE}
              onChange={(value) => change({ positioningId: value === NONE ? "" : value })}
              options={[
                { value: NONE, label: "No positioning linked" },
                ...positioningOptions(card.brandId, env.positionings.records, card.positioningId).map((p) => ({ value: p.id, label: `${p.id}: ${p.target}` })),
              ]}
              hint={draft.positioningId ? <GatedLink role={env.role} to="/stp">Open positioning {draft.positioningId}</GatedLink> : undefined}
              disabled={readOnly}
            />
            <PickList
              label="Status"
              value={draft.status}
              onChange={(status) => change({ status: status as BrandCardStatus })}
              options={STATUSES.map((s) => ({ value: s, label: s }))}
              error={errors.status}
              disabled={readOnly}
            />
          </div>

          <div className="space-y-3 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Brand role <BusinessModelTag model={businessModelOf(card.brandId, env.edb)} />
            </div>
            <PickList
              label="Role"
              value={draft.role || NONE}
              onChange={(value) => change({ role: value === NONE ? "" : (value as BrandRoleKind) })}
              options={[{ value: NONE, label: "No role" }, ...BRAND_ROLES.map((r) => ({ value: r, label: r }))]}
              error={gap ? `Orphan: ${gap}.` : undefined}
              disabled={readOnly}
            />
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Target personas</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {env.personas.records.map((persona) => {
                  const label = `${env.personaName(persona.id)} (${persona.businessModel}, ${persona.roleType})`;
                  return (
                    <label key={persona.id} className="flex items-start gap-2 text-xs">
                      <Checkbox
                        aria-label={label}
                        checked={draft.personaIds.includes(persona.id)}
                        disabled={readOnly}
                        onCheckedChange={(on) => togglePersona(persona.id, on === true)}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{editable ? "Cancel" : "Close"}</Button>
          {editable && <Button onClick={save}>Save card</Button>}
        </DialogFooter>

        <AlertDialog open={confirmRetire} onOpenChange={setConfirmRetire}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Retire the {name} card?</AlertDialogTitle>
              <AlertDialogDescription>
                A retired card drops out of the next published version. Its brand stays on the map, marked as retired.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep the card</AlertDialogCancel>
              <AlertDialogAction onClick={commit}>Retire card</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
