/** One asset: its metadata, versions, approval route and where it is used. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { BlockNote, ConfirmDelete } from "@/components/guardrails/shared";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { ErrorSummary } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  draftFromAsset, isLiveCampaign, retireBlock, reviewOfVersion, submissionBlock, validateAssetDraft,
  type AssetDraft, type AssetView,
} from "@/data/enterprise/dam";
import { assetRoute, checkAsset } from "@/data/enterprise/guardrails";
import type { DraftErrors } from "@/data/enterprise/programs";
import { fmtDate, plural } from "@/lib/format";
import { AssetFields, MissingNote } from "./AssetForm";
import { HoldNote, MediaThumb, ReviewBadge, RouteBadge, StageBadge, TagList } from "./shared";
import { hasErrors, type DamEnv } from "./useDamEnv";
import { AssetDecisions } from "./AssetDecisions";
import { StageRoute } from "./previews";
import { VersionsPanel } from "./VersionsPanel";

function Summary({ env, asset }: { env: DamEnv; asset: AssetView }) {
  const rows: [string, string][] = [
    ["Brand", asset.shared ? `${env.brandName(asset.brandId)} (shared corporate asset)` : env.brandName(asset.brandId)],
    ["Type", asset.kind],
    ["Market", asset.markets.map(env.marketName).join(", ") || "Missing"],
    ["Channel", asset.channelKinds.map(env.channelName).join(", ") || "Missing"],
    ["Claim ID", asset.claimIds.join(", ") || "Missing"],
    ["Usage rights", asset.usageRights || "Missing"],
    ["Expiry date", asset.expiryDate ? fmtDate(asset.expiryDate) : "Missing"],
    ["Persona tags", asset.personaIds.map(env.personaName).join(", ") || "None"],
  ];
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]" data-testid="dam-asset-summary">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EditForm({ env, asset }: { env: DamEnv; asset: AssetView }) {
  const [draft, setDraft] = useState<AssetDraft>(() => draftFromAsset(asset));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [claimError, setClaimError] = useState<string>();
  const change = (patch: Partial<AssetDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const allowedKinds = env.assetChannelOptionsFor(asset.brandId).map((o) => o.value);
    const found = validateAssetDraft(draft, {
      claims: env.claims.records,
      /* A channel already on the record stays until someone removes it. */
      channelKinds: [...allowedKinds, ...asset.channelKinds],
      savedExpiry: asset.expiryDate,
    });
    setErrors(found);
    if (hasErrors(found)) return;
    const result = env.saveChange(asset, draft);
    if (!result) {
      toast.info("No change to save");
      return;
    }
    toast.success(`Saved as version ${result.version.version}`);
    if (result.assetPatch.status === "Intake" && asset.status !== "Intake") {
      toast.warning("Approval reopened: the asset left channel pickers until it is approved again.");
    }
  };

  return (
    <div className="space-y-3">
      <ErrorSummary errors={{ ...errors, claimIds: claimError ?? errors.claimIds }} />
      <AssetFields
        env={env}
        draft={draft}
        onChange={change}
        errors={errors}
        claimError={claimError}
        onClaimBlocked={setClaimError}
        isUpload={false}
      />
      <MissingNote draft={draft} />
      <p className="text-xs text-muted-foreground">Each save makes a new version. A change to anything but type and tags reopens approval.</p>
      <Button size="sm" onClick={save}>Save new version</Button>
    </div>
  );
}

function ApprovalPanel({ env, asset }: { env: DamEnv; asset: AssetView }) {
  const conflicts = checkAsset(asset, env.checkInputOf(asset), env.checkContext);
  const { route, fastTrackBlocked, reason } = assetRoute(conflicts, env.checkInputOf(asset).claimIds);
  const review = reviewOfVersion(asset, env.reviews.records);
  const blocked = submissionBlock(asset, env.reviews.records);
  const canSubmit = env.canEdit(asset) && asset.status === "Intake";

  const submit = () => {
    const made = env.submit(asset);
    if (made.route === "Fast track") toast.success(`${asset.id} fast tracked and approved`);
    else toast.warning(`${asset.id} routed to full review`);
  };

  return (
    <div className="space-y-3">
      {review && (
        <div className="space-y-1 rounded-md border p-3 text-sm" data-testid="dam-review-state">
          <p className="flex flex-wrap items-center gap-2">
            Version {review.version}: <RouteBadge route={review.route} /> <ReviewBadge state={review.state} />
          </p>
          <p className="text-xs text-muted-foreground">{review.reason} Submitted {fmtDate(review.submittedOn)}.</p>
          {review.note && <p className="text-xs">Reviewer note: {review.note}</p>}
        </div>
      )}
      {asset.status === "Intake" && (
        fastTrackBlocked ? (
          <BlockNote title={`${reason} Route: ${route.toLowerCase()}.`} testId="dam-check">
            <ul className="list-disc space-y-0.5 pl-4">
              {conflicts.map((c) => <li key={`${c.kind}-${c.message}`}><span className="font-medium">{c.kind}:</span> {c.message}</li>)}
            </ul>
          </BlockNote>
        ) : (
          <div className="rounded-md border p-3 text-xs" data-testid="dam-check">
            <p className="flex items-center gap-2 font-medium"><StatusBadge status="In progress">{route}</StatusBadge> {reason}</p>
          </div>
        )
      )}
      {blocked && asset.status === "Intake" && <HoldNote testId="dam-submit-block">{blocked}</HoldNote>}
      {canSubmit && <Button size="sm" disabled={Boolean(blocked)} onClick={submit}>Submit for approval</Button>}
      {asset.status !== "Intake" && !review && <p className="text-xs text-muted-foreground">No approval is on record for version {asset.version}.</p>}
      <p className="text-xs text-muted-foreground">The route comes from the rule check and any claim on the asset. An asset with a claim always goes to full review.</p>
    </div>
  );
}

function UsagePanel({ env, asset }: { env: DamEnv; asset: AssetView }) {
  const links = env.usage.get(asset.id) ?? [];
  const campaigns = env.campaignsOf(asset.id);
  if (links.length === 0) return <p className="text-sm text-muted-foreground">No content version embeds this asset.</p>;
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-1" data-testid="dam-usage-campaigns">
        {campaigns.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2">
            <Link className="text-info underline" to={`/campaigns/${c.id}`}>{c.name}</Link>
            <StatusBadge status={c.status} />
            <span className="text-xs text-muted-foreground">Owner {env.personName(c.ownerStakeholderId)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Embedded in {plural(links.length, "content item")}: {links.map((l) => l.contentTitle).join(", ")}.</p>
    </div>
  );
}

export function AssetDialog({ env, asset, onClose }: { env: DamEnv; asset: AssetView; onClose: () => void }) {
  const [retiring, setRetiring] = useState(false);
  const editable = env.canEdit(asset);
  const linked = env.campaignsOf(asset.id);
  const live = linked.filter((c) => isLiveCampaign(c));
  const inSeed = env.db.assets.some((a) => a.id === asset.id);
  /* ASSET-009: an asset on legal hold is not retired until the Claims Counsel lifts the hold. */
  const retireNote = retireBlock(asset, env.retirements.records, env.holdOf(asset.id)?.label ?? null);

  const retire = () => {
    const outcome = env.startRetirement(asset, "Manual", "Retired by the DAM manager.");
    setRetiring(false);
    if (outcome.ok === false) {
      toast.error(`${asset.id} cannot be retired`, { description: outcome.error });
      return;
    }
    const made = outcome.record;
    if (made.state === "Retired") toast.success(`${asset.id} retired`);
    else toast.warning(`${asset.id} is waiting on ${plural(made.confirmations.length, "campaign owner")}`);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="break-all pr-6">{asset.name}</DialogTitle>
          <DialogDescription>{asset.id}, version {asset.version}. Uploads are simulated, so this is a record with no file behind it.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <MediaThumb mediaType={asset.mediaType} seed={asset.id} className="h-16 w-16" />
          <StageBadge stage={asset.stage} />
          <TagList tags={asset.tags} />
        </div>
        <StageRoute env={env} asset={asset} />
        <Tabs defaultValue="details">
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="versions">Versions</TabsTrigger>
            <TabsTrigger value="approval">Approval</TabsTrigger>
            <TabsTrigger value="usage">Usage</TabsTrigger>
          </TabsList>
          <TabsContent value="details">
            {editable ? <EditForm key={asset.version} env={env} asset={asset} /> : <Summary env={env} asset={asset} />}
            <AssetDecisions asset={asset} />
          </TabsContent>
          <TabsContent value="versions"><VersionsPanel env={env} asset={asset} /></TabsContent>
          <TabsContent value="approval"><ApprovalPanel env={env} asset={asset} /></TabsContent>
          <TabsContent value="usage"><UsagePanel env={env} asset={asset} /></TabsContent>
        </Tabs>
        <DialogFooter className="sm:justify-between">
          {inSeed ? <Button asChild variant="ghost" size="sm"><Link to={`/assets/${asset.id}`}>Open in the asset library</Link></Button> : <span />}
          <div className="flex gap-2">
            {env.canRetire(asset) && (
              <Button variant="outline" size="sm" disabled={Boolean(retireNote)} title={retireNote ?? undefined} onClick={() => setRetiring(true)}>Retire asset</Button>
            )}
            <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
          </div>
        </DialogFooter>
        {retiring && <RetireConfirm env={env} name={asset.id} linked={linked.map((c) => c.id)} liveIds={live.map((c) => c.id)} onConfirm={retire} onClose={() => setRetiring(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/** Retiring with linked campaigns asks for the record name, and says who must confirm. */
export function RetireConfirm(props: {
  env: DamEnv;
  name: string;
  linked: readonly string[];
  liveIds: readonly string[];
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { env, name, linked, liveIds, onConfirm, onClose } = props;
  const waits = liveIds.length > 0;
  return (
    <ConfirmDelete
      name={name}
      title={`Retire ${name}?`}
      description={
        waits
          ? "A live campaign uses this asset, so each campaign owner must confirm. It stays in place until then."
          : "It leaves every channel picker and linked campaigns show a warning."
      }
      links={linked.map((id) => `${id} ${env.campaignName(id)}${liveIds.includes(id) ? " (live)" : ""}`)}
      linkNote="Campaigns using this asset:"
      action={waits ? "Ask campaign owners" : "Retire asset"}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
