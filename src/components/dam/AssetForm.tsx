/**
 * FR-6.3.01 and FR-4.2.02. The upload and metadata form. A missing required field
 * holds the file in intake rather than stopping the save, and the claim picker
 * refuses a dead claim and shows its date.
 */

import { useState } from "react";
import { toast } from "sonner";

import { CheckList } from "@/components/guardrails/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorSummary, Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { missingAssetMetadata } from "@/data/enterprise/channelCreative";
import { mediaTypeOfFilename } from "@/data/enterprise/assetRegister";
import {
  ASPECT_RATIOS, MEDIA_TYPES, PACK_SIZE_UNITS, assetKindsFor, contentFromDraft, emptyAssetDraft, hasRunningTime, isPackagingKind,
  validateAssetDraft, type AssetDraft, type AssetKind, type PackSizeUnit,
} from "@/data/enterprise/dam";
import {
  USAGE_TAGS, claimBlockMessage, claimStatusOf, claimsForBrand, pickClaim,
} from "@/data/enterprise/guardrails";
import type { DraftErrors } from "@/data/enterprise/programs";
import type { MediaType } from "@/data/types";
import { fmtDate } from "@/lib/format";
import { HoldNote } from "./shared";
import { hasErrors, type DamEnv } from "./useDamEnv";

/** FR-4.2.02 outside the guardrails page. Dead claims stay listed so the block can be shown. */
function ClaimPicker(props: {
  env: DamEnv;
  brandId: string;
  selected: string[];
  onChange: (claimIds: string[]) => void;
  onBlocked: (message: string | undefined) => void;
  error?: string;
}) {
  const { env, brandId, selected, onChange, onBlocked, error } = props;
  const options = claimsForBrand(env.claims.records, brandId);
  const toggle = (id: string) => {
    const claim = options.find((c) => c.id === id);
    if (!claim) return;
    const { claimIds, blocked } = pickClaim(selected, claim);
    onBlocked(blocked ?? undefined);
    if (blocked) toast.error(blocked);
    onChange(claimIds);
  };
  return (
    <Field label="Claim ID" error={error} hint="Expired and withdrawn claims stay listed but cannot be selected.">
      <div role="group" aria-label="Claim ID" className="space-y-1.5 rounded-md border p-2">
        {options.length === 0 && <p className="text-xs text-muted-foreground">Choose a brand to see its claims.</p>}
        {options.map((c) => {
          const dead = Boolean(claimBlockMessage(c));
          return (
            <div key={c.id} className="flex items-start gap-2" data-testid="dam-claim-option">
              <Checkbox
                id={`dam-claim-${c.id}`}
                className="mt-0.5"
                checked={selected.includes(c.id)}
                aria-invalid={dead}
                onCheckedChange={() => toggle(c.id)}
              />
              <Label htmlFor={`dam-claim-${c.id}`} className="flex-1 text-sm font-normal">
                <span className="font-mono text-xs">{c.id}</span> {c.wording}
                {dead && <span className="block text-xs text-muted-foreground">Expiry date {fmtDate(c.expiresOn)}</span>}
              </Label>
              <StatusBadge status={claimStatusOf(c)} className="shrink-0" />
            </div>
          );
        })}
      </div>
    </Field>
  );
}

interface AssetFieldsProps {
  env: DamEnv;
  draft: AssetDraft;
  onChange: (patch: Partial<AssetDraft>) => void;
  errors: DraftErrors;
  claimError?: string;
  onClaimBlocked: (message: string | undefined) => void;
  /** An upload picks its brand and media type. Neither changes after that. */
  isUpload: boolean;
}

/** DAM-005: the brand's channels, plus any the asset already names so an edit can clear them. */
function channelChoices(env: DamEnv, draft: Pick<AssetDraft, 'brandId' | 'channelKinds'>) {
  const offered = env.assetChannelOptionsFor(draft.brandId);
  const kept = draft.channelKinds
    .filter((kind) => !offered.some((o) => o.value === kind))
    .map((kind) => ({ value: kind, label: env.channelName(kind) }));
  return [...offered, ...kept];
}

export type PackDraft = Pick<AssetDraft, "kind" | "gtin" | "packSizeAmount" | "packSizeUnit">;

/**
 * Packaging artwork: the pack's GTIN and net content. Required for a packaging type, optional
 * for any other. Both upload dialogs (/dam and /assets) use it, with `validateAssetDraft`'s rules.
 */
export function PackFields({ draft, onChange, errors }: {
  draft: PackDraft;
  onChange: (patch: Partial<PackDraft>) => void;
  errors: DraftErrors;
}) {
  const packaging = isPackagingKind(draft.kind);
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="dam-pack-fields">
      <Field
        id="dam-gtin"
        label="GTIN"
        error={errors.gtin}
        hint={packaging ? "Required for packaging artwork. 8, 12, 13 or 14 digits, with the check digit." : "Optional for this type. 8, 12, 13 or 14 digits."}
      >
        <Input id="dam-gtin" inputMode="numeric" value={draft.gtin} onChange={(e) => onChange({ gtin: e.target.value })} />
      </Field>
      <Field
        id="dam-pack-size"
        label="Pack size"
        error={errors.packSize}
        hint={packaging ? "Required for packaging artwork. The net content, for example 750 ml." : "Optional for this type."}
      >
        <div className="flex gap-2">
          <Input
            id="dam-pack-size"
            inputMode="decimal"
            className="flex-1"
            value={draft.packSizeAmount}
            onChange={(e) => onChange({ packSizeAmount: e.target.value })}
          />
          <Select value={draft.packSizeUnit} onValueChange={(unit) => onChange({ packSizeUnit: unit as PackSizeUnit })}>
            <SelectTrigger className="w-28" aria-label="Pack size unit">
              <SelectValue placeholder="Unit" />
            </SelectTrigger>
            <SelectContent>
              {PACK_SIZE_UNITS.map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </Field>
    </div>
  );
}

export function AssetFields(props: AssetFieldsProps) {
  const { env, draft, onChange, errors, claimError, onClaimBlocked, isUpload } = props;
  const kinds = assetKindsFor(env.modelOf(draft.brandId));
  const changeBrand = (brandId: string) =>
    onChange({ brandId, kind: "", channelKinds: [], claimIds: [], personaIds: [] });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="dam-name" label="File name" error={errors.name} hint="Simulated: the file is named here, not stored.">
          <Input
            id="dam-name"
            value={draft.name}
            onChange={(e) => {
              /* ASSET-007: on upload the extension sets the media type, which stays editable. */
              const fromName = isUpload ? mediaTypeOfFilename(e.target.value) : undefined;
              onChange({ name: e.target.value, ...(fromName ? { mediaType: fromName } : {}) });
            }}
          />
        </Field>
        <PickList
          label="Asset type"
          value={draft.kind}
          onChange={(kind) => onChange({ kind: kind as AssetKind })}
          options={kinds.map((kind) => ({ value: kind, label: kind }))}
          error={errors.kind}
        />
        {isUpload && (
          <PickList
            label="Brand"
            value={draft.brandId}
            onChange={changeBrand}
            options={env.brandOptions}
            error={errors.brandId}
          />
        )}
        {isUpload && (
          <PickList
            label="Media type"
            value={draft.mediaType}
            onChange={(mediaType) => onChange({ mediaType: mediaType as MediaType })}
            options={MEDIA_TYPES.map((type) => ({ value: type, label: type }))}
          />
        )}
      </div>
      <PackFields draft={draft} onChange={onChange} errors={errors} />
      <div className="grid gap-3 sm:grid-cols-2">
        <CheckList label="Market" options={env.marketOptions} selected={draft.markets} onChange={(markets) => onChange({ markets })} />
        <CheckList
          label="Channel"
          options={channelChoices(env, draft)}
          selected={draft.channelKinds}
          onChange={(channelKinds) => onChange({ channelKinds })}
          error={errors.channelKinds}
          hint="Only channels this brand may use."
        />
      </div>
      <ClaimPicker
        env={env}
        brandId={draft.brandId}
        selected={draft.claimIds}
        onChange={(claimIds) => onChange({ claimIds, ...(claimIds.length > 0 ? { noClaim: false } : {}) })}
        onBlocked={onClaimBlocked}
        error={claimError ?? errors.claimIds}
      />
      {/* WF-004: an asset that makes no claim says so, and goes to its brand's Brand Manager. */}
      <div className="flex items-center gap-2">
        <Checkbox
          id="dam-no-claim"
          checked={draft.claimIds.length === 0 && draft.noClaim === true}
          disabled={draft.claimIds.length > 0}
          onCheckedChange={(checked) => onChange({ noClaim: checked === true })}
        />
        <Label htmlFor="dam-no-claim" className="text-sm font-normal">No claim on this asset</Label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="dam-rights" label="Usage rights">
          <Input id="dam-rights" value={draft.usageRights} onChange={(e) => onChange({ usageRights: e.target.value })} />
        </Field>
        <Field id="dam-expiry" label="Expiry date" error={errors.expiryDate} hint="The date the rights end. With no date, the asset is not published to channels.">
          <Input id="dam-expiry" type="date" value={draft.expiryDate} onChange={(e) => onChange({ expiryDate: e.target.value })} />
        </Field>
      </div>
      {/* DAM-005: usage rights as fields, so they can be checked rather than read. */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="dam-rights-holder" label="Rights holder" hint="Who granted the rights.">
          <Input id="dam-rights-holder" value={draft.rightsHolder} onChange={(e) => onChange({ rightsHolder: e.target.value })} />
        </Field>
        <Field id="dam-rights-territory" label="Territory" hint="Where the rights apply.">
          <Input id="dam-rights-territory" value={draft.rightsTerritory} onChange={(e) => onChange({ rightsTerritory: e.target.value })} />
        </Field>
        <Field id="dam-rights-start" label="Rights start date" error={errors.rightsStart}>
          <Input id="dam-rights-start" type="date" value={draft.rightsStart} onChange={(e) => onChange({ rightsStart: e.target.value })} />
        </Field>
      </div>
      {hasRunningTime(draft.mediaType) && (
        <div className="grid gap-3 sm:grid-cols-2" data-testid="dam-running-time">
          <Field id="dam-duration" label="Duration" error={errors.duration} hint="Minutes and seconds, for example 0:30.">
            <Input id="dam-duration" value={draft.duration} placeholder="0:30" onChange={(e) => onChange({ duration: e.target.value })} />
          </Field>
          <CheckList
            label="Aspect ratio"
            options={ASPECT_RATIOS.map((ratio) => ({ value: ratio, label: ratio }))}
            selected={draft.aspectRatios}
            onChange={(aspectRatios) => onChange({ aspectRatios })}
          />
        </div>
      )}
      <CheckList label="Persona tags" options={env.personaOptionsFor(draft.brandId)} selected={draft.personaIds} onChange={(personaIds) => onChange({ personaIds })} />
      <Field id="dam-tags" label="Tags" hint="Comma separated.">
        <Input id="dam-tags" value={draft.tagText} onChange={(e) => onChange({ tagText: e.target.value })} />
      </Field>
      <CheckList
        label="Usage tags"
        options={USAGE_TAGS.map((t) => ({ value: t.id, label: t.label }))}
        selected={draft.usageTags}
        onChange={(usageTags) => onChange({ usageTags })}
        hint="Read by the rule check when the asset is submitted."
      />
      <Field id="dam-copy" label="Asset text" hint="Scanned for prohibited wording when the asset is submitted.">
        <Textarea id="dam-copy" rows={2} value={draft.copy} onChange={(e) => onChange({ copy: e.target.value })} />
      </Field>
      {env.canShare && (
        <div className="flex items-center gap-2">
          <Checkbox id="dam-shared" checked={draft.shared} onCheckedChange={(on) => onChange({ shared: on === true })} />
          <Label htmlFor="dam-shared" className="text-sm font-normal">Shared corporate asset, visible to every brand</Label>
        </div>
      )}
    </div>
  );
}

/** The live answer to what this save will do. */
export function MissingNote({ draft }: { draft: AssetDraft }) {
  const missing = missingAssetMetadata(contentFromDraft(draft));
  if (missing.length === 0) return <p className="text-xs text-muted-foreground" data-testid="missing-note">All required metadata is here. The asset can be submitted for approval.</p>;
  return <HoldNote testId="missing-note">Will be held in intake. Missing: {missing.join(", ")}.</HoldNote>;
}

export function UploadDialog({ env, onClose, onDone }: { env: DamEnv; onClose: () => void; onDone: (assetId: string) => void }) {
  const [draft, setDraft] = useState<AssetDraft>(() => emptyAssetDraft(env.defaultBrandId));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [claimError, setClaimError] = useState<string>();
  const change = (patch: Partial<AssetDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const allowedKinds = env.assetChannelOptionsFor(draft.brandId).map((o) => o.value);
    const found = validateAssetDraft(draft, { claims: env.claims.records, channelKinds: allowedKinds });
    setErrors(found);
    if (hasErrors(found)) return;
    const id = env.upload(draft);
    const missing = missingAssetMetadata(contentFromDraft(draft));
    if (missing.length > 0) toast.warning(`${id} held in intake. Missing: ${missing.join(", ")}.`);
    else toast.success(`${id} is ready to submit for approval`);
    onDone(id);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload a master</DialogTitle>
          <DialogDescription>A file with any required metadata missing is kept in the intake folder and cannot reach a channel.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <ErrorSummary errors={{ ...errors, claimIds: claimError ?? errors.claimIds }} />
          <AssetFields
            env={env}
            draft={draft}
            onChange={change}
            errors={errors}
            claimError={claimError}
            onClaimBlocked={setClaimError}
            isUpload
          />
          <MissingNote draft={draft} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Upload to intake</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
