/**
 * FR-4.2.02 and FR-4.2.03. The asset form: a dead claim cannot be selected, the
 * check runs as the form changes, and submit records the route it produced.
 */

import { useState } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  USAGE_TAGS, assetInputOf, assetRoute, claimBlockMessage, claimStatusOf, claimsForBrand, parseIdList, pickClaim,
  submissionFor, validateAssetDraft,
  type AssetClaimsInput, type AssetClaimsRecord, type AssetConflict,
} from "@/data/enterprise/guardrails";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { Asset } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { AssetRoute } from "./AssetRoute";
import { BlockNote, CheckList } from "./shared";
import { hasErrors, type GuardrailsEnv } from "./useGuardrailsEnv";

const ALL_PRODUCTS = "all";

function RouteOutcome({ conflicts }: { conflicts: AssetConflict[] }) {
  const { route, fastTrackBlocked, reason } = assetRoute(conflicts);
  if (!fastTrackBlocked) {
    return (
      <div className="rounded-md border p-3 text-xs" data-testid="asset-check">
        <p className="flex items-center gap-2 font-medium"><StatusBadge status="In progress">{route}</StatusBadge> {reason}</p>
      </div>
    );
  }
  return (
    <BlockNote title={`${reason} Route: ${route.toLowerCase()}.`} testId="asset-check">
      <ul className="list-disc space-y-0.5 pl-4">
        {conflicts.map((c) => <li key={`${c.kind}-${c.message}`}><span className="font-medium">{c.kind}:</span> {c.message}</li>)}
      </ul>
    </BlockNote>
  );
}

export function AssetCheckDialog(props: { env: GuardrailsEnv; asset: Asset; onClose: () => void }) {
  const { env, asset, onClose } = props;
  const overlay = env.overlayFor(asset.id);
  const [draft, setDraft] = useState<AssetClaimsInput>(() => assetInputOf(overlay));
  const [ruleText, setRuleText] = useState(() => (overlay?.citedRuleIds ?? []).join(", "));
  const [claimError, setClaimError] = useState<string>();
  const [errors, setErrors] = useState<DraftErrors>({});
  const change = (patch: Partial<AssetClaimsInput>) => setDraft((d) => ({ ...d, ...patch }));

  const readOnly = !env.canSubmit;
  const current: AssetClaimsInput = { ...draft, citedRuleIds: parseIdList(ruleText) };
  const conflicts = env.checkOf(asset, current);
  const options = claimsForBrand(env.claims.records, asset.brandId);
  const submission = overlay?.submission;

  const toggleClaim = (id: string) => {
    const claim = options.find((c) => c.id === id);
    if (!claim) return;
    const { claimIds, blocked } = pickClaim(draft.claimIds, claim);
    setClaimError(blocked ?? undefined);
    if (blocked) toast.error(blocked);
    change({ claimIds });
  };

  const write = (extra: Pick<AssetClaimsRecord, "submission">) => {
    if (overlay) env.assetClaims.updateIn(asset.id, { ...current, ...extra });
    else env.assetClaims.createIn({ ...current, ...extra, id: asset.id });
  };

  /* A saved edit means the earlier route no longer describes this asset. */
  const save = () => {
    write({ submission: undefined });
    toast.success(`${asset.id} saved`);
  };

  const submit = () => {
    const found = validateAssetDraft(current);
    setErrors(found);
    if (hasErrors(found)) return;
    const made = submissionFor(conflicts, env.actorId);
    write({ submission: made });
    toast.success(`${asset.id} routed to ${made.route.toLowerCase()}`);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{asset.filename}</DialogTitle>
          <DialogDescription>{asset.id}, {env.brandName(asset.brandId)}. Claims, citations and tags here are an overlay on the asset record.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <AssetRoute
            assetId={asset.id}
            overlay={overlay}
            conflicts={conflicts}
            personName={env.personName}
            className="rounded-md border p-3"
          />
          <ErrorSummary errors={{ ...errors, claims: claimError }} />
          <Field label="Claims" error={claimError} hint="Expired and withdrawn claims stay listed but cannot be selected.">
            <div role="group" aria-label="Claims" className="space-y-1.5 rounded-md border p-2">
              {options.map((c) => {
                const dead = Boolean(claimBlockMessage(c));
                return (
                  <div key={c.id} className="flex items-start gap-2" data-testid="claim-option">
                    <Checkbox
                      id={`pick-${c.id}`}
                      className="mt-0.5"
                      checked={draft.claimIds.includes(c.id)}
                      disabled={readOnly}
                      aria-invalid={dead}
                      onCheckedChange={() => toggleClaim(c.id)}
                    />
                    <Label htmlFor={`pick-${c.id}`} className="flex-1 text-sm font-normal">
                      <span className="font-mono text-xs">{c.id}</span> {c.wording}
                      {dead && <span className="block text-xs text-muted-foreground">Expiry date {fmtDate(c.expiresOn)}</span>}
                    </Label>
                    <StatusBadge status={claimStatusOf(c)} className="shrink-0" />
                  </div>
                );
              })}
            </div>
          </Field>
          <Field id="asset-rules" label="Cited rule ids" hint="Comma separated. A citation with no matching rule is flagged.">
            <Input id="asset-rules" disabled={readOnly} value={ruleText} onChange={(e) => setRuleText(e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <CheckList label="Usage tags" disabled={readOnly} options={USAGE_TAGS.map((t) => ({ value: t.id, label: t.label }))} selected={draft.usageTags} onChange={(usageTags) => change({ usageTags })} />
            <CheckList label="Markets" disabled={readOnly} options={env.marketOptions} selected={draft.marketIds} onChange={(marketIds) => change({ marketIds })} error={errors.marketIds} />
          </div>
          <CheckList label="Personas" disabled={readOnly} options={env.personaOptionsFor(asset.brandId)} selected={draft.personaIds} onChange={(personaIds) => change({ personaIds })} />
          {!readOnly && (
            <PickList
              label="Product"
              value={draft.productId ?? ALL_PRODUCTS}
              onChange={(value) => change({ productId: value === ALL_PRODUCTS ? undefined : value })}
              options={[
                { value: ALL_PRODUCTS, label: "No single product" },
                ...env.edb.products.filter((p) => p.brandId === asset.brandId).map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          )}
          <Field id="asset-copy" label="Asset text" hint="Scanned for prohibited wording.">
            <Textarea id="asset-copy" rows={3} disabled={readOnly} value={draft.copy} onChange={(e) => change({ copy: e.target.value })} />
          </Field>
          <RouteOutcome conflicts={conflicts} />
          {submission && (
            <p className="text-xs text-muted-foreground" data-testid="asset-submission">
              Submitted {fmtDate(submission.submittedOn)} by {env.personName(submission.submittedByStakeholderId)}: {submission.route.toLowerCase()}, {submission.conflicts.length} conflicts at the time.
            </p>
          )}
          <p className="text-xs text-muted-foreground">Risk tiers (X3) are not built yet, so this route comes from the rule check alone. Nothing leaves this page.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {!readOnly && <Button variant="outline" onClick={save}>Save</Button>}
          {!readOnly && <Button onClick={submit}>Submit for approval</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
