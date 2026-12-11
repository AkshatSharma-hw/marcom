/**
 * The channel and creative layer's shared records: the channel register (M5.1),
 * managed assets (M6.3) and content entries (M6.2).
 *
 * Journeys pick a channel and an asset for each step, briefs and tests end in an
 * asset, and localisation works on entries, so these three collections are read
 * across wave 5. One seed here keeps those links real on every pack.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a channel with no PESO class, which cannot be used in a plan (FR-5.1.01)
 *   - an asset with no expiry date, held in intake (FR-6.3.01)
 *   - an expired asset, hidden from channel pickers (FR-6.3.02)
 *   - a draft entry, which cannot be scheduled (FR-6.2.03)
 */

import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { ContentStatus, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { getBrandMarketSeed, isSelectableClaim } from './brandMarket';
import { channelAppliesTo, getEnterpriseDB } from './index';
import { stableFraction } from './strategy';
import { WEB_ENTRY_COPY } from './webCopy';
import type { BusinessModel, ChannelProfile, EnterpriseDB, PesoClass } from './types';

/** Fixed so a module can read another module's live records. */
export const CREATIVE_COLLECTIONS = {
  channels: 'channels.register',
  assets: 'dam.assets',
  entries: 'dxp.entries',
} as const;

/** FR-5.1.01. The channel profile, with an owner and a PESO class that may be missing. */
export interface ChannelRegisterEntry extends Omit<ChannelProfile, 'peso'> {
  peso: PesoClass | '';
  ownerStakeholderId: string;
}

/** FR-5.1.01. A channel without a PESO class cannot be used in a plan. */
export function canUseInPlan(channel: Pick<ChannelRegisterEntry, 'peso'>): boolean {
  return channel.peso !== '';
}

/** SC-09 with FR-5.1.01: what a brand may pick for a plan or a journey step. */
export function selectableChannels(
  channels: readonly ChannelRegisterEntry[],
  model: BusinessModel,
): ChannelRegisterEntry[] {
  return channels.filter(
    (channel) => canUseInPlan(channel) && channelAppliesTo(channel as ChannelProfile, model),
  );
}

/** R48. 'Held': a claim it lists was withdrawn, so no channel picker offers it until it is approved again. */
export type ManagedAssetStatus = 'Intake' | 'Approved' | 'Held' | 'Expired' | 'Retired';

/** M6.3. Extends a seed Asset with the metadata FR-6.3.01 requires. `id` is the asset id. */
export interface ManagedAsset {
  id: string;
  name: string;
  brandId: string;
  /** SC-04: a corporate asset is visible to every brand. */
  shared: boolean;
  /** Region ids */
  markets: string[];
  channelKinds: string[];
  claimIds: string[];
  /**
   * WF-004. The uploader said the asset makes no claim, so an empty claim list is an
   * answer rather than a gap. Such an asset goes to its brand's Brand Manager alone.
   */
  noClaim?: boolean;
  /**
   * DAM-008. A point-of-sale or store-display piece: shelf and in-store material, or a
   * master that in-store material is cut from. A POS asset type implies it.
   */
  storeDisplay?: boolean;
  usageRights: string;
  /** ISO date. Empty holds the asset in intake. */
  expiryDate: string;
  personaIds: string[];
  version: number;
  status: ManagedAssetStatus;
}

/** FR-6.3.01. What is still missing before an asset can leave intake. */
export function missingAssetMetadata(
  asset: Pick<ManagedAsset, 'markets' | 'channelKinds' | 'claimIds' | 'noClaim' | 'usageRights' | 'expiryDate'>,
): string[] {
  const missing: string[] = [];
  if (asset.markets.length === 0) missing.push('market');
  if (asset.channelKinds.length === 0) missing.push('channel');
  if (asset.claimIds.length === 0 && !asset.noClaim) missing.push('claim ID');
  if (asset.usageRights.trim() === '') missing.push('usage rights');
  if (asset.expiryDate === '') missing.push('expiry date');
  return missing;
}

/**
 * FR-6.3.02 and FR-6.3.05. What a channel picker may offer. Only approved, in-date
 * assets: intake, expired and retired ones never reach a channel, and an asset past
 * its date is out even if nobody has updated its status yet.
 */
export function pickableAssets(
  assets: readonly ManagedAsset[],
  brandId?: string,
  today: string = TODAY,
): ManagedAsset[] {
  return assets.filter(
    (asset) =>
      asset.status === 'Approved' &&
      asset.expiryDate >= today &&
      (brandId === undefined || asset.shared || asset.brandId === brandId),
  );
}

export const ENTRY_STATES = ['Draft', 'In review', 'Approved', 'Scheduled', 'Published', 'Archived'] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

/** M6.2. A content entry in the headless model. `id` is the seed Content id. */
export interface ContentEntry {
  id: string;
  /** Content type id in src/data/enterprise/dxp.ts. */
  typeId: string;
  title: string;
  brandId: string;
  /** BCP-47 tag of the source language. */
  locale: string;
  state: EntryState;
  fields: Record<string, string>;
  personaIds: string[];
  /** ISO date of the last publish; empty until then. */
  publishedOn: string;
}

export interface ChannelCreativeSeed {
  channels: ChannelRegisterEntry[];
  assets: ManagedAsset[];
  entries: ContentEntry[];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

function buildChannels(db: SeedDB, edb: EnterpriseDB): ChannelRegisterEntry[] {
  const owner = db.stakeholders.find((s) => s.role === 'Campaign Manager')?.id ?? db.stakeholders[0].id;
  const fromProfiles = edb.channelProfiles.map(
    (profile): ChannelRegisterEntry => ({ ...profile, ownerStakeholderId: owner }),
  );
  return [
    ...fromProfiles,
    {
      id: 'CHP-020',
      name: 'Partner marketplace',
      kind: 'partner',
      /* Unclassified, so FR-5.1.01's block has a case. */
      peso: '',
      applies: 'both',
      status: 'Planned',
      ownerStakeholderId: owner,
    },
  ];
}

function isoFromToday(days: number): string {
  return new Date(Date.parse(TODAY) + days * 86_400_000).toISOString().slice(0, 10);
}

const CHANNEL_SETS = [['social', 'web'], ['email'], ['web', 'press'], ['social']];

/**
 * ASSET-006. The register state an asset library status stands for. The library's
 * authored status is the seed's word for where an asset is, so the register starts
 * from it rather than calling every asset approved: an upload not yet cataloged,
 * a cataloged asset waiting to be submitted and one sent back are all still in
 * intake, and past its rights expiry an asset is expired whatever it says.
 */
export function registerStatusOfLibrary(status: string, expiryDate: string, today: string = TODAY): ManagedAssetStatus {
  if (/archiv|retire/i.test(status)) return 'Retired';
  if (status === 'Expired' || (expiryDate !== '' && expiryDate < today)) return 'Expired';
  return status === 'Approved' || status === 'In Use' ? 'Approved' : 'Intake';
}

/** The register record for one library asset, with the metadata FR-6.3.01 requires. */
function managedAssetOf(
  asset: SeedDB['assets'][number],
  index: number,
  db: SeedDB,
  claims: readonly { id: string; brandId: string; markets?: readonly string[] }[],
): ManagedAsset {
  const regions = db.regions.map((r) => r.id);
  const brandClaim = claims.find((c) => c.brandId === asset.brandId) ?? claims[0];
  const expiry = asset.rightsExpiry ?? isoFromToday(120 + Math.floor(stableFraction(asset.id) * 300));
  /* R52: an asset carrying a claim runs only where the claim is valid (AST-015 cites CLM-006,
     valid in India and the United Kingdom, so it is not set for the US or Brazil). */
  const wanted = index % 2 === 0 ? regions : regions.slice(0, 1);
  const covered = brandClaim?.markets ? wanted.filter((m) => brandClaim.markets?.includes(m)) : wanted;
  return {
    id: asset.id,
    name: asset.filename,
    brandId: asset.brandId,
    shared: index % 9 === 8,
    markets: covered.length > 0 ? covered : (brandClaim?.markets?.slice(0, 1) ?? wanted),
    channelKinds: CHANNEL_SETS[index % CHANNEL_SETS.length],
    claimIds: brandClaim ? [brandClaim.id] : [],
    /* An upload not yet cataloged has no usage rights recorded, so it is held in intake. */
    usageRights: asset.status === 'Uploaded' ? '' : index % 3 === 0 ? 'Worldwide, all media' : 'Paid and owned digital',
    expiryDate: expiry,
    personaIds: db.customerPersonas.slice(index % 2, (index % 2) + 1).map((p) => p.id),
    version: 1 + (index % 3),
    status: registerStatusOfLibrary(asset.status, expiry),
  };
}

/**
 * DAM-007. Meridian's register facts the generated defaults get wrong: only the corporate
 * letterhead is shared across brands (a brand's refill render is not), the pack shots run
 * on social and retail media, and the salon film's rights are its talent release.
 * AST-009 keeps its flag: the legal hold already confines it to Hearth Tea and the war room.
 */
type PackFacts = Partial<ManagedAsset> & {
  kind?: string;
  /** Packaging artwork: the GTIN on the pack and its net content (see `DamAsset`). */
  gtin?: string;
  packSize?: { amount: number; unit: 'ml' | 'L' | 'g' | 'kg' | 'count' };
};

const MERIDIAN_ASSET_FACTS: Readonly<Record<string, PackFacts>> = {
  /* Packaging artwork carries the pack's GTIN and size, from the SKUs in packProfiles.ts:
     India on GS1 India's 890 prefix, the UK on 501, the US club pack as a UPC-A. */
  'AST-002': { kind: 'Pack shot', channelKinds: ['social', 'retail-media'], gtin: '8901234500750', packSize: { amount: 750, unit: 'ml' } },
  'AST-003': { kind: 'Pack shot', gtin: '8901234501306', packSize: { amount: 30, unit: 'ml' } },
  'AST-005': { kind: 'Pack shot', gtin: '036123450125', packSize: { amount: 12, unit: 'count' } },
  'AST-007': { kind: 'Pack shot', gtin: '5012345600109', packSize: { amount: 1, unit: 'L' } },
  'AST-013': { kind: 'Pack shot', gtin: '8901234503508', packSize: { amount: 50, unit: 'g' } },
  /* DAM-008: the pack shots the shelf talker (CNT-024) and the in-store announcement (CNT-022) carry. */
  'AST-014': { storeDisplay: true, kind: 'Pack shot', gtin: '5012345600505', packSize: { amount: 500, unit: 'ml' } },
  'AST-015': { storeDisplay: true, kind: 'Pack shot', gtin: '8901234504154', packSize: { amount: 1.5, unit: 'L' } },
  'AST-010': { channelKinds: ['social'], usageRights: 'Paid social and salon screens, India, until Dec 15, 2026 (talent release)' },
  'AST-011': { kind: 'Pack shot', channelKinds: ['social', 'retail-media'], gtin: '8901234502020', packSize: { amount: 250, unit: 'ml' } },
  'AST-018': { shared: false, kind: 'Pack shot', gtin: '5012345600512', packSize: { amount: 500, unit: 'ml' } },
  /* Photography and print that is not a pack: the generated default read some of these as pack shots. */
  'AST-004': { kind: 'Social asset' },
  'AST-006': { kind: 'Social asset' },
  'AST-008': { kind: 'Social asset' },
  'AST-017': { kind: 'Ad' },
  'AST-020': { shared: true, kind: 'Ad' },
};

/**
 * ASSET-007. The company's own assets, which no brand owns: the seed files them under a
 * brand (AST-020 under Hearth Tea), but they read as the company's, "Meridian, corporate".
 */
const CORPORATE_ASSETS: Partial<Record<DemoPackId, { company: string; assetIds: readonly string[] }>> = {
  cpg: { company: 'Meridian', assetIds: ['AST-020'] },
};

/** ASSET-007. "Meridian, corporate" for a company asset, else null and the brand's name is shown. */
export function corporateAssetLabel(assetId: string, pack: DemoPackId = activeDemoPackId()): string | null {
  const corporate = CORPORATE_ASSETS[pack];
  return corporate?.assetIds.includes(assetId) ? `${corporate.company}, corporate` : null;
}

function packFacts(asset: ManagedAsset, pack: DemoPackId): ManagedAsset {
  return pack === 'cpg' && MERIDIAN_ASSET_FACTS[asset.id] ? { ...asset, ...MERIDIAN_ASSET_FACTS[asset.id] } : asset;
}

function buildAssets(db: SeedDB, pack: DemoPackId): ManagedAsset[] {
  const claims = getBrandMarketSeed(pack).claims.filter((c) => isSelectableClaim(c));
  return db.assets.map((asset, index) => packFacts(managedAssetOf(asset, index, db, claims), pack));
}

/**
 * The register record of a library asset the register has no row for yet: a row
 * written before the register was shared, or one a test stores directly. It is
 * built the way the seed builds every asset, so it reads the same on both pages.
 */
export function registerRecordOfLibraryAsset(
  asset: SeedDB['assets'][number],
  pack: DemoPackId = activeDemoPackId(),
): ManagedAsset {
  const db = getPackDB(pack);
  const claims = getBrandMarketSeed(pack).claims.filter((c) => isSelectableClaim(c));
  return packFacts(managedAssetOf(asset, Math.max(0, db.assets.findIndex((a) => a.id === asset.id)), db, claims), pack);
}

/**
 * Holds the second asset in intake for want of an expiry date, on any pack, and
 * expires the third where the pack has no expired asset of its own. ASSET-006: the
 * library reads this register, so an asset the seed already expires (Meridian's
 * Brazil portrait) is the expired case rather than an approved asset made expired.
 */
function withDemoStates(assets: ManagedAsset[]): ManagedAsset[] {
  const expireThird = !assets.some((a) => a.status === 'Expired');
  return assets.map((asset, index) => {
    if (index === 1) return { ...asset, expiryDate: '', status: 'Intake' };
    if (index === 2 && expireThird) return { ...asset, expiryDate: isoFromToday(-20), status: 'Expired' };
    return asset;
  });
}

const ENTRY_STATE_OF: Partial<Record<ContentStatus, EntryState>> = {
  Draft: 'Draft',
  'In Review': 'In review',
  Rework: 'Draft',
  Approved: 'Approved',
  Published: 'Published',
  Retired: 'Archived',
  Archived: 'Archived',
};

/** DXP-006: a persona that names the brands it serves is picked only for them. */
function entryPersonaIds(db: SeedDB, brandId: string, index: number): string[] {
  const serving = db.customerPersonas.filter((p) => p.servesBrandIds?.includes(brandId));
  if (serving.length > 0) return [serving[index % serving.length].id];
  return db.customerPersonas.slice(index % 3, (index % 3) + 1).map((p) => p.id);
}

function buildEntries(db: SeedDB, pack: DemoPackId): ContentEntry[] {
  const copyOf = WEB_ENTRY_COPY[pack] ?? {};
  return db.contents.slice(0, 14).map((content, index): ContentEntry => {
    /* DXP-005: real copy where the company has it, else the generated text. */
    const copy = copyOf[content.id];
    const state = copy?.state ?? ENTRY_STATE_OF[content.status] ?? 'Draft';
    return {
      id: content.id,
      typeId: `CTY-${content.contentType}`,
      title: content.title,
      brandId: content.brandId,
      locale: 'en-GB',
      state,
      fields: {
        title: content.title,
        summary: copy?.summary ?? `${content.title}: the short version for listings and search.`,
        body: copy?.body ?? `${content.title}. Full copy for this entry.`,
        ...(copy?.subject ? { subject: copy.subject } : {}),
      },
      personaIds: entryPersonaIds(db, content.brandId, index),
      publishedOn: state === 'Published' ? isoFromToday(-(7 + index * 3)) : '',
    };
  });
}

const cache = new Map<DemoPackId, ChannelCreativeSeed>();

export function getChannelCreativeSeed(pack: DemoPackId = activeDemoPackId()): ChannelCreativeSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const built: ChannelCreativeSeed = {
    channels: buildChannels(db, getEnterpriseDB(pack)),
    assets: withDemoStates(buildAssets(db, pack)),
    entries: buildEntries(db, pack),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the channel and creative layer. Empty means healthy. */
export function assertChannelCreativeLinks(seed: ChannelCreativeSeed, db: SeedDB, claimIds: string[]): string[] {
  const problems: string[] = [];
  const has = <T extends { id: string }>(rows: T[], id: string): boolean => rows.some((row) => row.id === id);
  for (const channel of seed.channels) {
    if (!has(db.stakeholders, channel.ownerStakeholderId)) problems.push(`${channel.id} -> owner`);
  }
  for (const asset of seed.assets) {
    if (!has(db.assets, asset.id)) problems.push(`${asset.id} -> asset`);
    if (!has(db.brands, asset.brandId)) problems.push(`${asset.id} -> brand`);
    for (const id of asset.claimIds) if (!claimIds.includes(id)) problems.push(`${asset.id} -> claim ${id}`);
  }
  for (const entry of seed.entries) {
    if (!has(db.contents, entry.id)) problems.push(`${entry.id} -> content`);
    if (!has(db.brands, entry.brandId)) problems.push(`${entry.id} -> brand`);
  }
  return problems;
}
