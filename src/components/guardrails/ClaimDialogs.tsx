/** FR-4.2.02 and SC-05. Propose a claim, override one, set where it applies, and renew it. */

import { useState } from "react";
import { toast } from "sonner";

import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { businessModelOf } from "@/data/enterprise";
import {
  CLAIM_ROUTE_TEXT, emptyClaimDraft, overrideDraft, requestFromDraft, validateClaimRequest, type ClaimRequestDraft,
} from "@/data/enterprise/guardrailRequests";
import {
  claimCategoriesFor, overrideBlock, renewBlock, validateRenewal, type ClaimCategory, type ClaimRecord,
} from "@/data/enterprise/guardrails";
import type { DraftErrors } from "@/data/enterprise/programs";
import { nextId } from "@/store/DataStore";
import { BlockNote, CheckList } from "./shared";
import { hasErrors, type GuardrailsEnv } from "./useGuardrailsEnv";

/** A brand the lead may act for, starting with the claim's own and then the active scope. */
function actingBrand(env: GuardrailsEnv, claim?: ClaimRecord): string {
  const mine = env.myBrandIds;
  if (claim && mine.includes(claim.brandId)) return claim.brandId;
  return env.scope.brandId && mine.includes(env.scope.brandId) ? env.scope.brandId : (mine[0] ?? "");
}

export function ClaimRequestDialog(props: { env: GuardrailsEnv; overrides?: ClaimRecord; onClose: () => void }) {
  const { env, overrides, onClose } = props;
  const [draft, setDraft] = useState<ClaimRequestDraft>(() => {
    const brandId = actingBrand(env, overrides);
    return overrides ? overrideDraft(overrides, brandId, env.edb) : emptyClaimDraft(brandId);
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<ClaimRequestDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const blocked = overrides ? overrideBlock(overrides, draft.brandId) : null;
  const categories = draft.brandId ? claimCategoriesFor(businessModelOf(draft.brandId, env.edb)) : [];

  const send = () => {
    const found = validateClaimRequest(draft, { claims: env.claims.records, actorBrandIds: env.myBrandIds, edb: env.edb });
    setErrors(found);
    if (hasErrors(found)) return;
    const id = nextId(env.requests.records, "CRQ-");
    /* WF-003: the Creative Lead signs first and is told. */
    env.raiseClaim({ ...requestFromDraft(draft, env.actorId), id });
    toast.success(`${id} sent to ${CLAIM_ROUTE_TEXT}, in that order`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{overrides ? `Override ${overrides.id}` : "Propose a claim"}</DialogTitle>
          <DialogDescription>A claim enters the library only once {CLAIM_ROUTE_TEXT} have all approved it, in that order.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={errors} />
          <PickList
            label="Acting brand"
            value={draft.brandId}
            onChange={(brandId) => change({ brandId, category: "", personaIds: [] })}
            options={env.myBrandIds.map((id) => ({ value: id, label: env.brandName(id) }))}
            error={errors.brandId}
          />
          {blocked ? (
            <BlockNote title="Override blocked" testId="override-blocked">{blocked}</BlockNote>
          ) : (
            <>
              <Field id="claim-wording" label="Claim wording" error={errors.wording}>
                <Textarea id="claim-wording" rows={2} value={draft.wording} onChange={(e) => change({ wording: e.target.value })} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <PickList
                  label="Category"
                  value={draft.category}
                  onChange={(value) => change({ category: value as ClaimCategory })}
                  options={categories.map((c) => ({ value: c, label: c }))}
                  error={errors.category}
                />
                <Field id="claim-expiry" label="Expires on" error={errors.expiresOn}>
                  <Input id="claim-expiry" type="date" value={draft.expiresOn} onChange={(e) => change({ expiresOn: e.target.value })} />
                </Field>
              </div>
              <Field id="claim-proof" label="Proof link" error={errors.proofLink} hint="The in-app path to the evidence, such as /research.">
                <Input id="claim-proof" value={draft.proofLink} onChange={(e) => change({ proofLink: e.target.value })} />
              </Field>
              <CheckList label="Valid markets" options={env.marketOptions} selected={draft.markets} onChange={(markets) => change({ markets })} error={errors.markets} />
              <CheckList
                label="Personas"
                options={env.personaOptionsFor(draft.brandId)}
                selected={draft.personaIds}
                onChange={(personaIds) => change({ personaIds })}
                hint="Leave empty to cover every persona."
              />
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{blocked ? "Close" : "Cancel"}</Button>
          {!blocked && <Button onClick={send}>Send to legal</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ApplicabilityDialog(props: { env: GuardrailsEnv; claim: ClaimRecord; onClose: () => void }) {
  const { env, claim, onClose } = props;
  const [markets, setMarkets] = useState(claim.markets);
  const [personaIds, setPersonaIds] = useState(claim.personaIds);
  const [error, setError] = useState<string>();

  const save = () => {
    if (markets.length === 0) {
      setError("Choose at least one market where the claim is valid.");
      return;
    }
    env.claims.updateIn(claim.id, { markets, personaIds });
    toast.success(`${claim.id} applicability saved`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Applicability of {claim.id}</DialogTitle>
          <DialogDescription>{claim.wording}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={{ markets: error }} />
          <CheckList label="Valid markets" options={env.marketOptions} selected={markets} onChange={setMarkets} error={error} />
          <CheckList
            label="Personas"
            options={env.personaOptionsFor(claim.brandId)}
            selected={personaIds}
            onChange={setPersonaIds}
            hint="Leave empty to cover every persona. The asset check holds assets to this."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save applicability</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RenewDialog(props: { env: GuardrailsEnv; claim: ClaimRecord; onClose: () => void }) {
  const { env, claim, onClose } = props;
  const [expiresOn, setExpiresOn] = useState("");
  const [error, setError] = useState<string>();

  const save = () => {
    const found = renewBlock(claim) ?? validateRenewal(expiresOn);
    setError(found);
    if (found) return;
    env.claims.updateIn(claim.id, { status: "Approved", expiresOn });
    toast.success(`${claim.id} approved again`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Renew {claim.id}</DialogTitle>
          <DialogDescription>{claim.wording}</DialogDescription>
        </DialogHeader>
        <Field id="renew-expiry" label="New expiry date" error={error}>
          <Input id="renew-expiry" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Approve claim</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
