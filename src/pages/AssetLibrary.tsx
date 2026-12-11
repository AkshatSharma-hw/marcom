/**
 * Asset library (DAM, increments 2–3) — two tabs:
 *
 * - "Assets": every Asset in scope with rights intelligence, an upload dialog
 *   gated to authoring roles, and derived collections (per campaign via
 *   content-version embeds, plus rights expiring soon) as filter chips. The
 *   status is the shared asset register's (ASSET-006, `dam.assets`, the one
 *   /dam reads), said in the library's words by `registerStatusOf`; uploads and
 *   submissions go through /dam's own path, so both pages hold one id and one
 *   approval route. "Submit for approval" routes to the brand's approvers and
 *   shows everyone else a read-only line; only the approver it waits on gets the
 *   brand-derived checklist (ASSET-001): Approve is gated on all checks; Request
 *   fixes sends it back with a required reason. A filename links
 *   to `/assets/:id` — the routed record page, where the rights exposure and
 *   the assetImpact traversal live. Legacy `?id=` deep links (global search,
 *   rights-expiry notifications) redirect to that route rather than opening a
 *   sheet, so old links still land on the record they named.
 * - "Brand center" (module 16, brand governance): one card per Brand in scope
 *   with tone, visual identity (palette swatches, typography, logo, imagery),
 *   guardrail Policies, and derived campaign/content/asset counts — all computed
 *   from the seed graph, never hardcoded. The Brand Manager can
 *   propose tone changes; the edit routes to the CMO as a pending Approval
 *   (shared 'approvals' collection) instead of applying directly, and open
 *   requests surface as a "Pending guideline change" chip.
 */

import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { BookMarked, Images, Pencil, RotateCw, ShieldCheck, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/marcomm/PageHeader";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { statusTone } from "@/components/marcomm/statusTone";
import { AssetThumb } from "@/components/assets/AssetThumb";
import { CardHeading } from "@/components/platform/CardHeading";
import { StatusFilterCards, type FilterTone } from "@/components/platform/StatusFilterCards";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { PageSkeleton } from "@/components/marcomm/PageSkeleton";
import { ErrorBoundary } from "@/components/marcomm/ErrorBoundary";
import { OriginChip } from "@/components/marcomm/OriginChip";
import { proposedRowClass } from "@/components/marcomm/proposedRowClass";
import { BRAND_GUARDRAIL_RULE_SET } from "@/components/marcomm/AgentTrace";
import { useAssetRegister } from "@/components/assets/useAssetRegister";
import { useDamEnv } from "@/components/dam/useDamEnv";
import { PackFields, type PackDraft } from "@/components/dam/AssetForm";
import { ErrorSummary } from "@/components/programs/shared";
import type { DraftErrors } from "@/data/enterprise/programs";
import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";

import { getSeedDB } from "@/data/seed";
import { asyncAIService } from "@/services/ai";
import { originOf, proposedCount } from "@/data/selectors/originSelectors";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import {
  LIBRARY_STATUSES,
  archiveConsequence,
  placementConsequence,
  checklistBlock,
  canProposeToneChange,
  libraryActionRefusal,
  mediaTypeOfFilename,
  toneChangeNotice,
  toneChanged,
  pendingApprovalsOf,
  placementRefusal,
  reviewDueAt,
  reviewWaitsOn,
  runsBrandCheck,
  type LibraryAction,
  type LibraryActor,
  type LibraryStatus,
  type RegisterStatus,
} from "@/data/enterprise/assetRegister";
import { holdReleaseBlock, holdReleaseNotices, releaseHold } from "@/data/enterprise/assetHold";
import { inUseNotice } from "@/data/enterprise/assetNotices";
import {
  brandApproverOf,
  conflictApprovalObject,
  assetKindsFor,
  emptyAssetDraft,
  isLiveCampaign,
  retireBlock,
  reviewApprovalBlock,
  submissionBlock,
  DAM_MANAGER_ROLE,
  libraryFor,
  packSizeProblem,
  packagingGtinProblem,
  type AssetKind,
  type DamAsset,
} from "@/data/enterprise/dam";
import { fmtDateShort } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
/* One rights vocabulary for the whole app: a single definition of the warning
   horizon and of "days from the demo clock", so the chip on a row and the chip
   on the record it links to can never disagree about the same asset. */
import { ExpiryChip } from "@/components/marcomm/ExpiryChip";
import {
  EXPIRY_WARNING_DAYS,
  approvalBlock,
  daysUntil,
  rightsExpiredReason,
  rightsLapsed,
  statusOnUpload,
  withRightsCheck,
} from "@/lib/assetRights";
import { BlockNote } from "@/components/guardrails/shared";
import type {
  AgentRun,
  Approval,
  Asset,
  Brand,
  CrisisIncident,
  MediaType,
  Notification,
  Policy,
  SeedDB,
} from "@/data/types";
import { useAccessView, useLiveDB, useHeldCollection, useWholeLiveDB } from "@/data/useLiveDB";
import { useCollection } from "@/store/DataStore";
import { fmtDate, plural } from "@/lib/format";
import { agencyMaySeeAsset, agencyScopeForRole } from "@/lib/agencyScope";
import { useRole, type AppRole } from "@/lib/rbac";
import { withOrgRights } from "@/lib/orgRoles";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { brandLabel } from "@/data/enterprise/accessUsers";
import { corporateAssetLabel } from "@/data/enterprise/channelCreative";

/* ------------------------------------------------------------------ */
/* Upload & lifecycle                                                  */
/* ------------------------------------------------------------------ */

/** Roles allowed to add assets to the library (DAM authoring personas). XC-020: the Platform Admin reads. */
const UPLOAD_ROLES: readonly AppRole[] = withOrgRights<AppRole>([
  "Content Manager",
  "Brand Manager",
  "Agency User",
], "assets", "C");

const MEDIA_TYPES: readonly MediaType[] = ["image", "video", "audio", "document"];

interface UploadValues {
  filename: string;
  mediaType: MediaType;
  brandId: string;
  /** DAM-005: the asset type, chosen on upload as on /dam, never defaulted. */
  kind: AssetKind;
  rightsExpiry?: string;
  /** Packaging artwork: the pack's GTIN and pack size, as /dam's upload form takes them. */
  pack: Pick<PackDraft, "gtin" | "packSizeAmount" | "packSizeUnit">;
}

function UploadAssetDialog({
  brands,
  defaultBrandId,
  kindsFor,
  onUpload,
  onClose,
}: {
  brands: Brand[];
  defaultBrandId?: string;
  /** DAM-005: the asset types the brand's business offers, as /dam's upload form lists them. */
  kindsFor: (brandId: string) => readonly AssetKind[];
  onUpload: (values: UploadValues) => void;
  onClose: () => void;
}) {
  const [filename, setFilename] = useState("");
  const [mediaType, setMediaType] = useState<MediaType>("image");
  const [brandId, setBrandId] = useState(defaultBrandId ?? "");
  const [kind, setKind] = useState<AssetKind | "">("");
  const [rightsExpiry, setRightsExpiry] = useState("");
  const [pack, setPack] = useState<UploadValues["pack"]>({ gtin: "", packSizeAmount: "", packSizeUnit: "" });
  const [errors, setErrors] = useState<DraftErrors>({});
  const kinds = kindsFor(brandId);

  const canSubmit = filename.trim().length > 0 && brandId.length > 0 && kind !== "";
  const expired = rightsExpiredReason({ rightsExpiry: rightsExpiry || undefined });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload asset</DialogTitle>
          <DialogDescription>
            New assets enter the library as "Uploaded" and move through
            cataloging and approval before use.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ErrorSummary errors={errors} />
          <div className="space-y-1.5">
            <Label htmlFor="asset-filename">Filename</Label>
            <Input
              id="asset-filename"
              placeholder="e.g. autumn-hero-banner.png"
              value={filename}
              onChange={(e) => {
                setFilename(e.target.value);
                /* ASSET-007: the extension sets the media type; it stays editable. */
                const fromName = mediaTypeOfFilename(e.target.value);
                if (fromName) setMediaType(fromName);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Media type</Label>
            <Select
              value={mediaType}
              onValueChange={(v) => setMediaType(v as MediaType)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select media type" />
              </SelectTrigger>
              <SelectContent>
                {MEDIA_TYPES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="asset-brand">Brand</Label>
            <Select
              value={brandId}
              onValueChange={(next) => {
                setBrandId(next);
                /* Another brand may offer other types, so the choice is made again. */
                if (kind && !kindsFor(next).includes(kind)) setKind("");
              }}
            >
              <SelectTrigger id="asset-brand" aria-label="Brand">
                <SelectValue placeholder="Select brand" />
              </SelectTrigger>
              <SelectContent>
                {brands.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="asset-kind">Asset type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as AssetKind)}>
              <SelectTrigger id="asset-kind" aria-label="Asset type">
                <SelectValue placeholder="Select asset type" />
              </SelectTrigger>
              <SelectContent>
                {kinds.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <PackFields draft={{ kind, ...pack }} onChange={(patch) => setPack((p) => ({ ...p, ...patch }))} errors={errors} />
          <div className="space-y-1.5">
            <Label htmlFor="asset-rights-expiry">Rights expiry (optional)</Label>
            <Input
              id="asset-rights-expiry"
              type="date"
              value={rightsExpiry}
              onChange={(e) => setRightsExpiry(e.target.value)}
              aria-describedby={expired ? "asset-rights-expiry-note" : undefined}
            />
            {expired && (
              <p id="asset-rights-expiry-note" className="text-xs text-destructive">
                {expired}. It will be saved as Expired.
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={!canSubmit}
            onClick={() => {
              if (!kind) return;
              const found: DraftErrors = {
                gtin: packagingGtinProblem({ kind, gtin: pack.gtin }) ?? undefined,
                packSize: packSizeProblem({ kind, ...pack }) ?? undefined,
              };
              setErrors(found);
              if (found.gtin || found.packSize) return;
              onUpload({
                pack,
                filename: filename.trim(),
                mediaType,
                brandId,
                kind,
                rightsExpiry: rightsExpiry || undefined,
              });
            }}
          >
            Upload asset
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Brand approval checklist                                            */
/* ------------------------------------------------------------------ */

/**
 * Checklist items derived from the asset's brand identity — always 5 items so
 * the confirmation toast ("All 5 brand checks confirmed") stays truthful.
 */
function brandChecklistItems(brand: Brand | undefined, brandLabel: string): string[] {
  return [
    `Logo used per guideline: ${brand?.logoDescription ?? "no logo guideline on file"}`,
    `Colors within the ${brandLabel} palette`,
    `Typography follows: ${brand?.typography ?? "no typography guideline on file"}`,
    `Imagery follows: ${brand?.imageryGuidelines ?? "no imagery guideline on file"}`,
    "Required disclaimers present",
  ];
}

/**
 * ASSET-001: only the approver the register's route names gets this dialog. It
 * decides the open review on /dam's route, so a claim still needs the Creative
 * Lead and the VP of Brand however many boxes one of them ticks.
 */
function ApprovalChecklistDialog({
  asset,
  brand,
  blocked,
  onApprove,
  onRequestFixes,
  onClose,
}: {
  asset: Asset;
  brand?: Brand;
  /** Why approval is refused (lapsed rights, a dead claim), or null. */
  blocked: string | null;
  onApprove: () => void;
  onRequestFixes: (reason: string) => void;
  onClose: () => void;
}) {
  const brandLabel = brand?.name ?? asset.brandId;
  const items = brandChecklistItems(brand, brandLabel);
  const [checked, setChecked] = useState<boolean[]>(() => items.map(() => false));
  const [reason, setReason] = useState("");

  const allChecked = checked.every(Boolean);
  const canRequestFixes = reason.trim().length > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Brand approval checklist</DialogTitle>
          <DialogDescription className="break-all">
            Confirm {asset.filename} against the {brandLabel} brand guidelines
            before approving.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {items.map((item, i) => (
            <label
              key={item}
              className="flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-sm"
            >
              <Checkbox
                checked={checked[i]}
                onCheckedChange={(v) =>
                  setChecked((prev) => prev.map((c, idx) => (idx === i ? v === true : c)))
                }
                className="mt-0.5"
              />
              <span className="min-w-0">{item}</span>
            </label>
          ))}

          <div className="space-y-1.5 pt-1">
            <Label htmlFor="fix-reason">Reason (required to request fixes)</Label>
            <Input
              id="fix-reason"
              placeholder="e.g. wrong logo lockup on dark background"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {blocked && (
            <BlockNote title="This asset cannot be approved" testId="asset-approve-block">
              {blocked}.
            </BlockNote>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            variant="outline"
            disabled={!canRequestFixes}
            onClick={() => onRequestFixes(reason.trim())}
          >
            Request fixes
          </Button>
          <Button disabled={!allChecked || Boolean(blocked)} onClick={onApprove}>
            Approve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Collections                                                         */
/* ------------------------------------------------------------------ */

/**
 * Proposed vs authored (item 1). Origin is derived from real provenance, so an
 * asset only ever reads as proposed when an agent genuinely produced it — today
 * assets have no agent production path, so "Proposed" legitimately selects
 * nothing. The control stays because the filter is part of the contract, not
 * because a count was manufactured to justify it.
 */
type OriginFilter = "all" | "proposed" | "authored";

/* "Authored or accepted" rather than "Authored": the bucket is the complement of
   proposed, so it holds records a person wrote AND agent-produced records a
   person has since signed off (origin `agent-accepted`, which keeps its sparkle
   marker). Calling it "Authored" made those rows look mislabelled. */
const ORIGIN_FILTER_LABELS: Record<OriginFilter, string> = {
  all: "All origins",
  proposed: "Proposed",
  authored: "Authored or accepted",
};

const EXPIRING_SOON_KEY = "expiring-soon";

/* ASSET-006: the status is the shared register's, in the library's words, so the
   cards read in its lifecycle order and include an asset waiting on approval. */
type StatusFilter = "all" | LibraryStatus;

/** A card's bar takes the status pill's colour, so the two never disagree. */
const statusFilterTone = (status: string): FilterTone => {
  const tone = statusTone(status, "Asset");
  return tone === "muted" ? "neutral" : tone;
};

/** Rights window still open but closing within the warning horizon. */
function expiringSoon(asset: Asset): boolean {
  if (!asset.rightsExpiry) return false;
  const days = daysUntil(asset.rightsExpiry);
  return days >= 0 && days <= EXPIRY_WARNING_DAYS;
}

interface AssetCollectionChip {
  key: string;
  name: string;
  count: number;
  matches: (asset: Asset) => boolean;
}

/**
 * Named collections derived from the graph: one per campaign whose content
 * versions embed assets (Campaign → Content → ContentVersion → assetIds),
 * plus a rights-driven "Expiring soon" collection. Counts come from the live
 * in-scope asset list — never hardcoded. Zero-count chips are dropped.
 */
function deriveCollections(db: SeedDB, assets: Asset[]): AssetCollectionChip[] {
  const chips: AssetCollectionChip[] = db.campaigns.map((campaign) => {
    const contentIds = new Set(
      db.contents.filter((c) => c.campaignId === campaign.id).map((c) => c.id),
    );
    const assetIds = new Set(
      db.contentVersions
        .filter((v) => contentIds.has(v.contentId))
        .flatMap((v) => v.assetIds ?? []),
    );
    const matches = (asset: Asset) => assetIds.has(asset.id);
    return {
      key: campaign.id,
      name: campaign.name,
      count: assets.filter(matches).length,
      matches,
    };
  });

  chips.push({
    key: EXPIRING_SOON_KEY,
    name: "Expiring soon",
    count: assets.filter(expiringSoon).length,
    matches: expiringSoon,
  });

  return chips.filter((c) => c.count > 0);
}

/* ------------------------------------------------------------------ */
/* Row-level brand check                                               */
/* ------------------------------------------------------------------ */

/**
 * The agent whose ledger a row-level brand check is recorded against. A1 owns
 * the brand guardrails and the check that evaluates records against them (see
 * its capability list in `seed/module.ts`).
 */
const BRAND_CHECK_AGENT_ID = "AGT-A1";

/**
 * The one rule group that reads `ReviewInput.classification` (the legal-clause
 * library, FR-BG-15/16). An Asset record carries no classification and no copy,
 * so the group is dropped from an asset's policy set rather than run against an
 * invented value — and the run says so in its outcome.
 */
const CLASSIFICATION_SCOPED_POLICY_ID = "POL-005";

/**
 * Per-asset state of a brand check started from a row.
 *
 * The run is persisted as an `AgentRun`; this is only what the row shows. There
 * is no synthetic latency — the deterministic engine returns immediately, so
 * `running` is a real state that is usually over within a frame.
 */
type BrandCheckState =
  | { phase: "running"; runId: string }
  | {
      phase: "done";
      runId: string;
      severity: "pass" | "warn" | "block";
      blocks: number;
      warns: number;
      checks: number;
      toneScore: number;
    }
  | { phase: "error"; runId: string; message: string };

/**
 * The inline result of a row-level brand check — running, the verdict, or the
 * real failure with a way to try again. Nothing renders until the run has
 * produced something to render.
 */
function BrandCheckLine({
  state,
  onRetry,
}: {
  state?: BrandCheckState;
  onRetry: () => void;
}) {
  if (!state) return null;

  if (state.phase === "running") {
    return (
      <p className="mt-1.5 text-xs text-muted-foreground">
        Brand check <span className="tabular-nums">{state.runId}</span> running…
      </p>
    );
  }

  if (state.phase === "error") {
    return (
      <div className="mt-1.5 rounded-md border border-destructive/20 bg-destructive/5 p-2 text-left">
        <p className="text-xs text-destructive">
          <span className="font-medium">
            Brand check <span className="tabular-nums">{state.runId}</span> failed.
          </span>{" "}
          {state.message}
        </p>
        <Button
          size="sm"
          variant="outline"
          className="mt-2 h-7 px-2 text-xs"
          onClick={onRetry}
        >
          <RotateCw className="mr-1.5 h-3.5 w-3.5" />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-1.5 flex flex-col items-end gap-1">
      <StatusBadge
        status={
          state.severity === "block"
            ? "blocked"
            : state.severity === "warn"
              ? "in review"
              : "on track"
        }
      >
        {state.severity === "block"
          ? "Blocked by policy"
          : state.severity === "warn"
            ? "Findings for a reviewer"
            : "All checks passed"}
      </StatusBadge>
      <span className="text-xs tabular-nums text-muted-foreground">
        {state.blocks} block · {state.warns} warn · {state.checks} checks · tone{" "}
        {state.toneScore}/100
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Brand center                                                        */
/* ------------------------------------------------------------------ */

function EnforcementChip({ enforcement }: { enforcement: Policy["enforcement"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        enforcement === "block"
          ? "border-destructive/20 bg-destructive/10 text-destructive"
          : "border-warning/20 bg-warning/10 text-warning",
      )}
    >
      {enforcement}
    </span>
  );
}

/** Derived per-brand rollup — every number computed from the seed graph. */
interface BrandGovernance {
  brand: Brand;
  guardrails: Policy[];
  campaignCount: number;
  contentCount: number;
  assetCount: number;
  /** Contents currently sitting in 'In Review' or 'Rework' for this brand. */
  complianceGateCount: number;
}

function brandGovernance(db: SeedDB, brand: Brand): BrandGovernance {
  const guardrails = (brand.guardrailPolicyIds ?? [])
    .map((id) => db.policies.find((p) => p.id === id))
    .filter((p): p is Policy => Boolean(p));

  return {
    brand,
    guardrails,
    campaignCount: db.campaigns.filter((c) => c.brandId === brand.id).length,
    contentCount: db.contents.filter((c) => c.brandId === brand.id).length,
    assetCount: db.assets.filter((a) => a.brandId === brand.id).length,
    complianceGateCount: db.contents.filter(
      (c) =>
        c.brandId === brand.id && (c.status === "In Review" || c.status === "Rework"),
    ).length,
  };
}

/**
 * A derived per-brand count.
 *
 * None of these is a link. "Campaigns" used to be one, pointing at `/campaigns`,
 * which lists every campaign in the workspace — clicking a brand-scoped 5
 * landed on all 20, and the two tiles beside it were not clickable at all.
 * Neither the campaign list nor the content list takes a brand parameter, so
 * there is no target that means what the number means; the three read as what
 * they are instead.
 */
function CountStat({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex flex-col rounded-md border p-2">
      <span className="text-lg font-semibold tabular-nums">{count}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

/**
 * Roles allowed to propose brand guideline changes. ASSET-010, XC-020: the brand owners and
 * the CMO, not the Platform Admin, and no longer every role that follows asset edit from /dam.
 * The same list as `TONE_CHANGE_ROLES`, spelled out here because the access sweep reads it.
 */
const GUIDELINE_EDIT_ROLES: readonly AppRole[] = ["Brand Manager", "VP of Brand", "CMO"];

/** Workflow stage a proposed guideline change is routed through. */
const BRAND_APPROVAL_STAGE_ID = "WFS-003";

function EditGuidelinesDialog({
  brand,
  onSubmit,
  onClose,
}: {
  brand: Brand;
  onSubmit: (proposedTone: string) => void;
  onClose: () => void;
}) {
  const [tone, setTone] = useState(brand.tone ?? "");
  /* ASSET-010: nothing to approve until the tone differs from the current one. */
  const canSubmit = toneChanged(brand.tone, tone);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit guidelines — {brand.name}</DialogTitle>
          <DialogDescription>
            Propose a change to the brand tone. The change does not apply until
            the CMO approves it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="brand-tone">Tone</Label>
          <Textarea
            id="brand-tone"
            rows={4}
            value={tone}
            onChange={(e) => setTone(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button disabled={!canSubmit} onClick={() => onSubmit(tone.trim())}>
            Submit for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BrandCard({
  gov,
  canEdit,
  pendingChange,
  onEdit,
}: {
  gov: BrandGovernance;
  canEdit: boolean;
  pendingChange: boolean;
  onEdit: () => void;
}) {
  const { brand, guardrails } = gov;
  const hasIdentity =
    (brand.colorPalette?.length ?? 0) > 0 ||
    Boolean(brand.logoDescription) ||
    Boolean(brand.typography) ||
    Boolean(brand.imageryGuidelines);

  return (
    <Card>
      <CardHeading
        title={brand.name}
        icon={<BookMarked />}
        beside={
          pendingChange && (
            <span className="inline-flex items-center rounded-full border border-warning/20 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
              Pending guideline change
            </span>
          )
        }
        description={brand.tone}
        right={
          canEdit && (
            <Button size="sm" variant="outline" className="shrink-0" onClick={onEdit}>
              <Pencil />
              Edit guidelines
            </Button>
          )
        }
      />
      <CardContent className="space-y-4">
        {/* Visual identity (brand DATA — swatch values are exempt from the UI no-hex rule) */}
        {hasIdentity && (
          <div>
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Visual identity
            </h3>
            {brand.colorPalette && brand.colorPalette.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
                {brand.colorPalette.map((c) => (
                  <div key={c.name} className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="h-5 w-5 shrink-0 rounded-md border"
                      style={{ backgroundColor: c.value }}
                    />
                    <span className="text-xs text-muted-foreground">{c.name}</span>
                  </div>
                ))}
              </div>
            )}
            <dl className="mt-2.5 space-y-2 text-sm">
              {brand.typography && (
                <div>
                  <dt className="text-xs text-muted-foreground">Typography</dt>
                  <dd className="mt-0.5">{brand.typography}</dd>
                </div>
              )}
              {brand.logoDescription && (
                <div>
                  <dt className="text-xs text-muted-foreground">Logo</dt>
                  <dd className="mt-0.5">{brand.logoDescription}</dd>
                </div>
              )}
              {brand.imageryGuidelines && (
                <div>
                  <dt className="text-xs text-muted-foreground">Imagery</dt>
                  <dd className="mt-0.5">{brand.imageryGuidelines}</dd>
                </div>
              )}
            </dl>
          </div>
        )}

        {/* Guardrail policies */}
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Brand guidelines ({guardrails.length})
          </h3>
          <div className="mt-2 space-y-2">
            {guardrails.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No brand guidelines attached to this brand.
              </p>
            ) : (
              guardrails.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-md border p-2"
                >
                  <span className="min-w-0 truncate text-sm font-medium">{p.name}</span>
                  <EnforcementChip enforcement={p.enforcement} />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Derived counts */}
        <div className="grid grid-cols-3 gap-2">
          <CountStat label="Campaigns" count={gov.campaignCount} />
          <CountStat label="Contents" count={gov.contentCount} />
          <CountStat label="Assets" count={gov.assetCount} />
        </div>

        {/* Brand compliance note */}
        <div className="flex items-center gap-2 rounded-md border bg-muted/30 p-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
          <p className="text-sm">
            <span className="font-medium tabular-nums">{gov.complianceGateCount}</span>{" "}
            <span className="text-muted-foreground">
              {gov.complianceGateCount === 1 ? "content item" : "content items"} in
              review or rework — awaiting brand or compliance gates
            </span>
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function BrandCenter({ db, brandId }: { db: SeedDB; brandId?: string }) {
  const { role, userId } = useRole();
  const approvalsCol = useHeldCollection<Approval>("approvals", getSeedDB().approvals);
  const notificationsCol = useCollection<Notification>("notifications", getSeedDB().notifications);
  const [editingBrandId, setEditingBrandId] = useState<string | null>(null);

  const brands = useMemo(
    () => db.brands.filter((b) => !brandId || b.id === brandId),
    [db, brandId],
  );

  /* ASSET-010: the brand's Brand Manager, the VP of Brand and the CMO propose; no one else. */
  const me = db.stakeholders.find((s) => s.id === userId && s.role === role) ?? db.stakeholders.find((s) => s.role === role);
  const canEditBrand = (id: string): boolean =>
    GUIDELINE_EDIT_ROLES.includes(role) && canProposeToneChange({ role, brandIds: me?.brandIds ?? [] }, id);

  // Brands with an open (Requested / In Review) guideline-change approval.
  const pendingBrandIds = useMemo(
    () =>
      new Set(
        approvalsCol.records
          .filter(
            (a) =>
              a.subjectEntity === "Brand" &&
              (a.status === "Requested" || a.status === "In Review"),
          )
          .map((a) => a.subjectId),
      ),
    [approvalsCol.records],
  );

  const submitToneChange = (brand: Brand, proposedTone: string) => {
    if (!canEditBrand(brand.id) || !toneChanged(brand.tone, proposedTone)) return;
    // Guideline changes route to the CMO through the shared approvals
    // collection — the tone itself is NOT applied here.
    const cmo = db.stakeholders.find((s) => s.role === "CMO");
    /* XC-DATE: stamped by the demo clock. */
    const now = DEMO_NOW_ISO;
    /* The due date is the stage's own SLA measured from submission, not a
       fixed date: a literal makes every request ever submitted share one
       deadline and contradicts the slaHours WFS-003 actually declares. */
    const stage = db.workflowStages.find((s) => s.id === BRAND_APPROVAL_STAGE_ID);
    const slaDueAt = new Date(
      Date.parse(now) + (stage?.slaHours ?? 24) * 60 * 60 * 1000,
    ).toISOString();
    const cmoId = cmo?.id ?? "STK-001";
    const approvalId = approvalsCol.createIn(
      {
        subjectEntity: "Brand",
        subjectId: brand.id,
        workflowStageId: BRAND_APPROVAL_STAGE_ID,
        approverStakeholderId: cmoId,
        ...(me ? { requestedByStakeholderId: me.id } : {}),
        status: "In Review",
        slaDueAt,
        comment: `Proposed tone: ${proposedTone}`,
        createdAt: now,
        updatedAt: now,
      },
      "APR-",
    );
    notificationsCol.createIn(
      toneChangeNotice({ approvalId, cmoId, proposerName: me?.name ?? role, brandName: brand.name, dueAt: slaDueAt, at: now }),
    );
    setEditingBrandId(null);
    toast.success("Guideline change submitted for approval");
  };

  const editingBrand = editingBrandId
    ? brands.find((b) => b.id === editingBrandId)
    : undefined;

  if (brands.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="No brands in this scope"
        hint={
          db.brands.length > 0
            ? `The top bar scopes this view to a single brand that is not in the current data set. ${db.brands.length} ${db.brands.length === 1 ? "brand is" : "brands are"} registered — clear the brand filter in the top bar to see them.`
            : "No brands are registered yet, so there are no guidelines, guardrail policies or derived counts to govern."
        }
      />
    );
  }

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {brands.map((b) => (
          <BrandCard
            key={b.id}
            gov={brandGovernance(db, b)}
            canEdit={canEditBrand(b.id)}
            pendingChange={pendingBrandIds.has(b.id)}
            onEdit={() => setEditingBrandId(b.id)}
          />
        ))}
      </div>

      {editingBrand && (
        <EditGuidelinesDialog
          brand={editingBrand}
          onSubmit={(tone) => submitToneChange(editingBrand, tone)}
          onClose={() => setEditingBrandId(null)}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function AssetLibrary() {
  return (
    <ErrorBoundary>
      <AssetLibraryContent />
    </ErrorBoundary>
  );
}

function AssetLibraryContent() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 300);
    return () => window.clearTimeout(timer);
  }, []);

  const [searchParams] = useSearchParams();
  /* Legacy deep links from global search and rights-expiry notifications carry
     `?id=`. The record they name now has its own route, so the id is handed
     straight to it (replace, so Back returns to wherever the link was clicked
     rather than to this redirect). An id that resolves to nothing — or to an
     asset the agency scope withholds — is answered by the record page's own
     not-found states, which say which of the two it is. */
  const deepLinkId = searchParams.get("id");

  const [uploadOpen, setUploadOpen] = useState(false);
  const [activeCollectionKey, setActiveCollectionKey] = useState<string | null>(null);
  const [checklistAssetId, setChecklistAssetId] = useState<string | null>(null);
  /* XC-004 confirms: archiving (ASSET-003), approving over a conflict (DAM-002) and
     lifting a legal hold (ASSET-009) each state a reason. */
  const [archivingId, setArchivingId] = useState<string | null>(null);
  /* XC-004: a placement puts the asset in market, so it is confirmed with where it goes. */
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [conflictApprovalId, setConflictApprovalId] = useState<string | null>(null);
  const [liftingId, setLiftingId] = useState<string | null>(null);
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [brandChecks, setBrandChecks] = useState<Record<string, BrandCheckState>>({});

  const db = useLiveDB();
  const wholeDb = useWholeLiveDB();
  const accessView = useAccessView();
  const { brandId } = useScope();
  const { role } = useRole();
  const assetsCol = useHeldCollection<Asset>("assets", getSeedDB().assets);
  /* Every card id, including ones this reader cannot see, so a hidden card is never
     re-shown from the register as an upload. */
  const wholeCardIds = useCollection<Asset>("assets", getSeedDB().assets).records;
  /* ASSET-009: a hold is lifted on the incident it belongs to, wherever the incident runs. */
  const incidentsCol = useCollection<CrisisIncident>("crisisIncidents", getSeedDB().crisisIncidents);
  /* ASSET-006: the shared register's reads and writes, the same ones /dam uses. */
  const env = useDamEnv();
  const register = useAssetRegister();
  // The agent execution ledger — row-level brand checks are recorded here, and
  // the activity rail on the asset's record page reads the same collection back.
  const runsCol = useHeldCollection<AgentRun>("agentRuns", getSeedDB().agentRuns);

  // Agency users are hard-scoped to assets embedded by their agency's assigned
  // campaigns (blueprint), plus what that agency uploaded itself, so its own
  // upload flow keeps working without showing it anyone else's uploads.
  const agencyScope = useMemo(() => agencyScopeForRole(db, role), [db, role]);

  /* Agency hard scoping, as a predicate rather than an inline filter: the
     deep-link lookup below has to apply exactly the same rule, or ?id= would
     open a sheet on a record the agency is not allowed to see. */
  const permittedToRole = useMemo(
    () => (a: Asset) =>
      !agencyScope || agencyMaySeeAsset(a, agencyScope),
    [agencyScope],
  );

  /* Every asset in the register has a card. A register row written before the two
     shared one (an upload on /dam with no card) is shown from the register itself,
     so an asset on one page is never missing from the other. */
  const cards = useMemo(() => {
    const known = new Set(wholeCardIds.map((a) => a.id));
    const registerOnly = register.register
      .filter((r) => !known.has(r.id))
      .map((r): Asset => ({
        id: r.id,
        filename: r.name,
        mediaType: r.mediaType ?? "document",
        brandId: r.brandId,
        status: "Uploaded",
        ...(r.expiryDate ? { rightsExpiry: r.expiryDate } : {}),
        createdAt: r.uploadedOn ?? DEMO_NOW_ISO,
        updatedAt: r.uploadedOn ?? DEMO_NOW_ISO,
      }) as Asset);
    return [...assetsCol.records, ...registerOnly];
  }, [assetsCol.records, register.register, wholeCardIds]);

  /* XC-007 / ASSET-006: the list takes /dam's library filter (`libraryFor`) over the same
     register records, so "All statuses" here and "All assets" there count the same assets:
     a role that does not see lapsed assets has expired and retired ones hidden on both. */
  const recordOfCard = register.recordOf;
  const inStoreDisplayView = env.inStoreDisplayView;
  const { assets, hiddenLapsed } = useMemo(() => {
    const inScope = cards
      .filter(permittedToRole)
      .filter((a) => !brandId || a.brandId === brandId)
      /* DAM-008: the POS designer and the Visual Merchandiser see their store-display pieces here too. */
      .filter((a) => inStoreDisplayView(recordOfCard(a)));
    const { shown, hiddenLapsed: hidden } = libraryFor(
      role,
      inScope.map((card) => ({ card, status: recordOfCard(card).status, expiryDate: recordOfCard(card).expiryDate })),
    );
    return {
      assets: shown
        .map((s) => s.card)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt, DEFAULT_LOCALE)),
      hiddenLapsed: hidden,
    };
  }, [cards, brandId, permittedToRole, role, recordOfCard, inStoreDisplayView]);

  /** One status per asset, from the register (`registerStatusOf`), never the card. */
  const registerStatusOfCard = register.statusOf;
  const statusById = useMemo(
    () => new Map<string, RegisterStatus>(assets.map((a) => [a.id, registerStatusOfCard(a)])),
    [assets, registerStatusOfCard],
  );
  const statusOf = (a: Asset): RegisterStatus => statusById.get(a.id) ?? registerStatusOfCard(a);
  const actor = { id: env.actorId, role };
  /* ASSET-002: who may move an asset is the person's role, brands and regions. */
  const libraryActor: LibraryActor = {
    id: env.actorId,
    role,
    brandIds: accessView.brandIds,
    regionIds: accessView.regionIds,
  };
  /** Why this person may not take this action on this asset (ASSET-002, ASSET-003, ASSET-009). */
  const refusalOf = (action: LibraryAction, a: Asset): string | null =>
    libraryActionRefusal(action, libraryActor, register.recordOf(a), env.holdOf(a.id)?.label ?? null);

  /* Origin is applied *before* the collection chips are derived, so a chip can
     never advertise a count the table below it does not show. Counting against
     the unfiltered set let a chip read "Volt5 5G Launch 3" while the table
     rendered its empty state. */
  const originFiltered = useMemo(() => {
    if (originFilter === "all") return assets;
    return assets.filter((a) => {
      const isProposed = originOf(db, "Asset", a.id).origin === "agent";
      return originFilter === "proposed" ? isProposed : !isProposed;
    });
  }, [assets, originFilter, db]);

  const collections = useMemo(
    () => deriveCollections(db, originFiltered),
    [db, originFiltered],
  );
  const activeCollection =
    collections.find((c) => c.key === activeCollectionKey) ?? null;
  /* Status is the last filter applied, so each status card can count what a
     click on it would show with the origin and collection filters as they are. */
  const collectionAssets = useMemo(
    () => (activeCollection ? originFiltered.filter(activeCollection.matches) : originFiltered),
    [originFiltered, activeCollection],
  );
  const visibleAssets = useMemo(
    () =>
      statusFilter === "all"
        ? collectionAssets
        : collectionAssets.filter((a) => statusById.get(a.id)?.status === statusFilter),
    [collectionAssets, statusFilter, statusById],
  );
  const statusCards = useMemo(
    () => [
      { value: "all" as StatusFilter, label: "All statuses", count: collectionAssets.length, tone: "neutral" as FilterTone },
      ...LIBRARY_STATUSES.map((status) => ({
        value: status as StatusFilter,
        label: status,
        count: collectionAssets.filter((a) => statusById.get(a.id)?.status === status).length,
        tone: statusFilterTone(status),
      })),
    ],
    [collectionAssets, statusById],
  );

  /** Agent-proposed assets still awaiting a reviewer, across everything in scope. */
  const proposed = useMemo(
    () =>
      proposedCount(
        db,
        "Asset",
        assets.map((a) => a.id),
      ),
    [db, assets],
  );

  const canUpload = UPLOAD_ROLES.includes(role);

  /* ASSET-006: an upload here is an upload to the register, through the same path
     /dam uses, so it takes the one next id and shows on both pages. The library
     records only a name, type, brand and rights expiry, so it is held in intake
     until cataloged; past its rights expiry it is saved as Expired (ASSET-004). */
  const handleUpload = (values: UploadValues) => {
    if (!canUpload) return;
    const status = statusOnUpload(values.rightsExpiry);
    env.upload(
      {
        ...emptyAssetDraft(values.brandId),
        name: values.filename,
        mediaType: values.mediaType,
        kind: values.kind,
        expiryDate: values.rightsExpiry ?? "",
        ...values.pack,
      },
      {
        ...(status === "Expired" ? { status: "Expired" as const } : {}),
        ...(agencyScope?.agencyId ? { uploadedByAgencyId: agencyScope.agencyId } : {}),
      },
    );
    setUploadOpen(false);
    const expired = rightsExpiredReason(values);
    if (status === "Expired" && expired) {
      toast.error("Asset uploaded as Expired", { description: `${expired}.` });
      return;
    }
    toast.success("Asset uploaded — pending cataloging");
  };

  /**
   * Every lifecycle move the row actions perform, on the shared register
   * (ASSET-006). Nothing here writes a status onto the card: the register says
   * where an asset is, and the card only records a placement.
   *
   * - Cataloging is completing the register's metadata (market, channel, claim,
   *   usage rights, expiry), which lives on /dam's asset record.
   * - "Submit for approval" takes /dam's route: the rule check, then the fast track
   *   for a clean asset or a review by the brand's approvers (ASSET-001).
   * - The checklist decides that review, and only for the approver it waits on.
   */
  const submitForApproval = (asset: Asset) => {
    const record = register.recordOf(asset);
    const blocked = refusalOf("Submit", asset) ?? submissionBlock(record, env.reviews.records, undefined, env.claims.records) ?? approvalBlock(asset);
    if (blocked) {
      toast.error(`${asset.filename} cannot be submitted`, { description: blocked });
      return;
    }
    const review = env.submit(record);
    if (review.state === "Approved") {
      toast.success(`${asset.filename} approved on the fast track`, { description: review.reason });
      return;
    }
    const waits = reviewWaitsOn(review, record, db.stakeholders).map((p) => p.name).join(", then ");
    toast.success(`${asset.filename} submitted for brand approval`, {
      description: `In review · awaiting ${waits} · due ${fmtDateShort(reviewDueAt(review))}`,
    });
  };

  /**
   * Checklist "Approve" — only reachable once every brand check is ticked, and
   * only for the approver the review waits on; `decideAssetReview` refuses anyone
   * else however the call is reached. An asset with a claim is released when both
   * of its approvers have signed. The count is read off the checklist rather than
   * written into the string.
   */
  const approveAsset = (asset: Asset, reason = "") => {
    const checks = brandChecklistItems(
      db.brands.find((b) => b.id === asset.brandId),
      asset.brandId,
    ).length;
    setChecklistAssetId(null);
    setConflictApprovalId(null);
    const review = statusOf(asset).review;
    const blocked = approvalBlock(asset) ?? reviewApprovalBlock(register.recordOf(asset), env.claims.records);
    if (!review || blocked) {
      toast.error(`${asset.filename} cannot be approved`, { description: blocked ?? "Nothing is waiting on a decision." });
      return;
    }
    /* DAM-002: an approval over an open conflict states why, in the shared confirm. */
    if ((review.conflicts?.length ?? 0) > 0 && !reason) {
      setConflictApprovalId(asset.id);
      return;
    }
    const outcome = env.decide(review, "Approved", reason);
    if (outcome.ok === false) {
      toast.error(`${asset.filename} cannot be approved`, { description: outcome.error });
      return;
    }
    if (outcome.released) toast.success(`Reviewer attested ${checks} brand checks — asset approved`);
    else {
      toast.success(`Reviewer attested ${checks} brand checks — signed`, {
        description: `${asset.filename} still needs the ${outcome.waitingOn.join(" and the ")}.`,
      });
    }
  };

  /** Checklist "Request fixes" — sends the review back with the reviewer's reason. */
  const rejectAsset = (asset: Asset, reason: string) => {
    setChecklistAssetId(null);
    const review = statusOf(asset).review;
    if (!review) return;
    const outcome = env.decide(review, "Sent back", reason);
    if (outcome.ok === false) {
      toast.error(`${asset.filename} cannot be sent back`, { description: outcome.error });
      return;
    }
    toast.error(`Fixes requested — ${reason}`);
  };

  /** "Mark in use": a placement, which the card records with who placed it and their note. Refused while anything holds the asset. */
  const placeAsset = (asset: Asset, note = "") => {
    setPlacingId(null);
    const refused = refusalOf("Mark in use", asset) ?? placementRefusal(statusOf(asset), asset);
    if (refused) {
      toast.error(`${asset.filename} cannot move to In Use`, { description: `${refused}.` });
      return;
    }
    assetsCol.updateIn(asset.id, {
      status: "In Use",
      updatedAt: DEMO_NOW_ISO,
      placedBy: env.actorId,
      placedOn: DEMO_NOW_ISO,
      ...(note ? { placementNote: note } : {}),
    });
    /* WF-004 step 4: the brand's Brand Manager hears where it went and who placed it. */
    const notice = inUseNotice({
      assetId: asset.id,
      filename: asset.filename,
      liveCampaignNames: env.campaignsOf(asset.id).filter((c) => isLiveCampaign(c)).map((c) => c.name),
      actorId: env.actorId,
      actorName: env.personName(env.actorId),
      brandOwnerId: brandApproverOf(asset.brandId, db.stakeholders)?.id,
      at: DEMO_NOW_ISO,
      note,
    });
    if (notice) env.notifications.createIn(notice);
    toast.success(`${asset.filename} is now in use`);
  };

  /** Expiring is a register state that needs no review, but not while the asset is on legal hold. */
  const markExpired = (asset: Asset, message: string) => {
    const refused = refusalOf("Mark expired", asset);
    if (refused) {
      toast.error(`${asset.filename} cannot be marked expired`, { description: refused });
      return;
    }
    env.setRegisterStatus(register.recordOf(asset) as DamAsset, "Expired");
    toast.success(message);
  };

  /** What an archive would break: the live campaigns using the asset and its open approvals. */
  const archiveImpact = (asset: Asset) => ({
    liveCampaignNames: env.campaignsOf(asset.id).filter((c) => isLiveCampaign(c)).map((c) => c.name),
    pendingApprovals: pendingApprovalsOf(asset.id, register.ctx).length,
  });
  /** An archive the register would refuse: one already retiring, or on legal hold. */
  const archiveBlock = (asset: Asset): string | null =>
    retireBlock(register.recordOf(asset), env.retirements.records, env.holdOf(asset.id)?.label ?? null);

  /**
   * ASSET-003. Archiving goes through Retirement: with no live campaign the asset retires
   * at once; in use, the retirement waits on each campaign owner, who is told to replace
   * it, and the asset stays in place until they confirm. The reason is kept on the record.
   */
  const archiveAsset = (asset: Asset, reason: string) => {
    setArchivingId(null);
    const refused = refusalOf("Archive", asset);
    if (refused) {
      toast.error(`${asset.filename} cannot be archived`, { description: refused });
      return;
    }
    const record = register.recordOf(asset) as DamAsset;
    env.ensureRegistered(record);
    const outcome = env.startRetirement(record, "Manual", reason);
    if (outcome.ok === false) {
      toast.error(`${asset.filename} cannot be archived`, { description: outcome.error });
      return;
    }
    const made = outcome.record;
    if (made.state === "Retired") {
      toast.success(`${asset.filename} archived`);
      return;
    }
    const owners = [...new Set(made.confirmations.map((c) => env.personName(c.ownerStakeholderId)))];
    toast.warning(`${asset.filename} is being retired`, {
      description: `${made.id} waits on ${owners.join(" and ")}. It stays in use until each campaign owner confirms.`,
    });
  };

  /** ASSET-009. The Claims Counsel lifts a hold; the war room and the brand's owners are told. */
  const liftHold = (asset: Asset, reason: string) => {
    setLiftingId(null);
    const hold = env.holdOf(asset.id);
    const outcome = releaseHold(asset.id, env.incidents, actor, reason, DEMO_NOW_ISO);
    if (outcome.ok === false || !hold) {
      toast.error(`The hold on ${asset.filename} cannot be lifted`, {
        description: outcome.ok === false ? outcome.error : "This asset is not on legal hold.",
      });
      return;
    }
    for (const patch of outcome.patches) {
      incidentsCol.updateIn(patch.incidentId, { releasedHolds: patch.releasedHolds, updatedAt: DEMO_NOW_ISO });
    }
    const brandOwnerIds = db.stakeholders
      .filter((p) => p.role === "Brand Manager" && p.brandIds.includes(asset.brandId))
      .map((p) => p.id);
    for (const notice of holdReleaseNotices({
      hold, filename: asset.filename, incidents: env.incidents, brandOwnerIds, reason, at: DEMO_NOW_ISO,
    })) {
      env.notifications.createIn(notice);
    }
    toast.success(`Legal hold lifted on ${asset.filename}`);
  };

  /**
   * Row-level brand check, recorded as an `AgentRun`.
   *
   * The run is written to the ledger before the work starts and updated with
   * its outcome when it finishes, so a failure leaves a `failed` row carrying
   * the real reason rather than no trace at all. The check is advisory: it
   * never moves the asset's status, because clearing an asset is a person's
   * decision and the DAM lifecycle already says whose.
   *
   * No `confidence` is recorded — this engine reports certainty per finding,
   * not per run, and averaging those would be a number nobody computed. The
   * trace on the activity rail says so rather than showing a figure.
   */
  const handleBrandCheck = async (asset: Asset) => {
    if (!runsBrandCheck(role)) {
      toast.error(`Brand check on ${asset.filename} not run`, { description: "Your role views the asset library only." });
      return;
    }
    const startedAt = new Date().toISOString();
    const triggeredBy = db.stakeholders.find((s) => s.role === role)?.id;
    const runId = runsCol.createIn(
      {
        agentId: BRAND_CHECK_AGENT_ID,
        subjectEntity: "Asset",
        subjectId: asset.id,
        status: "running",
        startedAt,
        ruleSetVersion: BRAND_GUARDRAIL_RULE_SET,
        ...(triggeredBy ? { triggeredByStakeholderId: triggeredBy } : {}),
        createdAt: startedAt,
        updatedAt: startedAt,
      },
      "ARN-",
    );
    setBrandChecks((prev) => ({ ...prev, [asset.id]: { phase: "running", runId } }));

    try {
      /* A shared asset of another brand is checked against its own brand's guidelines. */
      const brand = wholeDb.brands.find((b) => b.id === asset.brandId);
      if (!brand) {
        throw new Error(
          `No Brand record '${asset.brandId}' is on file, so this asset's guardrail policy set cannot be resolved.`,
        );
      }
      const guardrailIds = brand.guardrailPolicyIds ?? [];
      // POL-005 is the only group that reads a classification, which an asset
      // does not have — so it is excluded rather than run against a guess.
      const policies = db.policies.filter(
        (p) => guardrailIds.includes(p.id) && p.id !== CLASSIFICATION_SCOPED_POLICY_ID,
      );
      const excluded = guardrailIds.includes(CLASSIFICATION_SCOPED_POLICY_ID);
      if (policies.length === 0) {
        throw new Error(
          `${brand.name} has no guardrail policies the brand check can evaluate against an asset record, so there is nothing to check.`,
        );
      }

      const result = await asyncAIService.reviewContent(
        {
          title: asset.filename,
          // An Asset record carries no copy — the filename is the only text the
          // rule set can read, and the outcome says so rather than implying the
          // artwork itself was inspected.
          body: "",
          brand,
          // Required by ReviewInput because copy carries a classification; an
          // asset does not. The one rule group that reads it is excluded above,
          // so this value is never evaluated.
          classification: "Internal",
          reviewDate: startedAt.slice(0, 10),
        },
        policies,
        { db },
      );

      const finishedAt = new Date().toISOString();
      /* "Rights valid" is checked alongside the guardrails: an asset whose rights
         have lapsed cannot pass a brand check, whatever its filename reads. */
      const checked = withRightsCheck(result.findings, asset);
      const blocks = checked.findings.filter((f) => f.severity === "block").length;
      const warns = checked.findings.filter((f) => f.severity === "warn").length;

      runsCol.updateIn(runId, {
        status: "succeeded",
        finishedAt,
        updatedAt: finishedAt,
        outcomeSummary: `Brand guardrails ${policies
          .map((p) => p.id)
          .join(", ")} and the rights-validity check evaluated against "${asset.filename}" — ${blocks} block, ${warns} warn across ${checked.findings.length} checks (tone ${result.scores.toneScore}/100). An asset record carries no copy, so the filename is the only text the rule set could read${excluded ? `; ${CLASSIFICATION_SCOPED_POLICY_ID} was not evaluated because it keys off a classification an asset does not have` : ""}. Advisory only — the asset's status is unchanged.`,
      });

      setBrandChecks((prev) => ({
        ...prev,
        [asset.id]: {
          phase: "done",
          runId,
          severity: checked.overallSeverity,
          blocks,
          warns,
          checks: checked.findings.length,
          toneScore: result.scores.toneScore,
        },
      }));
      toast.success(
        `Brand check on ${asset.filename} — ${checked.overallSeverity === "pass" ? "all checks passed" : `${blocks} block, ${warns} warn`}`,
      );
    } catch (err) {
      const finishedAt = new Date().toISOString();
      const message = err instanceof Error ? err.message : String(err);
      runsCol.updateIn(runId, {
        status: "failed",
        finishedAt,
        updatedAt: finishedAt,
        error: message,
      });
      setBrandChecks((prev) => ({
        ...prev,
        [asset.id]: { phase: "error", runId, message },
      }));
      toast.error(`Brand check on ${asset.filename} failed`, { description: message });
    }
  };

  const brandName = (id: string): string => brandLabel(db.brands, id);

  /* Empty states name the precondition actually holding them empty (item 8),
     read off the live scope and filter state rather than a generic message. */
  const scopeBrandName = brandId ? brandName(brandId) : undefined;
  const emptyFilterLabels = [
    activeCollection ? `collection "${activeCollection.name}"` : undefined,
    originFilter !== "all"
      ? `origin ${ORIGIN_FILTER_LABELS[originFilter].toLowerCase()}`
      : undefined,
    statusFilter !== "all" ? `status ${statusFilter}` : undefined,
  ].filter((label): label is string => Boolean(label));

  // Every hook above runs unconditionally, so the redirect and the skeleton are
  // both safe to return from here.
  if (deepLinkId) return <Navigate to={`/assets/${deepLinkId}`} replace />;

  if (!ready) return <PageSkeleton />;

  return (
    <div className="space-y-4 p-6">
      <PageHeader
        title="Asset library"
        // Only surfaced when something genuinely awaits review (item 1).
        description={
          proposed > 0
            ? `Assets in scope with rights intelligence — open a filename for its record and impact analysis · ${proposed} proposed awaiting review`
            : "Assets in scope with rights intelligence — open a filename for its record and impact analysis"
        }
        actions={
          canUpload ? (
            <Button onClick={() => setUploadOpen(true)}>
              <Upload />
              Upload asset
            </Button>
          ) : undefined
        }
      />

      {agencyScope && (
        <p className="text-xs text-muted-foreground">
          Showing records assigned to {agencyScope.agencyName ?? "your agency"}
        </p>
      )}

      <Tabs defaultValue="assets">
        <TabsList>
          <TabsTrigger value="assets">Assets</TabsTrigger>
          {/* Brand center exposes guardrail Policies — hidden from agency users */}
          {!agencyScope && <TabsTrigger value="brand-center">Brand center</TabsTrigger>}
        </TabsList>

        <TabsContent value="assets" className="mt-4 space-y-4">
          {assets.length === 0 ? (
            <EmptyState
              icon={Images}
              title="No assets in this scope"
              hint={
                scopeBrandName
                  ? `The top bar scopes this library to ${scopeBrandName}, and no asset belongs to that brand. ${assetsCol.records.length} ${assetsCol.records.length === 1 ? "asset exists" : "assets exist"} in total — widen the brand filter in the top bar to reach them.`
                  : agencyScope
                    ? `Assets are limited to those embedded by campaigns assigned to ${agencyScope.agencyName ?? "your agency"}, and none of those campaigns embeds an asset yet.`
                    : canUpload
                      ? "The library is empty. Assets enter it through upload and move through cataloging and approval before use."
                      : "The library is empty, and your role cannot upload — a Content Manager, Brand Manager or Agency User has to add the first asset."
              }
              action={
                assetsCol.records.length === 0 && canUpload
                  ? { label: "Upload asset", onClick: () => setUploadOpen(true) }
                  : undefined
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Origin
                </span>
                <Select
                  value={originFilter}
                  onValueChange={(v) => setOriginFilter(v as OriginFilter)}
                >
                  <SelectTrigger className="h-8 w-44" aria-label="Filter by origin">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ORIGIN_FILTER_LABELS) as OriginFilter[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {ORIGIN_FILTER_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {collections.length > 0 && (
                <div>
                  <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Collections
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {collections.map((c) => {
                      const active = c.key === activeCollection?.key;
                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() =>
                            setActiveCollectionKey(active ? null : c.key)
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                            active
                              ? "border-info/20 bg-info/10 text-info"
                              : "hover:bg-muted/50",
                          )}
                        >
                          <span>{c.name}</span>
                          <span
                            className={cn(
                              "tabular-nums",
                              !active && "text-muted-foreground",
                            )}
                          >
                            {c.count}
                          </span>
                          {active && <X className="h-3 w-3" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <StatusFilterCards
                label="Filter assets by status"
                options={statusCards}
                value={statusFilter}
                onChange={(value) => setStatusFilter(value)}
              />
              {hiddenLapsed > 0 && (
                <p className="text-xs text-muted-foreground" data-testid="assets-hidden-note">
                  {plural(hiddenLapsed, "expired or retired asset")} hidden. Only the DAM manager ({DAM_MANAGER_ROLE}) sees these.
                </p>
              )}

              {visibleAssets.length === 0 ? (
                <EmptyState
                  icon={Images}
                  title="No assets match these filters"
                  hint={`${assets.length} ${assets.length === 1 ? "asset is" : "assets are"} in scope, but none match ${emptyFilterLabels.join(" · ")}.${originFilter === "proposed" ? " Origin is read from a record's provenance chain, so nothing reads as proposed until an agent actually produces an asset." : ""}`}
                  action={{
                    label: "Clear filters",
                    onClick: () => {
                      setActiveCollectionKey(null);
                      setOriginFilter("all");
                      setStatusFilter("all");
                    },
                  }}
                />
              ) : (
                <Card>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Filename</TableHead>
                          <TableHead className="w-28">Media type</TableHead>
                          <TableHead className="w-36">Brand</TableHead>
                          <TableHead className="w-56">Status</TableHead>
                          <TableHead className="w-56">Rights expiry</TableHead>
                          <TableHead className="w-60 text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleAssets.map((a) => {
                          const origin = originOf(db, "Asset", a.id);
                          /* The register's status: one per asset, the same
                             one /dam shows (ASSET-006). */
                          const reg = statusOf(a);
                          const status = reg.status;
                          const record = register.recordOf(a);
                          /* Bound once so the expiry action can narrow it:
                             the rights window has to have actually closed
                             before "Mark expired" is offered. */
                          const rightsExpiry = a.rightsExpiry;
                          const lapsed = rightsLapsed(rightsExpiry);
                          /* Placement refuses lapsed rights and an approval
                             still open on the asset (ASSET-005); the button
                             says so rather than vanishing, and the move
                             itself refuses too. */
                          const placementBlocked =
                            status === "Approved" ? placementRefusal(reg, a) : null;
                          /* Submitting follows /dam's rule for the version on
                             the register, and refuses lapsed rights. */
                          const submitBlocked =
                            status === "Cataloged" || status === "Rejected"
                              ? submissionBlock(record, env.reviews.records, undefined, env.claims.records) ?? approvalBlock(a)
                              : null;
                          /* ASSET-001: the checklist is the assigned
                             approver's alone. Everyone else reads the line. */
                          const mayReview =
                            status === "Pending approval" &&
                            checklistBlock(reg.review, record, actor) === null;
                          const canCatalog = canReachPath(role, "/dam");
                          /* ASSET-002: each lifecycle button only for a role that
                             edits assets on this asset's brand and market. Archive is
                             the DAM manager's and the brand owner's (ASSET-003), and an
                             asset on legal hold shows Archive and Mark expired disabled,
                             with the hold, to whoever would have them (ASSET-009). */
                          const hold = env.holdOf(a.id);
                          const offered = (action: LibraryAction) => {
                            const refused = refusalOf(action, a);
                            return refused === null || (hold !== null && refused === hold.label);
                          };
                          const archiveBlocked = hold?.label ?? archiveBlock(a);
                          const mayLiftHold = hold !== null && holdReleaseBlock(hold, { role }) === null;
                          return (
                            <TableRow key={a.id} className={proposedRowClass(origin.origin)}>
                              <TableCell>
                                <div className="flex items-center gap-3">
                                  {/* Placeholder artwork picked from the id, so
                                      the row and the record it opens match. */}
                                  <AssetThumb
                                    id={a.id}
                                    mediaType={a.mediaType}
                                    filename={a.filename}
                                    className="aspect-auto h-10 w-16 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      {/* A real link, not a click handler on the
                                          row: keyboard reachable, middle- and
                                          cmd-clickable into a new tab, and the
                                          record it opens has a URL to share. */}
                                      <Link
                                        to={`/assets/${a.id}`}
                                        className="font-medium text-info hover:underline"
                                      >
                                        {a.filename}
                                      </Link>
                                      <OriginChip info={origin} />
                                    </div>
                                    <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                                      {a.id}
                                    </div>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="text-sm">{a.mediaType}</TableCell>
                              <TableCell className="text-sm">{corporateAssetLabel(a.id) ?? brandName(a.brandId)}</TableCell>
                              <TableCell>
                                {/* A definite width, not `max-w-full`: a
                                    percentage resolves against a cell that
                                    auto-layout has already sized to its
                                    content, so `w-56` above was ignored and
                                    the column grew to 346px. w-56 minus the
                                    cell's p-4 padding is what the column
                                    actually declares. */}
                                <div className="flex min-w-0 flex-col items-start gap-1">
                                  <StatusBadge status={status} entity="Asset" />
                                  {/* What the register says the asset waits
                                      on: a review, legal rework, a renewal.
                                      A read-only summary for everyone but the
                                      approver it names. */}
                                  {reg.line && (
                                    <span
                                      className={cn(
                                        "block max-w-48 text-xs",
                                        reg.hold ? "text-warning" : "text-muted-foreground",
                                      )}
                                      data-testid="asset-register-line"
                                    >
                                      {reg.line}
                                    </span>
                                  )}
                                  {hold && (
                                    <span className="block max-w-48 text-xs text-warning" data-testid="asset-legal-hold">
                                      {hold.label}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap items-center gap-1.5 text-sm">
                                  {a.rightsExpiry ? (
                                    <>
                                      <span
                                        className={cn(
                                          "tabular-nums",
                                          daysUntil(a.rightsExpiry) < 0 && "text-muted-foreground",
                                        )}
                                      >
                                        {fmtDate(a.rightsExpiry)}
                                      </span>
                                      <ExpiryChip isoDate={a.rightsExpiry} />
                                    </>
                                  ) : (
                                    <span className="text-muted-foreground">—</span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-right align-top">
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                  {/* Cataloging completes the register's
                                      metadata, on the asset's /dam record. */}
                                  {status === "Uploaded" && offered("Catalog") &&
                                    (canCatalog ? (
                                      <Button asChild size="sm" variant="outline">
                                        <Link to={`/dam?tab=intake&asset=${a.id}`}>Catalog</Link>
                                      </Button>
                                    ) : (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled
                                        title="Cataloging is done in Asset operations, which your role cannot open"
                                      >
                                        Catalog
                                      </Button>
                                    ))}
                                  {/* Rejected re-enters the same route once the
                                      asset has changed: /dam's rule refuses the
                                      version that was sent back. */}
                                  {(status === "Cataloged" || status === "Rejected") && offered("Submit") && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={Boolean(submitBlocked)}
                                      title={submitBlocked ?? undefined}
                                      onClick={() => submitForApproval(a)}
                                    >
                                      {status === "Rejected"
                                        ? "Resubmit for approval"
                                        : "Submit for approval"}
                                    </Button>
                                  )}
                                  {mayReview && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setChecklistAssetId(a.id)}
                                    >
                                      Review for approval
                                    </Button>
                                  )}
                                  {status === "Approved" && offered("Mark in use") && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={Boolean(placementBlocked)}
                                      title={placementBlocked ?? undefined}
                                      onClick={() => setPlacingId(a.id)}
                                    >
                                      Mark in use
                                    </Button>
                                  )}
                                  {/* Only offered once the rights window has
                                      actually closed — the status follows the
                                      recorded expiry rather than declaring it. */}
                                  {(status === "Approved" || status === "In Use") &&
                                    lapsed &&
                                    rightsExpiry !== undefined &&
                                    offered("Mark expired") && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={hold !== null}
                                        title={hold?.label}
                                        onClick={() =>
                                          markExpired(
                                            a,
                                            `${a.filename} marked expired — rights lapsed ${fmtDate(rightsExpiry)}`,
                                          )
                                        }
                                      >
                                        Mark expired
                                      </Button>
                                    )}
                                  {(status === "Approved" || status === "In Use") && offered("Archive") && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={Boolean(archiveBlocked)}
                                      title={archiveBlocked ?? undefined}
                                      onClick={() => setArchivingId(a.id)}
                                    >
                                      Archive
                                    </Button>
                                  )}
                                  {mayLiftHold && (
                                    <Button size="sm" variant="outline" onClick={() => setLiftingId(a.id)}>
                                      Lift legal hold
                                    </Button>
                                  )}
                                  {/* Row-level agent action: the brand guardrail
                                      rule set runs against this asset and the run
                                      lands on the ledger. Advisory, but it writes to
                                      the ledger, so it is for roles that edit or
                                      approve assets (ASSET-002). */}
                                  {runsBrandCheck(role) && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-8 px-2.5 text-xs"
                                      disabled={brandChecks[a.id]?.phase === "running"}
                                      onClick={() => void handleBrandCheck(a)}
                                    >
                                      <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                                      {brandChecks[a.id]?.phase === "running"
                                        ? "Running…"
                                        : "Run brand check"}
                                    </Button>
                                  )}
                                </div>
                                {archiveBlocked && offered("Archive") && (status === "Approved" || status === "In Use") && (
                                  <p className="mt-1.5 text-xs text-destructive" data-testid="asset-archive-block">
                                    {archiveBlocked.replace(/\.$/, "")}.
                                  </p>
                                )}
                                {placementBlocked && offered("Mark in use") && (
                                  <p
                                    className="mt-1.5 text-xs text-destructive"
                                    data-testid="asset-placement-block"
                                  >
                                    {placementBlocked}.
                                  </p>
                                )}
                                {submitBlocked && offered("Submit") && (
                                  <p
                                    className="mt-1.5 text-xs text-destructive"
                                    data-testid="asset-submit-block"
                                  >
                                    {submitBlocked.replace(/\.$/, "")}.
                                  </p>
                                )}
                                <BrandCheckLine
                                  state={brandChecks[a.id]}
                                  onRetry={() => void handleBrandCheck(a)}
                                />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                    <p className="border-t px-4 py-2 text-xs tabular-nums text-muted-foreground">
                      Showing {visibleAssets.length} of {assets.length} in scope, newest update first
                    </p>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>

        {!agencyScope && (
          <TabsContent value="brand-center" className="mt-4">
            <BrandCenter db={db} brandId={brandId} />
          </TabsContent>
        )}
      </Tabs>

      {checklistAssetId &&
        (() => {
          const asset = cards.find((a) => a.id === checklistAssetId);
          if (!asset) return null;
          const record = register.recordOf(asset);
          /* The same gate as the row: never the checklist for anyone else. */
          if (checklistBlock(statusOf(asset).review, record, actor) !== null) return null;
          return (
            <ApprovalChecklistDialog
              asset={asset}
              brand={db.brands.find((b) => b.id === asset.brandId)}
              blocked={approvalBlock(asset) ?? reviewApprovalBlock(record, env.claims.records)}
              onApprove={() => approveAsset(asset)}
              onRequestFixes={(reason) => rejectAsset(asset, reason)}
              onClose={() => setChecklistAssetId(null)}
            />
          );
        })()}

      {(() => {
        const asset = archivingId ? cards.find((a) => a.id === archivingId) : undefined;
        return (
          <DecisionConfirm
            open={Boolean(asset)}
            verb="Archive"
            object={asset?.filename ?? ""}
            consequence={asset ? archiveConsequence(archiveImpact(asset)) : ""}
            destructive
            onConfirm={(reason) => asset && archiveAsset(asset, reason)}
            onCancel={() => setArchivingId(null)}
          />
        );
      })()}

      {(() => {
        const asset = placingId ? cards.find((a) => a.id === placingId) : undefined;
        const live = asset ? env.campaignsOf(asset.id).filter((c) => isLiveCampaign(c)).map((c) => c.name) : [];
        const owner = asset ? brandApproverOf(asset.brandId, db.stakeholders) : undefined;
        return (
          <DecisionConfirm
            open={Boolean(asset)}
            verb="Mark in use"
            object={asset?.filename ?? ""}
            title={asset ? `Mark ${asset.filename} in use?` : undefined}
            consequence={asset ? placementConsequence(live, owner && owner.id !== env.actorId ? owner.name : null) : ""}
            onConfirm={(note) => asset && placeAsset(asset, note)}
            onCancel={() => setPlacingId(null)}
          />
        );
      })()}

      {(() => {
        const asset = conflictApprovalId ? cards.find((a) => a.id === conflictApprovalId) : undefined;
        const conflicts = (asset && statusOf(asset).review?.conflicts) || [];
        return (
          <DecisionConfirm
            open={Boolean(asset)}
            verb="Approve"
            object={conflictApprovalObject(conflicts.length)}
            consequence={`State why. ${conflicts.map((c) => `${c.kind}: ${c.message}`).join(" ")}`}
            reasonRequired
            onConfirm={(reason) => asset && approveAsset(asset, reason)}
            onCancel={() => setConflictApprovalId(null)}
          />
        );
      })()}

      {(() => {
        const asset = liftingId ? cards.find((a) => a.id === liftingId) : undefined;
        const hold = asset ? env.holdOf(asset.id) : null;
        return (
          <DecisionConfirm
            open={Boolean(asset && hold)}
            verb="Lift legal hold on"
            object={asset?.filename ?? ""}
            consequence={`${hold?.label ?? ""}. Lifting it lets the brand's owners archive, expire or retire the asset again, and tells the war room.`}
            reasonRequired
            onConfirm={(reason) => asset && liftHold(asset, reason)}
            onCancel={() => setLiftingId(null)}
          />
        );
      })()}

      {uploadOpen && (
        <UploadAssetDialog
          brands={db.brands}
          defaultBrandId={brandId}
          kindsFor={(id) => assetKindsFor(env.modelOf(id))}
          onUpload={handleUpload}
          onClose={() => setUploadOpen(false)}
        />
      )}
    </div>
  );
}
