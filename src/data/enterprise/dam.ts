/**
 * M6.3 Digital Asset Management and Creative Automation: every rule the page
 * shows, as pure functions, plus the records only this module reads.
 *
 * The asset record itself is shared: `CREATIVE_COLLECTIONS.assets`, written only
 * here. `ManagedAsset` has four statuses and no review state, so an asset stays
 * `Intake` until it is approved and `dam.reviews` says where it is on that path.
 * `DamAsset` adds optional fields, so other readers can ignore them.
 *
 * Uploads are simulated: a file is named, never stored. Claims and rules are read
 * from M4.2, and the approval route comes from `checkAsset` and `assetRoute`.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a version history on every asset, with one version citing an expired claim
 *   - one fast-tracked and one fully reviewed approval
 *   - three templates, and variants with one flagged for overflow
 *   - a retirement waiting on a campaign owner
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Content, CrisisIncident, MediaType, Notification, SeedDB } from '@/data/types';
import { notify as notifyItem, type DecisionEvent } from '@/lib/notify';
import { ASSET_DECISION_PREFIX, ASSET_REQUEST_PREFIX } from './assetNotices';
import type { ClaimHold } from './claimWithdrawal';
import { reasonProblem } from '@/lib/decisionConfirm';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { gtinProblem, normalizeGtin } from '@/lib/gtin';
import { withOrgRights } from '@/lib/orgRoles';
import {
  CLAIM_SIGNERS, OWN_DECISION_REFUSAL, allSigned, isOwnDecision, narrowestHolder, orderedSignOffBlock, signOffBlock, stillToSign, type SignOff,
} from './orgApproval';
import type { AppRole } from '@/lib/rbac';
import { getBrandMarketSeed, isSelectableClaim, type Claim, type OwnerScope } from './brandMarket';
import {
  getChannelCreativeSeed, missingAssetMetadata, pickableAssets,
  type ManagedAsset, type ManagedAssetStatus,
} from './channelCreative';
import {
  ENTERPRISE_OWNER_ROLE, LEGAL_REVIEWER_ROLE, assetRoute, checkAsset, claimBlockMessage, claimMarketBlock, claimStatusOf, inBrandScope, noClaimBlock,
  type AssetCheckContext, type AssetClaimsInput, type AssetConflict, type AssetRouteKind,
} from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import type { DraftErrors } from './programs';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB } from './types';

export const DAM_COLLECTIONS = {
  versions: 'dam.versions',
  reviews: 'dam.reviews',
  templates: 'dam.templates',
  variants: 'dam.variants',
  retirements: 'dam.retirements',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles do not exist, so each maps to its nearest `AppRole`. */
export const DAM_MANAGER_ROLE: AppRole = 'Content Manager';
export const CREATIVE_OPS_ROLE: AppRole = 'Campaign Manager';
export const DESIGNER_ROLES: readonly AppRole[] = withOrgRights<AppRole>(['Content Manager', 'Agency User'], 'dam', 'C', 'E');
export const TEMPLATE_OWNER_ROLE: AppRole = 'Brand Manager';
export const FULL_REVIEWER_ROLE: AppRole = LEGAL_REVIEWER_ROLE;
/** Answers for a campaign owner whose role cannot open this page. */
export const OWNER_DELEGATE_ROLE: AppRole = ENTERPRISE_OWNER_ROLE;

/** FR-6.3.02. Expired and retired assets stay visible to these roles only. */
const LAPSED_VIEW_ROLES: readonly AppRole[] = [DAM_MANAGER_ROLE, 'CMO', 'Platform Admin', LEGAL_REVIEWER_ROLE];

export const seesLapsedAssets = (role: AppRole): boolean => LAPSED_VIEW_ROLES.includes(role);
export const canUpload = (role: AppRole): boolean => DESIGNER_ROLES.includes(role);
/** SC-05. Opening an asset to every brand is the DAM manager's call, not a designer's. */
export const canShareAsset = (role: AppRole): boolean => role === DAM_MANAGER_ROLE;
/** M6.3: the Creative Lead decides assets for release. Legal stays for the roles outside the structure. */
const REVIEW_ROLES: readonly AppRole[] = withOrgRights<AppRole>([FULL_REVIEWER_ROLE], 'dam', 'A');
export const canDecideReview = (role: AppRole): boolean => REVIEW_ROLES.includes(role);
export const canManageTemplates = (role: AppRole): boolean => role === CREATIVE_OPS_ROLE;
/**
 * DAM-006 (**Assumption** in the fix list): the designers who make the masters cut the
 * channel sizes too: the Graphic Designer for images, the Multimedia Specialist for video.
 * They generate from their own brands' masters only (`generatorMasters`).
 */
const VARIANT_DESIGNER_ROLES: readonly string[] = ['Graphic Designer', 'Multimedia Specialist'];
export const canGenerateVariants = (role: AppRole): boolean =>
  role === CREATIVE_OPS_ROLE || role === DAM_MANAGER_ROLE || VARIANT_DESIGNER_ROLES.includes(role);

/** DAM-006. The masters a person may generate from: their brands' own, never another brand's shared one. */
export function generatorMasters<T extends Pick<ManagedAsset, 'brandId'>>(masters: readonly T[], actorBrandIds: readonly string[]): T[] {
  return masters.filter((m) => actorBrandIds.includes(m.brandId));
}

/** The DAM manager edits their brands' assets. A designer can finish an upload still in intake. */
export function canEditAsset(
  role: AppRole,
  asset: Pick<ManagedAsset, 'brandId' | 'status'>,
  actorBrandIds: readonly string[],
): boolean {
  if (asset.status === 'Retired' || !actorBrandIds.includes(asset.brandId)) return false;
  return role === DAM_MANAGER_ROLE || (DESIGNER_ROLES.includes(role) && asset.status === 'Intake');
}

export function canRetireAsset(
  role: AppRole,
  asset: Pick<ManagedAsset, 'brandId' | 'status'>,
  actorBrandIds: readonly string[],
): boolean {
  return role === DAM_MANAGER_ROLE && asset.status !== 'Retired' && actorBrandIds.includes(asset.brandId);
}

/**
 * DAM-007. The uploader may ask the DAM manager to retire an asset they cannot retire
 * themselves: the person who uploaded it, or on a seeded asset (no uploader on record) a
 * designer who holds its brand.
 */
export function canRequestRetirement(
  role: AppRole,
  asset: Pick<ManagedAsset, 'brandId' | 'status'> & { uploadedByStakeholderId?: string },
  actorId: string,
  actorBrandIds: readonly string[],
): boolean {
  if (canRetireAsset(role, asset, actorBrandIds) || asset.status === 'Retired') return false;
  if (asset.uploadedByStakeholderId) return asset.uploadedByStakeholderId === actorId;
  return canUpload(role) && actorBrandIds.includes(asset.brandId);
}

/** DAM-007. The DAM manager who retires a brand's assets: the one holding the brand, else the first. */
export function damManagerOf<T extends { role: string; brandIds: readonly string[] }>(brandId: string, stakeholders: readonly T[]): T | undefined {
  return stakeholders.find((s) => s.role === DAM_MANAGER_ROLE && s.brandIds.includes(brandId))
    ?? stakeholders.find((s) => s.role === DAM_MANAGER_ROLE);
}

/** SC-05: an enterprise template has no brand, so creative operations may keep it. */
export function canEditTemplate(
  role: AppRole,
  template: Pick<VariantTemplate, 'brandId'>,
  actorBrandIds: readonly string[],
): boolean {
  return canManageTemplates(role) && (template.brandId === '' || actorBrandIds.includes(template.brandId));
}

/** Template owners approve variants, for the brands they hold. */
export function canApproveVariant(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return role === TEMPLATE_OWNER_ROLE && actorBrandIds.includes(brandId);
}

/** DAM-004. The "Pending approval" tile names the people a full review actually waits on. */
export const FULL_REVIEW_TILE_DEFINITION =
  "Assets in full review, waiting on Creative Lead and VP of Brand (claims) or Claims Counsel (conflicts only). An asset with no claim waits on its brand's Brand Manager.";

/**
 * DAM-004, DAM-008. The note names the signed-in person where the page knows them, so
 * the Content Lead reads who they are in the flow rather than the base role's name.
 */
export function damRoleNote(role: AppRole, personName?: string): string {
  if (role === DAM_MANAGER_ROLE) {
    return `${personName ?? 'Content Manager'} is the DAM manager: edits the library, uploads masters and retires assets.`;
  }
  if (role === CREATIVE_OPS_ROLE) return 'Campaign Manager acts as creative operations: manage templates, generate variants and confirm retirements on your campaigns.';
  if (role === TEMPLATE_OWNER_ROLE) return "Brand Manager acts as template owner: approve variants for your brands, and decide your brand's assets that make no claim.";
  if (role === 'Agency User') return 'Agency User acts as designer: upload masters and finish them in intake.';
  if (role === FULL_REVIEWER_ROLE) {
    const title = personName ? personName.split(',')[0] : 'Legal/Compliance Reviewer';
    return `${title} decides assets with a conflict and no claim, and may co-sign claims. On an asset with a claim your signature never releases it alone; the Creative Lead and the VP of Brand do.`;
  }
  if (role === 'VP of Brand') return 'VP of Brand: an asset with a claim needs your signature beside the Creative Lead\'s.';
  if (canDecideReview(role)) return 'You decide assets for release. An asset with a claim also needs the VP of Brand.';
  if (canUpload(role)) return 'You upload masters, finish them in intake and submit them for review.';
  if (role === OWNER_DELEGATE_ROLE) return 'CMO: view the library, and answer for a campaign owner who cannot open this page.';
  return 'View only on this page.';
}

/* ------------------------------------------------------------------ */
/* The asset record                                                    */
/* ------------------------------------------------------------------ */

export const ASSET_KINDS = {
  B2B: ['White paper', 'Deck', 'Proposal'],
  B2C: ['Pack', 'Ad', 'Social asset'],
  /* DAM-005. A packaged-goods maker's masters are point-of-sale pieces, pack shots and video. */
  CPG: [
    'Shelf talker', 'Wobbler', 'Endcap header', 'Floor graphic', 'Shelf strip', 'Dangler', 'POS kit',
    'Pack shot', 'Ad', 'Social asset', 'Video',
  ],
} as const;

/**
 * DAM-005. The channels an asset of a brand may name, where the company states them by
 * brand (Meridian's fix list names Sparkle Dish and Silk Hair). A brand not listed keeps
 * the channels its business model allows. "In-store / POS" has no channel in the
 * register, so it is not offered.
 */
const BRAND_ASSET_CHANNELS: Partial<Record<DemoPackId, Readonly<Record<string, readonly string[]>>>> = {
  cpg: {
    'BRD-001': ['retail-media', 'out-of-home', 'sampling', 'social', 'loyalty', 'direct-mail'],
    'BRD-005': ['social', 'email', 'retail-media', 'sampling', 'influencer', 'out-of-home', 'loyalty'],
  },
};

export function brandAssetChannelKinds(brandId: string, pack: DemoPackId = activeDemoPackId()): readonly string[] | null {
  return BRAND_ASSET_CHANNELS[pack]?.[brandId] ?? null;
}

/** DAM-008. The asset types that are point-of-sale pieces. */
export const POS_ASSET_KINDS: readonly string[] = [
  'Shelf talker', 'Wobbler', 'Endcap header', 'Floor graphic', 'Shelf strip', 'Dangler', 'POS kit',
];

/** DAM-008. A store-display asset: marked so on the register, or of a POS type. */
export const isStoreDisplay = (asset: Pick<ManagedAsset, 'storeDisplay'> & { kind?: string }): boolean =>
  asset.storeDisplay === true || POS_ASSET_KINDS.includes(asset.kind ?? '');

/** DAM-008. The roles whose asset operations are their store-display pieces. */
export const POS_DESIGNER_ROLE: AppRole = 'POS Material Designer';
export const STORE_DISPLAY_ROLES: readonly AppRole[] = [POS_DESIGNER_ROLE, 'Visual Merchandiser'];
export const seesStoreDisplayOnly = (role: AppRole): boolean => STORE_DISPLAY_ROLES.includes(role);

/** DAM-008. "Scope: Sparkle Dish, … · India · POS": the brands held, the market and the work. */
export function storeDisplayScopeLabel(role: AppRole, brandNames: readonly string[], marketName: string | undefined): string {
  return [brandNames.filter(Boolean).join(', '), marketName, role === POS_DESIGNER_ROLE ? 'POS' : 'Store display']
    .filter((part): part is string => Boolean(part))
    .join(' · ');
}

export type AssetKind =
  | (typeof ASSET_KINDS.B2B)[number]
  | (typeof ASSET_KINDS.B2C)[number]
  | (typeof ASSET_KINDS.CPG)[number];

export function assetKindsFor(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): AssetKind[] {
  if (pack === 'cpg' && model !== 'B2B') return [...ASSET_KINDS.CPG];
  if (model === 'B2B') return [...ASSET_KINDS.B2B];
  if (model === 'B2C') return [...ASSET_KINDS.B2C];
  return [...ASSET_KINDS.B2B, ...ASSET_KINDS.B2C];
}

export const MEDIA_TYPES: readonly MediaType[] = ['image', 'video', 'audio', 'document'];

/** Adds to the shared record: the fields are optional, so other readers can ignore them. */
export interface DamAsset extends ManagedAsset {
  /** Absent on seed rows, where the seed `Asset` holds it. */
  mediaType?: MediaType;
  kind?: AssetKind;
  tags?: string[];
  /** Guardrail usage tags (M4.2) the check reads with any overlay. */
  usageTags?: string[];
  /** The asset's text, scanned for prohibited wording. */
  copy?: string;
  uploadedByStakeholderId?: string;
  uploadedOn?: string;
  /** DAM-005. Usage rights as fields: who holds them, where, and from when (the expiry date ends them). */
  rightsHolder?: string;
  rightsTerritory?: string;
  /** ISO date. */
  rightsStart?: string;
  /** DAM-005. Video and audio only: running time as m:ss, and the frame shapes cut. */
  duration?: string;
  aspectRatios?: string[];
  /** Packaging artwork: the trade item number on the pack, as a GTIN-8, 12, 13 or 14. */
  gtin?: string;
  /** Packaging artwork: the pack's net content, for example 750 ml or 12 count. */
  packSize?: PackSize;
}

/** The units a pack's net content is stated in. */
export const PACK_SIZE_UNITS = ['ml', 'L', 'g', 'kg', 'count'] as const;
export type PackSizeUnit = (typeof PACK_SIZE_UNITS)[number];

export interface PackSize {
  amount: number;
  unit: PackSizeUnit;
}

/** "750 ml", "1.5 L", "12 count". */
export const packSizeText = (size: PackSize | undefined): string => (size ? `${size.amount} ${size.unit}` : '');

/**
 * The asset types that are packaging artwork, so they must carry the pack's GTIN and pack
 * size: a packaged-goods maker's pack shot (the CPG type list). Any other type may carry them.
 */
export const PACKAGING_ASSET_KINDS: readonly string[] = ['Pack shot'];
export const isPackagingKind = (kind: string | undefined): boolean => PACKAGING_ASSET_KINDS.includes(kind ?? '');

/** DAM-005. The frame shapes a video master is cut to. */
export const ASPECT_RATIOS: readonly string[] = ['1:1', '4:5', '9:16', '16:9'];

/** DAM-005. Duration and aspect ratio apply to moving and sound media only. */
export const hasRunningTime = (mediaType: MediaType | undefined): boolean => mediaType === 'video' || mediaType === 'audio';

const pickBy = <T>(key: string, options: readonly T[]): T =>
  options[Math.floor(stableFraction(key) * options.length) % options.length];

/** B2B reads as white papers, decks and proposals; B2C as packs, ads and social assets. */
export function defaultAssetKind(id: string, mediaType: MediaType, model: BusinessModel): AssetKind {
  const side = model === 'mixed' ? pickBy(`${id}-side`, ['B2B', 'B2C'] as const) : model;
  if (side === 'B2B') return mediaType === 'document' ? pickBy(id, ['White paper', 'Proposal'] as const) : 'Deck';
  if (mediaType === 'image') return pickBy(id, ['Pack', 'Social asset'] as const);
  return mediaType === 'document' ? 'Pack' : 'Ad';
}

const TAG_POOLS = {
  B2B: ['Technical', 'ROI', 'Sales enablement', 'Evergreen', 'Analyst'],
  B2C: ['Lifestyle', 'Seasonal', 'Promotion', 'Packaging', 'Evergreen'],
} as const;

function defaultTags(id: string, kind: AssetKind): string[] {
  const pool = (ASSET_KINDS.B2B as readonly string[]).includes(kind) ? TAG_POOLS.B2B : TAG_POOLS.B2C;
  return [...new Set([pickBy(`${id}-a`, pool), pickBy(`${id}-b`, pool)])];
}

/** Past its date counts as expired even if nobody has changed the stored status. */
export function assetStatusOf(
  asset: Pick<ManagedAsset, 'status' | 'expiryDate'>,
  today: string = TODAY,
): ManagedAssetStatus {
  if (asset.status !== 'Approved') return asset.status;
  if (asset.expiryDate === '') return 'Intake';
  return asset.expiryDate < today ? 'Expired' : 'Approved';
}

export type AssetStage =
  | 'Held in intake' | 'Ready for approval' | 'In full review' | 'Sent back' | 'Approved' | 'Held' | 'Expired' | 'Retired';

export const ASSET_STAGES: readonly AssetStage[] = [
  'Held in intake', 'Ready for approval', 'In full review', 'Sent back', 'Approved', 'Held', 'Expired', 'Retired',
];

/** Where an asset is. Only a review of its current version counts. */
export function assetStage(
  asset: Pick<ManagedAsset, 'id' | 'status' | 'version' | 'markets' | 'channelKinds' | 'claimIds' | 'usageRights' | 'expiryDate'>,
  reviews: readonly AssetReview[],
  today: string = TODAY,
): AssetStage {
  const status = assetStatusOf(asset, today);
  if (status !== 'Intake') return status;
  if (missingAssetMetadata(asset).length > 0) return 'Held in intake';
  const review = reviewOfVersion(asset, reviews);
  if (review?.state === 'In review') return 'In full review';
  return review?.state === 'Sent back' ? 'Sent back' : 'Ready for approval';
}

export interface AssetView extends DamAsset {
  mediaType: MediaType;
  kind: AssetKind;
  tags: string[];
  stage: AssetStage;
  missing: string[];
}

export interface AssetViewContext {
  seedAssets: readonly { id: string; mediaType: MediaType }[];
  modelOf: (brandId: string) => BusinessModel;
  reviews: readonly AssetReview[];
  today?: string;
}

/** DAM-005. On Meridian a seeded pack reads "Pack shot" and a seeded film "Video", from the pack's own type list. */
function packDefaultKind(kind: AssetKind, mediaType: MediaType, pack: DemoPackId = activeDemoPackId()): AssetKind {
  if (pack !== 'cpg') return kind;
  if (mediaType === 'video') return 'Video';
  return kind === 'Pack' ? 'Pack shot' : kind;
}

/** Seed rows predate the extra fields, so their type and tags come from the seed asset. */
export function viewOfAsset(asset: DamAsset, ctx: AssetViewContext): AssetView {
  const mediaType = asset.mediaType ?? ctx.seedAssets.find((a) => a.id === asset.id)?.mediaType ?? 'document';
  const kind = asset.kind ?? packDefaultKind(defaultAssetKind(asset.id, mediaType, ctx.modelOf(asset.brandId)), mediaType);
  return {
    ...asset,
    mediaType,
    kind,
    tags: asset.tags ?? defaultTags(asset.id, kind),
    stage: assetStage(asset, ctx.reviews, ctx.today),
    missing: missingAssetMetadata(asset),
  };
}

/* ------------------------------------------------------------------ */
/* SC-04 and FR-6.3.02 Who sees what                                   */
/* ------------------------------------------------------------------ */

/** SC-04. A brand's asset is hidden from other brands unless it is shared. */
export const visibleToActor = (
  asset: Pick<ManagedAsset, 'brandId' | 'shared'>,
  actorBrandIds: readonly string[],
): boolean => asset.shared || actorBrandIds.includes(asset.brandId);

/** A shared asset stays in every brand scope. An asset with no market yet stays in every region. */
export function assetInDamScope(
  asset: Pick<ManagedAsset, 'brandId' | 'shared' | 'markets'>,
  allowed: Set<string> | null,
  regionId?: string,
): boolean {
  if (!asset.shared && !inBrandScope(asset.brandId, allowed)) return false;
  return !regionId || asset.markets.length === 0 || asset.markets.includes(regionId);
}

/** FR-6.3.02. What one role's library shows, and how many lapsed assets it leaves out. */
export function libraryFor<T extends Pick<ManagedAsset, 'status' | 'expiryDate'>>(
  role: AppRole,
  assets: readonly T[],
  today: string = TODAY,
): { shown: T[]; hiddenLapsed: number } {
  if (seesLapsedAssets(role)) return { shown: [...assets], hiddenLapsed: 0 };
  const shown = assets.filter((a) => !['Expired', 'Retired'].includes(assetStatusOf(a, today)));
  return { shown, hiddenLapsed: assets.length - shown.length };
}

export type ExpiryFilter = 'all' | 'in-date' | 'within-30' | 'within-90' | 'past' | 'none';

export const EXPIRY_FILTERS: readonly { value: ExpiryFilter; label: string }[] = [
  { value: 'all', label: 'Any expiry' },
  { value: 'in-date', label: 'In date' },
  { value: 'within-30', label: 'Expires within 30 days' },
  { value: 'within-90', label: 'Expires within 90 days' },
  { value: 'past', label: 'Past expiry' },
  { value: 'none', label: 'No expiry date' },
];

const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export function matchesExpiry(expiryDate: string, filter: ExpiryFilter, today: string = TODAY): boolean {
  if (filter === 'all') return true;
  if (filter === 'none') return expiryDate === '';
  if (expiryDate === '') return false;
  const days = daysBetween(today, expiryDate);
  if (filter === 'past') return days < 0;
  if (filter === 'in-date') return days >= 0;
  return days >= 0 && days <= (filter === 'within-30' ? 30 : 90);
}

export interface LibraryFilters {
  market: string;
  channel: string;
  stage: string;
  expiry: ExpiryFilter;
}

export const BLANK_LIBRARY_FILTERS: LibraryFilters = { market: '', channel: '', stage: '', expiry: 'all' };

export function filterLibrary<T extends Pick<AssetView, 'markets' | 'channelKinds' | 'stage' | 'expiryDate'>>(
  rows: readonly T[],
  filters: LibraryFilters,
  today: string = TODAY,
): T[] {
  return rows.filter(
    (row) =>
      (!filters.market || row.markets.includes(filters.market)) &&
      (!filters.channel || row.channelKinds.includes(filters.channel)) &&
      (!filters.stage || row.stage === filters.stage) &&
      matchesExpiry(row.expiryDate, filters.expiry, today),
  );
}

/** FR-6.3.02 and FR-6.3.05. The channel picker, through the one shared rule. */
export function pickerPreview<T extends ManagedAsset>(
  assets: readonly T[],
  brandId: string | undefined,
  channelKind: string,
  today: string = TODAY,
): T[] {
  return (pickableAssets(assets, brandId, today) as T[]).filter(
    (asset) => !channelKind || asset.channelKinds.includes(channelKind),
  );
}

/** Why a brand's asset is not on offer. Shown only to roles that see lapsed assets. */
export function pickerExclusionReason(asset: ManagedAsset, today: string = TODAY): string | null {
  if (pickableAssets([asset], undefined, today).length > 0) return null;
  const status = assetStatusOf(asset, today);
  if (status === 'Retired') return 'Retired';
  if (status === 'Expired') return `Expired on ${fmtDate(asset.expiryDate)}`;
  const missing = missingAssetMetadata(asset);
  return missing.length > 0 ? `Held in intake: no ${missing.join(', ')}` : 'Not approved yet';
}

/* ------------------------------------------------------------------ */
/* FR-6.3.01 Upload with metadata                                      */
/* ------------------------------------------------------------------ */

export const parseTags = (text: string): string[] =>
  [...new Set(text.split(',').map((tag) => tag.trim()).filter(Boolean))];

/** The upload and metadata form. Named, not stored: there is no file behind `name`. */
export interface AssetDraft {
  name: string;
  mediaType: MediaType;
  brandId: string;
  kind: AssetKind | '';
  shared: boolean;
  markets: string[];
  channelKinds: string[];
  claimIds: string[];
  /** WF-004. "No claim on this asset": with no claim picked, intake does not wait for one. */
  noClaim?: boolean;
  usageRights: string;
  expiryDate: string;
  /** DAM-005: the structured rights. The expiry date is the rights end date. */
  rightsHolder: string;
  rightsTerritory: string;
  rightsStart: string;
  /** DAM-005: video and audio only. */
  duration: string;
  aspectRatios: string[];
  /** Packaging artwork: required for a packaging type, optional for any other. */
  gtin: string;
  packSizeAmount: string;
  packSizeUnit: PackSizeUnit | '';
  personaIds: string[];
  tagText: string;
  usageTags: string[];
  copy: string;
}

export function emptyAssetDraft(brandId: string): AssetDraft {
  return {
    name: '', mediaType: 'image', brandId, kind: '', shared: false, markets: [], channelKinds: [], claimIds: [],
    usageRights: '', expiryDate: '', rightsHolder: '', rightsTerritory: '', rightsStart: '', duration: '', aspectRatios: [],
    gtin: '', packSizeAmount: '', packSizeUnit: '',
    personaIds: [], tagText: '', usageTags: [], copy: '',
  };
}

export function draftFromAsset(asset: AssetView): AssetDraft {
  const { name, mediaType, brandId, kind, shared, markets, channelKinds, claimIds, usageRights, expiryDate, personaIds } = asset;
  return {
    name, mediaType, brandId, kind, shared, markets, channelKinds, claimIds, usageRights, expiryDate, personaIds,
    noClaim: asset.noClaim === true,
    rightsHolder: asset.rightsHolder ?? '',
    rightsTerritory: asset.rightsTerritory ?? '',
    rightsStart: asset.rightsStart ?? '',
    duration: asset.duration ?? '',
    aspectRatios: asset.aspectRatios ?? [],
    gtin: asset.gtin ?? '',
    packSizeAmount: asset.packSize ? String(asset.packSize.amount) : '',
    packSizeUnit: asset.packSize?.unit ?? '',
    tagText: asset.tags.join(', '),
    usageTags: asset.usageTags ?? [],
    copy: asset.copy ?? '',
  };
}

export interface DraftContext {
  claims: readonly Claim[];
  /** Channel kinds this brand may use (SC-09). */
  channelKinds: readonly string[];
  /** The date already on the asset, so an expired asset can still be retagged. */
  savedExpiry?: string;
  today?: string;
}

/**
 * Only what cannot be saved at all is an error. A missing required field is not:
 * the file is kept and held in intake, which is what FR-6.3.01 asks for.
 */
export function validateAssetDraft(draft: AssetDraft, ctx: DraftContext): DraftErrors {
  const today = ctx.today ?? TODAY;
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the file.';
  if (!draft.brandId) errors.brandId = 'Choose the brand that owns this asset.';
  /* DAM-005: the type is chosen, never defaulted. */
  if (!draft.kind) errors.kind = 'Choose the asset type.';
  if (draft.expiryDate && draft.expiryDate < today && draft.expiryDate !== ctx.savedExpiry) {
    errors.expiryDate = 'Choose an expiry date from today onwards.';
  }
  /* DAM-005: the rights run from their start to the expiry date. */
  if (draft.rightsStart && draft.expiryDate && draft.rightsStart > draft.expiryDate) {
    errors.rightsStart = 'The rights start date must be on or before the expiry date.';
  }
  if (hasRunningTime(draft.mediaType) && draft.duration.trim() && !/^\d{1,3}:[0-5]\d$/.test(draft.duration.trim())) {
    errors.duration = 'Write the duration as minutes and seconds, for example 0:30.';
  }
  const gtin = packagingGtinProblem(draft);
  if (gtin) errors.gtin = gtin;
  const packSize = packSizeProblem(draft);
  if (packSize) errors.packSize = packSize;
  const barred = draft.channelKinds.filter((kind) => !ctx.channelKinds.includes(kind));
  if (barred.length > 0) errors.channelKinds = `This brand cannot use ${barred.join(', ')}.`;
  for (const id of draft.claimIds) {
    const claim = ctx.claims.find((c) => c.id === id);
    const blocked = claim ? claimBlockMessage(claim, today) : `${id} is not in the claim library.`;
    if (blocked) errors.claimIds = blocked;
  }
  /* N1: text that makes a claim is a claim asset, whatever box is ticked. */
  if (draft.noClaim && draft.claimIds.length === 0) {
    const wording = noClaimBlock({ claimIds: [], noClaim: true, copy: draft.copy }, ctx.claims);
    if (wording) errors.claimIds = wording;
  }
  return errors;
}

/** Packaging artwork needs the pack's GTIN; any type may carry one, and a GTIN given must be valid. */
export function packagingGtinProblem(draft: Pick<AssetDraft, 'kind' | 'gtin'>): string | null {
  if (!draft.gtin.trim()) return isPackagingKind(draft.kind) ? 'Enter the GTIN: packaging artwork carries the pack\'s barcode number.' : null;
  return gtinProblem(draft.gtin);
}

/** Packaging artwork needs its pack size: an amount above zero and its unit, and whole for a count. */
export function packSizeProblem(draft: Pick<AssetDraft, 'kind' | 'packSizeAmount' | 'packSizeUnit'>): string | null {
  const text = draft.packSizeAmount.trim();
  if (!text && !draft.packSizeUnit) return isPackagingKind(draft.kind) ? 'Enter the pack size: packaging artwork states its net content.' : null;
  const amount = Number(text);
  if (!text || !Number.isFinite(amount) || amount <= 0) return 'Enter the pack size as a number above zero, for example 750.';
  if (!draft.packSizeUnit) return 'Choose the pack size unit.';
  if (draft.packSizeUnit === 'count' && !Number.isInteger(amount)) return 'A pack size in count is a whole number.';
  return null;
}

/** The fields a version keeps. */
export type AssetContent = Pick<
  DamAsset,
  'name' | 'shared' | 'markets' | 'channelKinds' | 'claimIds' | 'noClaim' | 'usageRights' | 'expiryDate' | 'personaIds' | 'kind' | 'tags' | 'usageTags' | 'copy'
  | 'rightsHolder' | 'rightsTerritory' | 'rightsStart' | 'duration' | 'aspectRatios' | 'gtin' | 'packSize'
>;

export function contentFromDraft(draft: AssetDraft): AssetContent {
  return {
    name: draft.name.trim(),
    shared: draft.shared,
    markets: draft.markets,
    channelKinds: draft.channelKinds,
    claimIds: draft.claimIds,
    /* A picked claim answers the question, so "no claim" stands only with none picked. */
    noClaim: draft.claimIds.length === 0 && draft.noClaim === true ? true : undefined,
    usageRights: draft.usageRights.trim(),
    expiryDate: draft.expiryDate,
    personaIds: draft.personaIds,
    kind: draft.kind || undefined,
    tags: parseTags(draft.tagText),
    usageTags: draft.usageTags,
    copy: draft.copy.trim(),
    rightsHolder: draft.rightsHolder.trim() || undefined,
    rightsTerritory: draft.rightsTerritory.trim() || undefined,
    rightsStart: draft.rightsStart || undefined,
    /* A still image or document has no running time, whatever the form held before the type changed. */
    duration: hasRunningTime(draft.mediaType) ? draft.duration.trim() || undefined : undefined,
    aspectRatios: hasRunningTime(draft.mediaType) && draft.aspectRatios.length > 0 ? draft.aspectRatios : undefined,
    gtin: normalizeGtin(draft.gtin) || undefined,
    packSize: draft.packSizeAmount.trim() && draft.packSizeUnit
      ? { amount: Number(draft.packSizeAmount.trim()), unit: draft.packSizeUnit }
      : undefined,
  };
}

/** An upload always starts in intake: complete metadata makes it ready, not approved. */
export function assetFromDraft(draft: AssetDraft, actorId: string, on: string = DEMO_NOW_ISO): Omit<DamAsset, 'id'> {
  return {
    ...contentFromDraft(draft),
    brandId: draft.brandId,
    mediaType: draft.mediaType,
    version: 1,
    status: 'Intake',
    uploadedByStakeholderId: actorId,
    uploadedOn: on,
  };
}

/* ------------------------------------------------------------------ */
/* FR-6.3.03 Versioning                                                */
/* ------------------------------------------------------------------ */

export interface AssetVersion {
  /** `${assetId}-V${version}`, so a version id never moves. */
  id: string;
  assetId: string;
  version: number;
  content: AssetContent;
  note: string;
  changedOn: string;
  changedByStakeholderId: string;
  /** Set when this version restored an earlier one. */
  rolledBackFrom?: number;
  /** ISO date. Empty while the version is available. */
  retiredOn: string;
}

const CONTENT_KEYS = [
  'name', 'shared', 'markets', 'channelKinds', 'claimIds', 'noClaim', 'usageRights', 'expiryDate', 'personaIds', 'kind', 'tags',
  'usageTags', 'copy', 'rightsHolder', 'rightsTerritory', 'rightsStart', 'duration', 'aspectRatios', 'gtin', 'packSize',
] as const;

/** Descriptive only. Every other field feeds the rule check or the channel picker, or is a right. */
const FREE_KEYS: readonly string[] = ['kind', 'tags', 'duration', 'aspectRatios'];

export function contentOf(asset: DamAsset): AssetContent {
  return Object.fromEntries(CONTENT_KEYS.map((key) => [key, asset[key]])) as AssetContent;
}

export const versionId = (assetId: string, version: number): string => `${assetId}-V${version}`;

export function versionsOf<T extends Pick<AssetVersion, 'assetId' | 'version'>>(assetId: string, versions: readonly T[]): T[] {
  return versions.filter((v) => v.assetId === assetId).sort((a, b) => b.version - a.version);
}

/* Seed rows leave optional fields out, so absent, blank and empty all read as nothing. */
const blankToNull = (value: unknown): unknown =>
  value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? null : value;

const sameValue = (left: unknown, right: unknown): boolean =>
  JSON.stringify(blankToNull(left)) === JSON.stringify(blankToNull(right));

export function changedKeys(before: AssetContent, after: AssetContent): string[] {
  return CONTENT_KEYS.filter((key) => !sameValue(before[key], after[key]));
}

/**
 * A change to anything the rule check reads reopens approval, or an approved asset
 * could be edited past it. It leaves channel pickers until it is approved again.
 */
export function statusAfterChange(
  status: ManagedAssetStatus,
  next: AssetContent,
  keys: readonly string[],
): ManagedAssetStatus {
  if (status === 'Retired') return status;
  if (missingAssetMetadata(next).length > 0) return 'Intake';
  return keys.some((key) => !FREE_KEYS.includes(key)) ? 'Intake' : status;
}

export interface ChangeResult {
  assetPatch: Partial<DamAsset>;
  version: AssetVersion;
}

interface ChangeInput {
  actorId: string;
  note: string;
  on?: string;
  rolledBackFrom?: number;
}

/** Builds a version from a change. Every asset write goes through here. */
function buildChange(asset: DamAsset, content: AssetContent, input: ChangeInput): ChangeResult {
  const next = asset.version + 1;
  return {
    assetPatch: { ...content, version: next, status: statusAfterChange(asset.status, content, changedKeys(contentOf(asset), content)) },
    version: {
      id: versionId(asset.id, next),
      assetId: asset.id,
      version: next,
      content,
      note: input.note,
      changedOn: input.on ?? DEMO_NOW_ISO,
      changedByStakeholderId: input.actorId,
      rolledBackFrom: input.rolledBackFrom,
      retiredOn: '',
    },
  };
}

/** FR-6.3.03. Each change makes a new version. Saving nothing makes none. */
export function applyChange(asset: DamAsset, content: AssetContent, input: ChangeInput): ChangeResult | null {
  return changedKeys(contentOf(asset), content).length === 0 ? null : buildChange(asset, content, input);
}

export function describeChange(keys: readonly string[]): string {
  return keys.length === 0 ? 'No change' : `Changed ${keys.join(', ')}`;
}

/** The first version of an upload. */
export function firstVersion(assetId: string, asset: Omit<DamAsset, 'id'>, actorId: string): AssetVersion {
  return {
    id: versionId(assetId, 1),
    assetId,
    version: 1,
    content: contentOf({ ...asset, id: assetId }),
    note: 'Uploaded master',
    changedOn: asset.uploadedOn ?? DEMO_NOW_ISO,
    changedByStakeholderId: actorId,
    retiredOn: '',
  };
}

export const versionAvailable = (
  version: Pick<AssetVersion, 'retiredOn'>,
  asset: Pick<ManagedAsset, 'status'>,
): boolean => version.retiredOn === '' && asset.status !== 'Retired';

/** Why this version cannot be restored, or null when it can. */
export function rollbackBlock(asset: DamAsset, target: AssetVersion): string | null {
  if (asset.status === 'Retired') return 'A retired asset cannot change.';
  if (target.retiredOn) return `Version ${target.version} was retired and is no longer available.`;
  return target.version === asset.version ? 'This is already the current version.' : null;
}

/** FR-6.3.03. Restores an old version as a new one. The history is never rewritten. */
export function rollBack(asset: DamAsset, target: AssetVersion, actorId: string, on?: string): ChangeResult {
  return buildChange(asset, target.content, {
    actorId,
    on,
    note: `Rolled back to version ${target.version}`,
    rolledBackFrom: target.version,
  });
}

/** The current version stays until the asset itself is retired. */
export function versionRetireBlock(asset: Pick<ManagedAsset, 'version'>, version: AssetVersion): string | null {
  if (version.retiredOn) return `Version ${version.version} is already retired.`;
  return version.version === asset.version ? 'The current version cannot be retired. Retire the asset instead.' : null;
}

/* ------------------------------------------------------------------ */
/* Approval (FR-4.2.03 inside M6.3)                                    */
/* ------------------------------------------------------------------ */

export type ReviewState = 'In review' | 'Approved' | 'Sent back';

export interface AssetReview {
  id: string;
  assetId: string;
  /** A later change leaves this review behind: it covers this version only. */
  version: number;
  route: AssetRouteKind;
  reason: string;
  conflicts: AssetConflict[];
  state: ReviewState;
  submittedOn: string;
  submittedByStakeholderId: string;
  decidedOn: string;
  /** Empty on a fast track, which no person decides. */
  decidedByStakeholderId: string;
  note: string;
  /** An asset with a claim: the document's two approvers. Legal's decision needs none. */
  signOffs?: SignOff[];
  /**
   * WF-004, ASSET-001. An asset with no claim and no conflict waits on one person: its
   * brand's Brand Manager, chosen when it was submitted. Only that person decides it.
   */
  approverStakeholderId?: string;
}

/** The store puts new rows first, so the first match is the latest. */
export function reviewOfVersion<T extends Pick<AssetReview, 'assetId' | 'version'>>(
  asset: Pick<ManagedAsset, 'id' | 'version'>,
  reviews: readonly T[],
): T | undefined {
  return reviews.find((r) => r.assetId === asset.id && r.version === asset.version);
}

/** What the rule check reads: this record's metadata, plus any M4.2 overlay on the asset. */
export function assetCheckInput(asset: DamAsset, overlay?: AssetClaimsInput): AssetClaimsInput {
  return {
    claimIds: [...new Set([...asset.claimIds, ...(overlay?.claimIds ?? [])])],
    citedRuleIds: overlay?.citedRuleIds ?? [],
    usageTags: [...new Set([...(asset.usageTags ?? []), ...(overlay?.usageTags ?? [])])],
    marketIds: asset.markets,
    personaIds: asset.personaIds,
    productId: overlay?.productId,
    copy: [asset.copy, overlay?.copy].filter(Boolean).join('\n'),
  };
}

/** Why this asset cannot be submitted, or null when it can. */
export function submissionBlock(
  asset: DamAsset,
  reviews: readonly AssetReview[],
  today: string = TODAY,
  /** N1. The library, so claim wording in the text cannot go round the claim route. */
  claims: readonly Claim[] = [],
): string | null {
  if (asset.status !== 'Intake') return 'Only an asset in intake can be submitted.';
  const missing = missingAssetMetadata(asset);
  if (missing.length > 0) return `Held in intake. Missing: ${missing.join(', ')}.`;
  const wording = noClaimBlock(asset, claims);
  if (wording) return wording;
  if (asset.expiryDate < today) return `The expiry date ${fmtDate(asset.expiryDate)} has passed.`;
  const state = reviewOfVersion(asset, reviews)?.state;
  if (state === 'In review') return 'This version is already in full review.';
  return state === 'Sent back' ? 'This version was sent back. Change the asset, then submit the new version.' : null;
}

export interface SubmitResult {
  review: Omit<AssetReview, 'id'>;
  status: ManagedAssetStatus;
  /**
   * XC-001. A review that waits names the request row (the person it waits on is told); one
   * approved with nobody involved names the decision row, and tells no one but the submitter,
   * who acted.
   */
  event: DecisionEvent;
}

/** WF-004. The role that decides a brand's assets with no claim. */
export const BRAND_APPROVER_ROLE: AppRole = TEMPLATE_OWNER_ROLE;

/**
 * WF-004, AGOV-002. The brand's Brand Manager: the one holding the fewest brands besides
 * this one (Silk Hair: Brand Manager, Beauty & Personal Care), so the Head of Brand only
 * where no one-brand Brand Manager holds it. Never the person submitting.
 */
export function brandApproverOf<T extends { id: string; role: string; brandIds: readonly string[] }>(
  brandId: string,
  people: readonly T[],
  exceptId = '',
): T | undefined {
  return narrowestHolder(
    people.filter((p) => p.role === BRAND_APPROVER_ROLE && p.id !== exceptId && p.brandIds.includes(brandId)),
  );
}

export const BRAND_APPROVER_REASON = "No claim: the brand's Brand Manager approves it alone.";
export const BRAND_APPROVER_REFUSAL = "This waits on the brand's Brand Manager it was sent to.";

/**
 * Runs the rule check and takes the route it gives. A conflict or a claim blocks the
 * fast track and keeps the asset out of channels until a person decides it. A clean
 * asset with no claim takes the fast track to one person, the brand's Brand Manager
 * (WF-004), when the caller names one; with nobody to send it to it is approved with
 * no person involved.
 */
export function submitAsset(
  asset: DamAsset,
  input: AssetClaimsInput,
  ctx: AssetCheckContext,
  actorId: string,
  on: string = DEMO_NOW_ISO,
  routing: { brandApproverId?: string } = {},
): SubmitResult {
  const conflicts = checkAsset(asset, input, ctx);
  /* N1: text that makes a claim never takes the no-claim path to the Brand Manager alone. */
  const wording = input.claimIds.length === 0 ? noClaimBlock({ ...asset, copy: input.copy }, ctx.claims) : null;
  if (wording) conflicts.push({ kind: 'Claim wording', message: wording });
  const { route, fastTrackBlocked, reason } = assetRoute(conflicts, input.claimIds);
  const brandApproverId = fastTrackBlocked ? '' : (routing.brandApproverId ?? '');
  const waits = fastTrackBlocked || brandApproverId !== '';
  return {
    event: waits
      ? { notice: ASSET_REQUEST_PREFIX, kind: 'waiting', subjectId: asset.id, actorId, outcome: 'Submitted' }
      : { notice: ASSET_DECISION_PREFIX, kind: 'decided', subjectId: asset.id, actorId, outcome: 'Approved' },
    status: waits ? 'Intake' : 'Approved',
    review: {
      assetId: asset.id,
      version: asset.version,
      route,
      reason: brandApproverId ? BRAND_APPROVER_REASON : reason,
      conflicts,
      state: waits ? 'In review' : 'Approved',
      submittedOn: on,
      submittedByStakeholderId: actorId,
      decidedOn: waits ? '' : on,
      decidedByStakeholderId: '',
      note: '',
      ...(brandApproverId ? { approverStakeholderId: brandApproverId } : {}),
    },
  };
}

/** A reviewer can weigh a conflict, but not approve what could never reach a channel. */
export function reviewApprovalBlock(asset: DamAsset, claims: readonly Claim[], today: string = TODAY): string | null {
  const missing = missingAssetMetadata(asset);
  if (missing.length > 0) return `Held in intake. Missing: ${missing.join(', ')}.`;
  if (asset.expiryDate < today) return `The expiry date ${fmtDate(asset.expiryDate)} has passed.`;
  for (const id of asset.claimIds) {
    const claim = claims.find((c) => c.id === id);
    const blocked = claim ? claimBlockMessage(claim, today) : `${id} is not in the claim library.`;
    if (blocked) return blocked;
  }
  /* R52: a claim holds only where it is valid, so the asset cannot be approved beyond it. */
  /* N1: an asset whose text makes a claim never reaches the Brand Manager alone. */
  return claimMarketBlock(asset, claims) ?? noClaimBlock(asset, claims);
}

export const sendBackError = (note: string): string | undefined =>
  note.trim() ? undefined : 'Say what needs to change.';

export function decideReview(
  decision: Extract<ReviewState, 'Approved' | 'Sent back'>,
  actorId: string,
  note: string,
  on: string = DEMO_NOW_ISO,
): Pick<AssetReview, 'state' | 'decidedOn' | 'decidedByStakeholderId' | 'note'> {
  return { state: decision, decidedOn: on, decidedByStakeholderId: actorId, note: note.trim() };
}

export interface ReviewActor {
  id: string;
  role: AppRole;
}

/**
 * Report R06. Who must sign an asset with a claim: the Creative Lead and the VP of Brand,
 * and, where the rule check found a conflict, the legal reviewer (Claims Counsel) as well,
 * so two signers can never release a claim conflict without the legal step.
 */
export function claimReviewSigners(review: Partial<Pick<AssetReview, 'conflicts'>>): readonly string[] {
  return (review.conflicts?.length ?? 0) > 0 ? [...CLAIM_SIGNERS, FULL_REVIEWER_ROLE] : CLAIM_SIGNERS;
}

/**
 * Who may act on this review. An asset with a claim needs the Creative Lead and the VP of
 * Brand. The legal reviewer may add a further signature to it, but never releases it.
 * A clean asset with no claim waits on the brand's Brand Manager it was sent to (WF-004).
 * An asset with only a conflict goes to the legal reviewer or a Creative Lead.
 */
export function reviewDecisionBlock(
  review: Pick<AssetReview, 'submittedByStakeholderId' | 'signOffs' | 'approverStakeholderId'> & Partial<Pick<AssetReview, 'conflicts'>>,
  asset: Pick<ManagedAsset, 'claimIds'> & { uploadedByStakeholderId?: string },
  actor: ReviewActor,
): string | null {
  /* Report R06: neither the person who submitted it nor the one who uploaded it decides it. */
  if (isOwnDecision(actor.id, review.submittedByStakeholderId, asset.uploadedByStakeholderId)) return OWN_DECISION_REFUSAL;
  if (asset.claimIds.length === 0 && review.approverStakeholderId) {
    return actor.id === review.approverStakeholderId ? null : BRAND_APPROVER_REFUSAL;
  }
  if (asset.claimIds.length > 0) {
    /* Report R06 and N4: one ordered route, Creative Lead, then VP of Brand, then Claims Counsel
       where a conflict puts Counsel on it. Without a conflict Counsel may add a signature but
       never releases the asset. The legal reviewer reads as Claims Counsel, as on the claim route. */
    const route = claimReviewSigners(review);
    const counsel = (text: string | null) => text?.replace(`the ${FULL_REVIEWER_ROLE}`, 'Claims Counsel') ?? null;
    if (actor.role === FULL_REVIEWER_ROLE && !route.includes(FULL_REVIEWER_ROLE)) return counsel(signOffBlock(review.signOffs ?? [], actor, [FULL_REVIEWER_ROLE]));
    return counsel(orderedSignOffBlock(review.signOffs ?? [], actor, route, (r) => (r === FULL_REVIEWER_ROLE ? 'Claims Counsel' : r)));
  }
  return canDecideReview(actor.role) ? null : 'A Creative Lead decides assets for release.';
}

/**
 * DAM-002. Where a review stands once someone has signed: "Signed by Creative Lead,
 * Enterprise Marketing, Oct 31 · waiting on VP of Brand". Null before the first signature.
 */
export function signedLine(review: Pick<AssetReview, 'state' | 'signOffs'> & Partial<Pick<AssetReview, 'conflicts'>>, personName: (id: string) => string): string | null {
  const signOffs = review.signOffs ?? [];
  if (review.state !== 'In review' || signOffs.length === 0) return null;
  const signed = signOffs.map((s) => `${personName(s.stakeholderId)}, ${fmtDateShort(s.on)}`).join('; ');
  const waiting = stillToSign(signOffs, claimReviewSigners(review)).map((role) => (role === FULL_REVIEWER_ROLE ? 'Claims Counsel' : role));
  return waiting.length > 0 ? `Signed by ${signed} · waiting on ${waiting.join(' and ')}` : `Signed by ${signed}`;
}

export type ReviewOutcome =
  | { ok: false; error: string }
  /**
   * `released` means the asset is approved. Otherwise it waits on the second approver.
   * XC-001: `event` names the decision row (uploader and brand owner told) on a release or a
   * send back, and the request row (the next signer told) on a signature that leaves it waiting.
   */
  | { ok: true; patch: Partial<AssetReview>; released: boolean; waitingOn: string[]; event: DecisionEvent };

/** DAM-002. What an approval over a conflict is confirmed on: "with 1 open conflict". */
export const conflictApprovalObject = (conflicts: number): string =>
  `with ${conflicts} open conflict${conflicts === 1 ? '' : 's'}`;

/** DAM-002. "Approve with 1 open conflict?", the question an approval over a conflict asks. */
export const conflictApprovalTitle = (conflicts: number): string => `Approve ${conflictApprovalObject(conflicts)}?`;

/**
 * DAM-002. Approving over an open conflict states why, so the release carries its reason.
 * Null when the review has no conflict or the reason is enough.
 */
export function conflictApprovalProblem(review: Pick<AssetReview, 'conflicts'>, note: string): string | null {
  /* Reviews stored before the conflict check carry no list; they have no open conflict. */
  const open = review.conflicts?.length ?? 0;
  if (open === 0) return null;
  const problem = reasonProblem(note, true);
  return problem ? `${conflictApprovalTitle(open)} State why. ${problem}` : null;
}

/** A claim holds the asset in review until both approvers have signed, whoever else signs. */
export function decideAssetReview(
  review: AssetReview,
  asset: Pick<ManagedAsset, 'claimIds'> & { uploadedByStakeholderId?: string },
  decision: Extract<ReviewState, 'Approved' | 'Sent back'>,
  actor: ReviewActor,
  note: string,
  on: string = DEMO_NOW_ISO,
): ReviewOutcome {
  const blocked = reviewDecisionBlock(review, asset, actor);
  if (blocked) return { ok: false, error: blocked };
  const unexplained = decision === 'Approved' ? conflictApprovalProblem(review, note) : null;
  if (unexplained) return { ok: false, error: unexplained };
  const decided: DecisionEvent = { notice: ASSET_DECISION_PREFIX, kind: 'decided', subjectId: review.assetId, actorId: actor.id, outcome: decision };
  if (decision !== 'Approved' || asset.claimIds.length === 0) {
    return { ok: true, patch: decideReview(decision, actor.id, note, on), released: decision === 'Approved', waitingOn: [], event: decided };
  }
  const signOffs = [...(review.signOffs ?? []), { role: actor.role, stakeholderId: actor.id, on, ...(note.trim() ? { note: note.trim() } : {}) }];
  const signers = claimReviewSigners(review);
  const released = allSigned(signOffs, signers);
  return {
    ok: true,
    patch: released ? { ...decideReview(decision, actor.id, note, on), signOffs } : { signOffs },
    released,
    waitingOn: stillToSign(signOffs, signers),
    event: released ? decided : { notice: ASSET_REQUEST_PREFIX, kind: 'waiting', subjectId: review.assetId, actorId: actor.id, outcome: 'Signed' },
  };
}

/* ------------------------------------------------------------------ */
/* Usage                                                               */
/* ------------------------------------------------------------------ */

export interface AssetUsageLink {
  contentId: string;
  contentTitle: string;
  campaignId?: string;
}

export type UsageIndex = ReadonlyMap<string, readonly AssetUsageLink[]>;

/** An asset is in use where a content version embeds it. */
export function buildUsageIndex(db: Pick<SeedDB, 'contentVersions' | 'contents'>): UsageIndex {
  const index = new Map<string, AssetUsageLink[]>();
  for (const version of db.contentVersions) {
    const content = db.contents.find((c) => c.id === version.contentId);
    if (!content) continue;
    for (const assetId of version.assetIds ?? []) {
      const links = index.get(assetId) ?? [];
      if (!links.some((link) => link.contentId === content.id)) {
        links.push({ contentId: content.id, contentTitle: content.title, campaignId: content.campaignId });
      }
      index.set(assetId, links);
    }
  }
  return index;
}

export function campaignsUsing<T extends Pick<Campaign, 'id'>>(
  assetId: string,
  index: UsageIndex,
  campaigns: readonly T[],
): T[] {
  const ids = new Set((index.get(assetId) ?? []).map((link) => link.campaignId));
  return campaigns.filter((c) => ids.has(c.id));
}

/** A paused campaign can resume, so it counts as live here. */
export function isLiveCampaign(campaign: Pick<Campaign, 'status' | 'endDate'>, today: string = TODAY): boolean {
  return (campaign.status === 'Live' || campaign.status === 'Paused') && campaign.endDate >= today;
}

export function campaignEnded(campaign: Pick<Campaign, 'status' | 'endDate'>, today: string = TODAY): boolean {
  return ['Completed', 'Archived', 'Cancelled'].includes(campaign.status) || campaign.endDate < today;
}

/* ------------------------------------------------------------------ */
/* FR-6.3.05 Retirement                                                */
/* ------------------------------------------------------------------ */

/** R54. 'Rights lapsed': the usage rights (a talent or model release) ended. */
export type RetirementReason = 'Claim expired' | 'Claim withdrawn' | 'Rights lapsed' | 'Campaign ended' | 'Manual';
export type ConfirmationDecision = 'Waiting' | 'Confirmed' | 'Declined';
export type RetirementState = 'Waiting on owner' | 'Retired' | 'Declined';

/** One per live campaign. The asset retires only when every one is confirmed. */
export interface OwnerConfirmation {
  campaignId: string;
  ownerStakeholderId: string;
  decision: ConfirmationDecision;
  decidedOn: string;
  decidedByStakeholderId: string;
}

export interface RetirementRecord {
  id: string;
  assetId: string;
  reason: RetirementReason;
  detail: string;
  state: RetirementState;
  confirmations: OwnerConfirmation[];
  requestedOn: string;
  requestedByStakeholderId: string;
  /** ISO date of the simulated clock, when it produced this record. Empty otherwise. */
  simulatedDate: string;
}

export interface RetirementCandidate {
  assetId: string;
  reason: RetirementReason;
  detail: string;
  liveCampaignIds: string[];
}

export interface RetirementContext {
  claims: readonly Claim[];
  campaignsOf: (assetId: string) => readonly Campaign[];
  records: readonly RetirementRecord[];
}

const openRetirement = (assetId: string, records: readonly RetirementRecord[]): RetirementRecord | undefined =>
  records.find((r) => r.assetId === assetId && r.state === 'Waiting on owner');

function candidateFor(asset: ManagedAsset, ctx: RetirementContext, today: string): RetirementCandidate | null {
  const linked = ctx.campaignsOf(asset.id);
  const liveCampaignIds = linked.filter((c) => isLiveCampaign(c, today)).map((c) => c.id);
  const dead = asset.claimIds
    .map((id) => ctx.claims.find((c) => c.id === id))
    .find((claim) => claim && !isSelectableClaim(claim, today));
  if (dead) {
    return claimStatusOf(dead, today) === 'Withdrawn'
      ? { assetId: asset.id, reason: 'Claim withdrawn', detail: `${dead.id} was withdrawn.`, liveCampaignIds }
      : {
          assetId: asset.id,
          reason: 'Claim expired',
          /* DAM-007: on a simulated later date, a claim still in date on the demo clock is not
             "expired on" a future day: it expires then. */
          detail: dead.expiresOn && dead.expiresOn >= TODAY
            ? `Claim ${dead.id} expires ${fmtDate(dead.expiresOn)}.`
            : `${dead.id} expired on ${fmtDate(dead.expiresOn)}.`,
          liveCampaignIds,
        };
  }
  /* R54: past its rights date (a talent or model release ended) the asset may not run while
     a campaign still uses it. One the register already reads as expired is out of circulation. */
  const ended = linked.length > 0 && linked.every((c) => campaignEnded(c, today));
  if (!ended && asset.status !== 'Expired' && asset.expiryDate && asset.expiryDate < today) {
    const rights = asset.usageRights ? ` (${asset.usageRights})` : '';
    return { assetId: asset.id, reason: 'Rights lapsed', detail: `Usage rights ended on ${fmtDate(asset.expiryDate)}${rights}.`, liveCampaignIds };
  }
  if (!ended) return null;
  const last = [...linked].sort((a, b) => (a.endDate < b.endDate ? 1 : -1))[0];
  return { assetId: asset.id, reason: 'Campaign ended', detail: `${last.id} ended on ${fmtDate(last.endDate)}.`, liveCampaignIds };
}

/**
 * FR-6.3.05. Assets to retire: a claim on them is dead, or every campaign using them
 * has ended. An asset in intake never reached a channel, so it is not one of them.
 */
export function retirementCandidates(
  assets: readonly ManagedAsset[],
  ctx: RetirementContext,
  today: string = TODAY,
): RetirementCandidate[] {
  return assets.flatMap((asset) => {
    if (asset.status === 'Retired' || asset.status === 'Intake' || openRetirement(asset.id, ctx.records)) return [];
    const candidate = candidateFor(asset, ctx, today);
    return candidate ? [candidate] : [];
  });
}

/**
 * Why this asset cannot start retiring, or null when it can. An asset on legal hold
 * (ASSET-009) stays where it is until the Claims Counsel lifts the hold.
 */
export function retireBlock(
  asset: Pick<ManagedAsset, 'id' | 'status'>,
  records: readonly RetirementRecord[],
  legalHold: string | null = null,
): string | null {
  if (asset.status === 'Retired') return 'This asset is already retired.';
  if (legalHold) return legalHold;
  const open = openRetirement(asset.id, records);
  return open ? `This asset is already waiting on a campaign owner (${open.id}).` : null;
}

/** WF-004. A campaign owner has this many days to replace an asset that is retiring. */
export const RETIREMENT_REPLACE_DAYS = 7;

/** The ISO date each campaign owner replaces a retiring asset by. */
export const replaceByOf = (record: Pick<RetirementRecord, 'requestedOn'>): string =>
  new Date(Date.parse(record.requestedOn) + RETIREMENT_REPLACE_DAYS * 86_400_000).toISOString().slice(0, 10);

/**
 * ASSET-003, WF-004 step 6, XC-NOTIF. Each campaign owner a retirement waits on hears
 * which asset is going, where to replace it and by when. An asset an incident holds or
 * held is news to that incident's lead, the Corporate Communications Lead.
 */
export function retirementNotices(
  record: Pick<RetirementRecord, 'id' | 'assetId' | 'confirmations' | 'requestedOn'>,
  assetName: string,
  campaignName: (id: string) => string,
  incidents: readonly Pick<CrisisIncident, 'id' | 'heldAssetIds' | 'leadStakeholderId'>[] = [],
): Notification[] {
  const notice = (id: string, recipientStakeholderId: string, message: string): Notification => ({
    id,
    recipientStakeholderId,
    notifKind: 'assignment',
    subjectEntity: 'Asset',
    subjectId: record.assetId,
    message,
    read: false,
    at: record.requestedOn,
    createdAt: record.requestedOn,
    updatedAt: record.requestedOn,
  });
  const by = fmtDate(replaceByOf(record));
  const owners = record.confirmations.map((c) =>
    notice(
      `NTF-${record.id}-${c.campaignId}`,
      c.ownerStakeholderId,
      `${assetName} is being retired; replace it on ${campaignName(c.campaignId)} by ${by}.`,
    ),
  );
  const leads = incidents
    .filter((i) => (i.heldAssetIds ?? []).includes(record.assetId) && i.leadStakeholderId)
    .map((i) =>
      notice(`NTF-${record.id}-${i.id}`, i.leadStakeholderId as string, `${assetName} is being retired; it is linked to ${i.id}.`),
    );
  return [...owners, ...leads];
}

export interface RetirementInput {
  reason: RetirementReason;
  detail: string;
  actorId: string;
  today?: string;
  simulatedDate?: string;
  on?: string;
}

/**
 * FR-6.3.05. Starts a retirement. With no live campaign the asset retires at once;
 * with one, the record waits and the asset stays as it is until each owner confirms.
 */
export function requestRetirement(
  asset: Pick<ManagedAsset, 'id'>,
  linked: readonly Campaign[],
  input: RetirementInput,
): Omit<RetirementRecord, 'id'> {
  const confirmations = linked
    .filter((c) => isLiveCampaign(c, input.today ?? TODAY))
    .map((c): OwnerConfirmation => ({
      campaignId: c.id,
      ownerStakeholderId: c.ownerStakeholderId,
      decision: 'Waiting',
      decidedOn: '',
      decidedByStakeholderId: '',
    }));
  return {
    assetId: asset.id,
    reason: input.reason,
    detail: input.detail,
    state: confirmations.length > 0 ? 'Waiting on owner' : 'Retired',
    confirmations,
    requestedOn: input.on ?? DEMO_NOW_ISO,
    requestedByStakeholderId: input.actorId,
    simulatedDate: input.simulatedDate ?? '',
  };
}

/** Only the owner decides. The delegate steps in only for an owner locked out of this page. */
export function ownerDecisionBlock(
  confirmation: Pick<OwnerConfirmation, 'ownerStakeholderId' | 'decision'>,
  actor: { id: string; role: AppRole },
  ownerCanOpenPage: boolean,
): string | null {
  if (confirmation.decision !== 'Waiting') return 'This campaign has already answered.';
  if (actor.id === confirmation.ownerStakeholderId) return null;
  if (!ownerCanOpenPage && actor.role === OWNER_DELEGATE_ROLE) return null;
  return 'Only the campaign owner can confirm this retirement.';
}

/** One decline ends the request. The asset retires only on the last confirmation. */
export function applyOwnerDecision(
  record: RetirementRecord,
  campaignId: string,
  decision: Exclude<ConfirmationDecision, 'Waiting'>,
  actorId: string,
  on: string = DEMO_NOW_ISO,
): Pick<RetirementRecord, 'confirmations' | 'state'> {
  const confirmations = record.confirmations.map((c) =>
    c.campaignId === campaignId ? { ...c, decision, decidedOn: on, decidedByStakeholderId: actorId } : c,
  );
  if (confirmations.some((c) => c.decision === 'Declined')) return { confirmations, state: 'Declined' };
  return { confirmations, state: confirmations.every((c) => c.decision === 'Confirmed') ? 'Retired' : 'Waiting on owner' };
}

export interface CampaignAssetWarning {
  assetId: string;
  assetName: string;
  status: ManagedAssetStatus;
}

/**
 * FR-6.3.05. What a campaign should warn about. Exported for the campaign page, which
 * this module does not own. Empty means no warning.
 */
export function campaignAssetWarnings(
  campaignId: string,
  assets: readonly ManagedAsset[],
  index: UsageIndex,
  today: string = TODAY,
): CampaignAssetWarning[] {
  return assets.flatMap((asset) => {
    const status = assetStatusOf(asset, today);
    const linked = (index.get(asset.id) ?? []).some((link) => link.campaignId === campaignId);
    return linked && (status === 'Retired' || status === 'Expired')
      ? [{ assetId: asset.id, assetName: asset.name, status }]
      : [];
  });
}

/** Live content: out, or cleared to go out. A rights hold takes it back to Rework. */
const LIVE_CONTENT: readonly Content['status'][] = ['Approved', 'Published'];

export interface RightsLapsePlan {
  contentPatches: { id: string; patch: Pick<Content, 'status' | 'updatedAt'> }[];
  holds: ClaimHold[];
  notices: Notification[];
}

/**
 * R54. Once an asset's usage rights have ended, every live content item that embeds it is
 * held (back to Rework, "Held: usage rights ended (AST-010)") and its owner is told, so the
 * talent's image stops running while the retirement waits on campaign owners.
 */
export function rightsLapseHolds(
  asset: Pick<ManagedAsset, 'id' | 'name' | 'expiryDate'>,
  usage: UsageIndex,
  contents: readonly Pick<Content, 'id' | 'title' | 'status' | 'currentVersionId' | 'ownerStakeholderId'>[],
  actorId: string,
  at: string = DEMO_NOW_ISO,
): RightsLapsePlan {
  const linked = new Set((usage.get(asset.id) ?? []).map((link) => link.contentId));
  const live = contents.filter((c) => linked.has(c.id) && LIVE_CONTENT.includes(c.status));
  const label = `Held: usage rights ended (${asset.id})`;
  const reason = `${asset.name} (${asset.id}): usage rights ended on ${fmtDate(asset.expiryDate)}.`;
  return {
    contentPatches: live.map((c) => ({ id: c.id, patch: { status: 'Rework', updatedAt: at } })),
    holds: live.map((c) => ({
      id: `HLD-${asset.id}-${c.id}`, claimId: '', subjectEntity: 'Content', subjectId: c.id,
      ...(c.currentVersionId ? { heldVersionId: c.currentVersionId } : {}),
      previousStatus: c.status, heldAt: at, heldByStakeholderId: actorId, reason, label,
    })),
    notices: live
      .filter((c) => c.ownerStakeholderId && c.ownerStakeholderId !== actorId)
      .map((c) => notifyItem({
        id: `NTF-RIGHTS-${asset.id}-${c.id}`,
        to: c.ownerStakeholderId,
        subjectEntity: 'Content',
        subjectId: c.id,
        message: `${reason} ${c.title} (${c.id}) uses it and is held until the asset is replaced.`,
        at,
      })),
  };
}

/** The soonest date after `today` from a list, for the simulated clock. */
export function nextDateAfter(dates: readonly string[], today: string = TODAY): string | undefined {
  return dates.filter((date) => date >= today).sort()[0];
}

/** The day after, because a date only lapses once it has passed. */
export const dayAfter = (date: string): string =>
  new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ */
/* FR-6.3.04 Templates and variants                                    */
/* ------------------------------------------------------------------ */

export const TEXT_FIELDS = [
  { id: 'headline', label: 'Headline' },
  { id: 'body', label: 'Supporting line' },
  { id: 'cta', label: 'Call to action' },
] as const;

export type TextFieldId = (typeof TEXT_FIELDS)[number]['id'];
export type VariantTexts = Partial<Record<TextFieldId, string>>;

export const textFieldLabel = (id: TextFieldId): string => TEXT_FIELDS.find((f) => f.id === id)?.label ?? id;

/** A box on the artwork, in pixels of that size. */
export interface TemplateTextArea {
  field: TextFieldId;
  width: number;
  height: number;
  fontPx: number;
}

export interface TemplateSize {
  id: string;
  label: string;
  width: number;
  height: number;
  channelKind: string;
  areas: TemplateTextArea[];
}

export interface VariantTemplate {
  id: string;
  name: string;
  /** Empty for an enterprise template every brand can use (SC-05). */
  brandId: string;
  ownerScope: OwnerScope;
  ownerStakeholderId: string;
  sizes: TemplateSize[];
}

/** Average glyph width and line height, as shares of the font size. */
export const GLYPH_WIDTH_RATIO = 0.5;
export const LINE_HEIGHT_RATIO = 1.2;

/** How many characters fit: whole characters per line by whole lines. */
export function areaCapacity(area: Pick<TemplateTextArea, 'width' | 'height' | 'fontPx'>): number {
  if (area.fontPx <= 0) return 0;
  const perLine = Math.floor(area.width / (area.fontPx * GLYPH_WIDTH_RATIO));
  const lines = Math.floor(area.height / (area.fontPx * LINE_HEIGHT_RATIO));
  return Math.max(0, perLine) * Math.max(0, lines);
}

export interface TextFit {
  field: TextFieldId;
  length: number;
  capacity: number;
  over: number;
}

/** FR-6.3.04. Overflow from text length and area size alone. `over` above 0 is an overflow. */
export function textFit(text: string, area: TemplateTextArea): TextFit {
  const length = text.trim().length;
  const capacity = areaCapacity(area);
  return { field: area.field, length, capacity, over: Math.max(0, length - capacity) };
}

export function areaFits(areas: readonly TemplateTextArea[], texts: VariantTexts): TextFit[] {
  return areas.map((area) => textFit(texts[area.field] ?? '', area));
}

export const overflowsOf = (fits: readonly TextFit[]): TextFit[] => fits.filter((fit) => fit.over > 0);

export const templatesForBrand = <T extends Pick<VariantTemplate, 'brandId'>>(templates: readonly T[], brandId: string): T[] =>
  templates.filter((t) => t.brandId === '' || t.brandId === brandId);

export function templateFields(template: Pick<VariantTemplate, 'sizes'>): TextFieldId[] {
  const used = new Set(template.sizes.flatMap((size) => size.areas.map((area) => area.field)));
  return TEXT_FIELDS.map((f) => f.id).filter((id) => used.has(id));
}

export type VariantStatus = 'Flagged' | 'Waiting for approval' | 'Approved' | 'Rejected' | 'Retired';

export interface AssetVariant {
  id: string;
  masterAssetId: string;
  masterVersion: number;
  templateId: string;
  sizeLabel: string;
  width: number;
  height: number;
  channelKind: string;
  /** Kept from the template, so a later template edit leaves this variant's fit alone. */
  areas: TemplateTextArea[];
  texts: VariantTexts;
  overflows: TextFit[];
  status: VariantStatus;
  generatedOn: string;
  generatedByStakeholderId: string;
  decidedOn: string;
  decidedByStakeholderId: string;
}

/** A master must be able to reach a channel before anything is made from it. */
export const canGenerateFrom = (master: ManagedAsset, today: string = TODAY): boolean =>
  pickableAssets([master], undefined, today).length > 0;

/**
 * FR-6.3.04. One variant per size. The check runs here, before anything is listed:
 * text that overflows comes out `Flagged`, and flagged variants are not for approval.
 */
export function generateVariants(
  master: Pick<ManagedAsset, 'id' | 'version'>,
  template: VariantTemplate,
  texts: VariantTexts,
  actorId: string,
  on: string = DEMO_NOW_ISO,
): Omit<AssetVariant, 'id'>[] {
  return template.sizes.map((size) => {
    const overflows = overflowsOf(areaFits(size.areas, texts));
    return {
      masterAssetId: master.id,
      masterVersion: master.version,
      templateId: template.id,
      sizeLabel: size.label,
      width: size.width,
      height: size.height,
      channelKind: size.channelKind,
      areas: size.areas,
      texts: Object.fromEntries(size.areas.map((area) => [area.field, (texts[area.field] ?? '').trim()])),
      overflows,
      status: overflows.length > 0 ? 'Flagged' : 'Waiting for approval',
      generatedOn: on,
      generatedByStakeholderId: actorId,
      decidedOn: '',
      decidedByStakeholderId: '',
    };
  });
}

/** Text that now fits releases the variant to the approval list. */
export function refitVariant(variant: Pick<AssetVariant, 'areas'>, texts: VariantTexts): Pick<AssetVariant, 'texts' | 'overflows' | 'status'> {
  const overflows = overflowsOf(areaFits(variant.areas, texts));
  return { texts, overflows, status: overflows.length > 0 ? 'Flagged' : 'Waiting for approval' };
}

export const flaggedVariants = <T extends Pick<AssetVariant, 'status'>>(variants: readonly T[]): T[] =>
  variants.filter((v) => v.status === 'Flagged');

/** The approval list. A flagged variant never reaches it. */
export const listedVariants = <T extends Pick<AssetVariant, 'status'>>(variants: readonly T[]): T[] =>
  variants.filter((v) => v.status !== 'Flagged');

/** Why this variant cannot be decided, or null when it can. */
export function variantDecisionBlock(variant: Pick<AssetVariant, 'status' | 'overflows'>): string | null {
  if (variant.status === 'Flagged' || variant.overflows.length > 0) return 'This variant overflows its text area. Fix the text first.';
  return variant.status === 'Waiting for approval' ? null : `This variant is already ${variant.status.toLowerCase()}.`;
}

export function validateGeneratorDraft(
  masterId: string,
  template: VariantTemplate | undefined,
  texts: VariantTexts,
): DraftErrors {
  const errors: DraftErrors = {};
  if (!masterId) errors.master = 'Choose a master asset.';
  if (!template) {
    errors.template = 'Choose a template.';
    return errors;
  }
  for (const field of templateFields(template)) {
    if (!texts[field]?.trim()) errors[field] = `Enter the ${textFieldLabel(field).toLowerCase()}.`;
  }
  return errors;
}

export interface TemplateDraft {
  name: string;
  brandId: string;
  sizes: TemplateSize[];
}

export const blankArea = (): TemplateTextArea => ({ field: 'headline', width: 0, height: 0, fontPx: 0 });

export function blankSize(id: string, channelKind: string): TemplateSize {
  return { id, label: '', width: 0, height: 0, channelKind, areas: [blankArea()] };
}

function sizeProblem(size: TemplateSize): string | undefined {
  const name = size.label.trim() || 'Each size';
  if (!size.label.trim()) return 'Name each size.';
  if (size.width <= 0 || size.height <= 0) return `${name}: enter a width and a height.`;
  if (size.areas.length === 0) return `${name}: add a text area.`;
  for (const area of size.areas) {
    const label = textFieldLabel(area.field);
    if (area.width <= 0 || area.height <= 0 || area.fontPx <= 0) return `${name}: enter the size and font of ${label}.`;
    if (area.width > size.width || area.height > size.height) return `${name}: ${label} is larger than the artwork.`;
  }
  return undefined;
}

export function validateTemplateDraft(draft: TemplateDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.name.trim()) errors.name = 'Name the template.';
  if (draft.sizes.length === 0) errors.sizes = 'Add at least one size.';
  else errors.sizes = draft.sizes.map(sizeProblem).find(Boolean);
  return errors;
}

export function templateFromDraft(draft: TemplateDraft, ownerStakeholderId: string): Omit<VariantTemplate, 'id'> {
  return {
    name: draft.name.trim(),
    brandId: draft.brandId,
    ownerScope: draft.brandId ? 'Brand' : 'Enterprise',
    ownerStakeholderId,
    sizes: draft.sizes.map((size) => ({ ...size, label: size.label.trim() })),
  };
}

/** Ids for rows written in one tick, which `createIn` alone would give the same id. */
export function nextIds(records: readonly { id: string }[], prefix: string, count: number): string[] {
  const top = records.reduce((max, r) => Math.max(max, Number(r.id.match(/(\d+)$/)?.[1] ?? 0)), 0);
  return Array.from({ length: count }, (_, i) => `${prefix}${String(top + i + 1).padStart(3, '0')}`);
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface DamSeed {
  versions: AssetVersion[];
  reviews: AssetReview[];
  templates: VariantTemplate[];
  variants: AssetVariant[];
  retirements: RetirementRecord[];
}

const isoFromToday = (days: number): string => new Date(Date.parse(TODAY) + days * 86_400_000).toISOString();

const area = (field: TextFieldId, width: number, height: number, fontPx: number): TemplateTextArea =>
  ({ field, width, height, fontPx });

const SOCIAL_SIZES: TemplateSize[] = [
  { id: 'SZ-1', label: 'Square post', width: 1080, height: 1080, channelKind: 'social', areas: [area('headline', 960, 300, 64), area('body', 960, 200, 36), area('cta', 400, 100, 36)] },
  { id: 'SZ-2', label: 'Story', width: 1080, height: 1920, channelKind: 'social', areas: [area('headline', 960, 420, 72), area('body', 960, 300, 40), area('cta', 500, 120, 40)] },
  { id: 'SZ-3', label: 'Link preview', width: 1200, height: 628, channelKind: 'web', areas: [area('headline', 1080, 220, 56), area('cta', 400, 90, 32)] },
];

/* The small unit is the one a claim-length headline does not fit. */
const DISPLAY_SIZES: TemplateSize[] = [
  { id: 'SZ-1', label: 'Half page', width: 300, height: 600, channelKind: 'web', areas: [area('headline', 280, 200, 24), area('body', 280, 120, 14), area('cta', 160, 40, 14)] },
  { id: 'SZ-2', label: 'Billboard', width: 970, height: 250, channelKind: 'web', areas: [area('headline', 900, 120, 36), area('body', 900, 60, 18), area('cta', 240, 44, 18)] },
  { id: 'SZ-3', label: 'Medium rectangle', width: 300, height: 250, channelKind: 'web', areas: [area('headline', 280, 70, 20), area('body', 280, 44, 12), area('cta', 120, 30, 12)] },
];

const DOCUMENT_SIZES: TemplateSize[] = [
  { id: 'SZ-1', label: 'White paper cover', width: 2480, height: 3508, channelKind: 'web', areas: [area('headline', 2100, 900, 150), area('body', 2100, 500, 72)] },
  { id: 'SZ-2', label: 'Deck title slide', width: 1920, height: 1080, channelKind: 'webinar', areas: [area('headline', 1600, 360, 80), area('body', 1600, 180, 40)] },
  { id: 'SZ-3', label: 'Proposal cover', width: 2480, height: 3508, channelKind: 'abm', areas: [area('headline', 2100, 700, 130), area('body', 2100, 400, 64)] },
];

/* DAM-005. Meridian has no business brand to put a document cover on; its third template is the
   point-of-sale set, in print pixels at 300 dpi (100 x 150 mm, 80 mm round). */
const POS_SIZES: TemplateSize[] = [
  { id: 'SZ-1', label: 'Shelf talker 100 x 150 mm', width: 1181, height: 1772, channelKind: 'print', areas: [area('headline', 1000, 500, 110), area('body', 1000, 400, 60)] },
  { id: 'SZ-2', label: 'Wobbler 80 mm round', width: 945, height: 945, channelKind: 'print', areas: [area('headline', 700, 300, 90), area('cta', 500, 120, 60)] },
];

const stakeholderFor = (db: SeedDB, role: AppRole) => db.stakeholders.find((s) => s.role === role);

function buildTemplates(db: SeedDB, edb: EnterpriseDB, pack?: DemoPackId): VariantTemplate[] {
  const owner = stakeholderFor(db, TEMPLATE_OWNER_ROLE) ?? db.stakeholders[0];
  const modelOf = (id: string) => businessModelOf(id, edb);
  const held = db.brands.filter((b) => owner.brandIds.includes(b.id));
  const brandFor = (model: BusinessModel) =>
    held.find((b) => modelOf(b.id) === model) ??
    db.brands.find((b) => modelOf(b.id) === model) ??
    db.brands.find((b) => modelOf(b.id) === 'mixed') ??
    db.brands[0];
  const consumer = brandFor('B2C');
  const business = brandFor('B2B');
  return [
    { id: 'TPL-001', name: 'Corporate social set', brandId: '', ownerScope: 'Enterprise', ownerStakeholderId: owner.id, sizes: SOCIAL_SIZES },
    { id: 'TPL-002', name: `${consumer.name} display ads`, brandId: consumer.id, ownerScope: 'Brand', ownerStakeholderId: owner.id, sizes: DISPLAY_SIZES },
    pack === 'cpg'
      ? { id: 'TPL-003', name: `${business.name} point-of-sale set`, brandId: business.id, ownerScope: 'Brand', ownerStakeholderId: owner.id, sizes: POS_SIZES }
      : { id: 'TPL-003', name: `${business.name} document covers`, brandId: business.id, ownerScope: 'Brand', ownerStakeholderId: owner.id, sizes: DOCUMENT_SIZES },
  ];
}

function seedVersion(asset: ManagedAsset, version: number, actorId: string, oldClaim?: string): AssetVersion {
  const content = contentOf(asset);
  const current = version === asset.version;
  const older: AssetContent = {
    ...content,
    usageRights: version === 1 ? 'Owned channels only' : content.usageRights,
    markets: content.markets.slice(0, Math.max(1, content.markets.length - 1)),
    claimIds: version === 1 && oldClaim ? [oldClaim] : content.claimIds,
  };
  const heldNote = asset.expiryDate === '' ? 'Rights renewal pending, expiry date cleared' : 'Metadata updated';
  return {
    id: versionId(asset.id, version),
    assetId: asset.id,
    version,
    content: current ? content : older,
    note: version === 1 ? 'Uploaded master' : current ? heldNote : 'Extended to more markets',
    changedOn: isoFromToday((version - asset.version - 1) * 30),
    changedByStakeholderId: actorId,
    retiredOn: '',
  };
}

/** One old version cites the expired claim, so a rollback meets the claim block. */
function buildVersions(assets: readonly ManagedAsset[], db: SeedDB, expired: Claim | undefined): AssetVersion[] {
  const actorId = (stakeholderFor(db, DAM_MANAGER_ROLE) ?? db.stakeholders[0]).id;
  const candidates = assets.filter((a) => a.version >= 2 && a.brandId === expired?.brandId);
  const citing = candidates.find((a) => a.status === 'Approved') ?? candidates[0];
  return assets.flatMap((asset) =>
    Array.from({ length: asset.version }, (_, i) =>
      seedVersion(asset, i + 1, actorId, asset.id === citing?.id ? expired?.id : undefined),
    ),
  );
}

function buildReviews(assets: readonly ManagedAsset[], db: SeedDB, ctx: AssetCheckContext): AssetReview[] {
  const designerId = (stakeholderFor(db, DAM_MANAGER_ROLE) ?? db.stakeholders[0]).id;
  const reviewerId = (stakeholderFor(db, FULL_REVIEWER_ROLE) ?? db.stakeholders[0]).id;
  const approved = assets.filter((a) => a.status === 'Approved');
  const submitted = (asset: ManagedAsset, on: string) => submitAsset(asset, assetCheckInput(asset), ctx, designerId, on).review;
  const conflicted = approved.find((a) => checkAsset(a, assetCheckInput(a), ctx).length > 0);
  const clean = approved.find((a) => checkAsset(a, assetCheckInput(a), ctx).length === 0);
  const rows: AssetReview[] = [];
  /* An asset with a claim goes to full review even with no conflict. */
  if (clean) {
    const made = submitted(clean, isoFromToday(-21));
    const decided = made.state === 'In review' ? decideReview('Approved', reviewerId, 'Claim and proof checked.', isoFromToday(-20)) : {};
    rows.push({ ...made, ...decided, id: 'REV-001' });
  }
  if (conflicted) {
    rows.push({
      ...submitted(conflicted, isoFromToday(-14)),
      ...decideReview('Approved', reviewerId, 'Scope noted. Approved for the markets and personas the claim covers.', isoFromToday(-12)),
      id: 'REV-002',
    });
  }
  /* ASSET-006: an asset the library rejected was sent back on this route, so its
     current version carries that decision and reads "Sent back" on both pages. */
  const libraryStatus = (id: string) => db.assets.find((a) => a.id === id)?.status;
  for (const sent of assets.filter((a) => a.status === 'Intake' && libraryStatus(a.id) === 'Rejected')) {
    rows.push({
      ...submitted(sent, isoFromToday(-30)),
      ...decideReview('Sent back', reviewerId, 'Sent back before release: fix what the review found, then submit the new version.', isoFromToday(-29)),
      id: nextIds(rows, 'REV-', 1)[0],
    });
  }
  return rows;
}

function buildVariants(
  templates: readonly VariantTemplate[],
  assets: readonly ManagedAsset[],
  claims: readonly Claim[],
  db: SeedDB,
): AssetVariant[] {
  const template = templates[1];
  const master = pickableAssets(assets, template.brandId).find((a) => a.brandId === template.brandId);
  if (!master) return [];
  const actorId = (stakeholderFor(db, CREATIVE_OPS_ROLE) ?? db.stakeholders[0]).id;
  const headline = claims.find((c) => c.brandId === template.brandId && isSelectableClaim(c))?.wording ?? template.name;
  const texts: VariantTexts = { headline, body: 'See the independent results for yourself.', cta: 'Find out more' };
  const made = generateVariants(master, template, texts, actorId, isoFromToday(-3));
  const ids = nextIds([], 'VAR-', made.length);
  const firstListed = made.findIndex((v) => v.status === 'Waiting for approval');
  const approverId = template.ownerStakeholderId;
  return made.map((variant, index): AssetVariant => ({
    ...variant,
    id: ids[index],
    ...(index === firstListed
      ? { status: 'Approved', decidedOn: isoFromToday(-1), decidedByStakeholderId: approverId }
      : {}),
  }));
}

/** One retirement waiting on a campaign owner the DAM manager can see. */
function buildRetirements(assets: readonly ManagedAsset[], db: SeedDB): RetirementRecord[] {
  const manager = stakeholderFor(db, DAM_MANAGER_ROLE) ?? db.stakeholders[0];
  const index = buildUsageIndex(db);
  const roleOf = (id: string) => db.stakeholders.find((s) => s.id === id)?.role;
  const liveOf = (assetId: string) => campaignsUsing(assetId, index, db.campaigns).filter((c) => isLiveCampaign(c));
  const asset = assets.find(
    (a) =>
      a.status === 'Approved' &&
      manager.brandIds.includes(a.brandId) &&
      liveOf(a.id).length > 0 &&
      liveOf(a.id).every((c) => roleOf(c.ownerStakeholderId) === CREATIVE_OPS_ROLE),
  );
  if (!asset) return [];
  const made = requestRetirement(asset, liveOf(asset.id), {
    reason: 'Manual',
    detail: 'Replaced by a newer master.',
    actorId: manager.id,
    on: isoFromToday(-2),
  });
  return [{ ...made, id: 'RET-001' }];
}

const cache = new Map<DemoPackId, DamSeed>();

export function getDamSeed(pack: DemoPackId = activeDemoPackId()): DamSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const market = getBrandMarketSeed(pack);
  const { assets } = getChannelCreativeSeed(pack);
  const expired = market.claims.find((c) => c.status === 'Expired');
  const templates = buildTemplates(db, getEnterpriseDB(pack), pack);
  const built: DamSeed = {
    versions: buildVersions(assets, db, expired),
    reviews: buildReviews(assets, db, { rules: market.rules, claims: market.claims }),
    templates,
    variants: buildVariants(templates, assets, market.claims, db),
    retirements: buildRetirements(assets, db),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the module's own records. Empty means healthy. */
export function assertDamLinks(seed: DamSeed, db: SeedDB, assets: readonly ManagedAsset[]): string[] {
  const problems: string[] = [];
  const asset = (id: string) => assets.some((a) => a.id === id);
  const person = (id: string) => db.stakeholders.some((s) => s.id === id);
  for (const v of seed.versions) {
    if (!asset(v.assetId)) problems.push(`${v.id} -> asset`);
    if (!person(v.changedByStakeholderId)) problems.push(`${v.id} -> stakeholder`);
  }
  for (const r of seed.reviews) if (!asset(r.assetId)) problems.push(`${r.id} -> asset`);
  for (const t of seed.templates) {
    if (t.brandId && !db.brands.some((b) => b.id === t.brandId)) problems.push(`${t.id} -> brand`);
    if (!person(t.ownerStakeholderId)) problems.push(`${t.id} -> owner`);
  }
  for (const v of seed.variants) {
    if (!asset(v.masterAssetId)) problems.push(`${v.id} -> master`);
    if (!seed.templates.some((t) => t.id === v.templateId)) problems.push(`${v.id} -> template`);
  }
  for (const r of seed.retirements) {
    if (!asset(r.assetId)) problems.push(`${r.id} -> asset`);
    for (const c of r.confirmations) {
      if (!db.campaigns.some((x) => x.id === c.campaignId)) problems.push(`${r.id} -> campaign`);
      if (!person(c.ownerStakeholderId)) problems.push(`${r.id} -> owner`);
    }
  }
  return problems;
}
