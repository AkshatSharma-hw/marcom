/**
 * M6.3 Digital Asset Management and Creative Automation. Each acceptance check is
 * proven on the pure rules, the seeding on all four packs, and every block again
 * through the mounted page.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed, type Claim } from '@/data/enterprise/brandMarket';
import {
  CREATIVE_COLLECTIONS, getChannelCreativeSeed, missingAssetMetadata, pickableAssets, type ManagedAsset,
} from '@/data/enterprise/channelCreative';
import {
  ASSET_KINDS, DAM_COLLECTIONS, DAM_MANAGER_ROLE, BLANK_LIBRARY_FILTERS, CREATIVE_OPS_ROLE, DESIGNER_ROLES,
  FULL_REVIEWER_ROLE, TEMPLATE_OWNER_ROLE, applyChange, applyOwnerDecision, areaCapacity, areaFits, assertDamLinks,
  assetCheckInput, assetFromDraft, assetInDamScope, assetKindsFor, assetStage, assetStatusOf, blankSize, buildUsageIndex,
  campaignAssetWarnings, campaignEnded, campaignsUsing, canApproveVariant, canEditAsset, canEditTemplate, canGenerateFrom,
  canRetireAsset, canShareAsset, changedKeys, contentOf, dayAfter, decideAssetReview, decideReview, defaultAssetKind, emptyAssetDraft, filterLibrary,
  firstVersion, flaggedVariants, generateVariants, getDamSeed, isLiveCampaign, libraryFor, listedVariants, matchesExpiry,
  nextDateAfter, nextIds, ownerDecisionBlock, parseTags, pickerExclusionReason, pickerPreview, refitVariant,
  requestRetirement, retireBlock, retirementCandidates, reviewApprovalBlock, reviewDecisionBlock, reviewOfVersion, rollBack, rollbackBlock,
  seesLapsedAssets, sendBackError, statusAfterChange, submissionBlock, submitAsset, templateFields, templateFromDraft,
  templatesForBrand, textFit, validateAssetDraft, validateGeneratorDraft, validateTemplateDraft, variantDecisionBlock,
  versionAvailable, versionRetireBlock, versionsOf, viewOfAsset, visibleToActor,
  type AssetDraft, type AssetReview, type AssetVariant, type AssetVersion, type DamAsset, type OwnerConfirmation,
  type RetirementRecord, type VariantTemplate,
} from '@/data/enterprise/dam';
import { routablePeople } from '@/data/enterprise/access';
import { claimBlockMessage, pickClaim } from '@/data/enterprise/guardrails';
import { narrowestHolder } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Campaign, Stakeholder } from '@/data/types';
import { fmtDate } from '@/lib/format';
import { RoleProvider, canReachPath, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import DamPage from '@/pages/DamPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

/* Whole-page flows run many times slower when every core is busy. */
vi.setConfig({ testTimeout: 60_000 });

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const asset = (patch: Partial<DamAsset> = {}): DamAsset => ({
  id: 'AST-900',
  name: 'master.png',
  brandId: 'BRD-1',
  shared: false,
  markets: ['REG-A'],
  channelKinds: ['social'],
  claimIds: ['CLM-1'],
  usageRights: 'Worldwide',
  expiryDate: '2027-01-01',
  personaIds: [],
  version: 1,
  status: 'Approved',
  ...patch,
});

const claim = (patch: Partial<Claim> = {}): Claim => ({
  id: 'CLM-1',
  wording: 'Good for you.',
  brandId: 'BRD-1',
  ownerScope: 'Brand',
  overrideAllowed: false,
  status: 'Approved',
  proofLink: '/proof',
  markets: ['REG-A'],
  expiresOn: '2027-06-30',
  personaIds: [],
  ...patch,
});

const campaign = (patch: Partial<Campaign> = {}): Campaign =>
  ({ id: 'CMP-1', name: 'Launch', status: 'Live', endDate: '2026-12-31', ownerStakeholderId: 'STK-1', ...patch }) as Campaign;

const review = (patch: Partial<AssetReview> = {}): AssetReview => ({
  id: 'REV-1',
  assetId: 'AST-900',
  version: 1,
  route: 'Full review',
  reason: '',
  conflicts: [],
  state: 'In review',
  submittedOn: TODAY,
  submittedByStakeholderId: 'STK-1',
  decidedOn: '',
  decidedByStakeholderId: '',
  note: '',
  ...patch,
});

const TEMPLATE: VariantTemplate = {
  id: 'TPL-1',
  name: 'Ads',
  brandId: 'BRD-1',
  ownerScope: 'Brand',
  ownerStakeholderId: 'STK-1',
  sizes: [
    { id: 'S1', label: 'Big', width: 1000, height: 1000, channelKind: 'web', areas: [{ field: 'headline', width: 800, height: 240, fontPx: 40 }] },
    { id: 'S2', label: 'Small', width: 300, height: 100, channelKind: 'web', areas: [{ field: 'headline', width: 100, height: 24, fontPx: 20 }] },
  ],
};

describe.each(PACKS)('M6.3 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const { assets } = getChannelCreativeSeed(pack);
  const seed = getDamSeed(pack);
  const usage = buildUsageIndex(db);
  const ctx = { rules: market.rules, claims: market.claims };

  it('links every record to something real', () => {
    expect(assertDamLinks(seed, db, assets)).toEqual([]);
  });

  it('is memoised and takes its ids from the store convention', () => {
    expect(getDamSeed(pack)).toBe(seed);
    expect(new Set(seed.versions.map((v) => v.id)).size).toBe(seed.versions.length);
  });

  it('gives each asset one version per version number, the last matching the record', () => {
    for (const a of assets) {
      const rows = versionsOf(a.id, seed.versions);
      expect(rows.map((v) => v.version)).toEqual(Array.from({ length: a.version }, (_, i) => a.version - i));
      expect(changedKeys(rows[0].content, contentOf(a))).toEqual([]);
    }
  });

  it('keeps one old version citing the expired claim, for the rollback block', () => {
    const expired = market.claims.find((c) => c.status === 'Expired') as Claim;
    const citing = seed.versions.filter((v) => v.content.claimIds.includes(expired.id));
    expect(citing).toHaveLength(1);
    const owner = assets.find((a) => a.id === citing[0].assetId) as ManagedAsset;
    expect(citing[0].version).toBeLessThan(owner.version);
    expect(owner.brandId).toBe(expired.brandId);
  });

  it('holds the no-expiry asset in intake and keeps it and the expired one out of pickers', () => {
    const held = assets.find((a) => a.expiryDate === '') as ManagedAsset;
    const expired = assets.find((a) => a.status === 'Expired') as ManagedAsset;
    expect(assetStage(held, seed.reviews)).toBe('Held in intake');
    expect(missingAssetMetadata(held)).toEqual(['expiry date']);
    const offered = pickerPreview(assets, undefined, '').map((a) => a.id);
    expect(offered).not.toContain(held.id);
    expect(offered).not.toContain(expired.id);
    expect(libraryFor(DAM_MANAGER_ROLE, assets).shown.map((a) => a.id)).toContain(expired.id);
  });

  it('seeds two fully reviewed approvals from the real rule check, one clean and one with a conflict', () => {
    const [clean, full] = seed.reviews;
    expect(clean.route).toBe('Full review');
    expect(clean.state).toBe('Approved');
    expect(clean.conflicts).toEqual([]);
    expect(clean.reason).toBe('An asset with a claim cannot take the fast track.');
    expect(full.route).toBe('Full review');
    expect(full.conflicts.length).toBeGreaterThan(0);
    expect(full.state).toBe('Approved');
    expect(full.decidedByStakeholderId).not.toBe('');
    const record = assets.find((a) => a.id === full.assetId) as ManagedAsset;
    expect(submitAsset(record, assetCheckInput(record), ctx, 'STK-001').review.route).toBe('Full review');
    expect(reviewOfVersion(record, seed.reviews)?.id).toBe(full.id);
  });

  it('seeds three templates: one for every brand, one B2C or mixed, one B2B or mixed', () => {
    const [corporate, consumer, business] = seed.templates;
    expect(seed.templates).toHaveLength(3);
    expect(corporate).toMatchObject({ brandId: '', ownerScope: 'Enterprise' });
    expect(businessModelOf(consumer.brandId, edb)).not.toBe('B2B');
    expect(businessModelOf(business.brandId, edb)).not.toBe('B2C');
    for (const t of seed.templates) {
      expect(db.stakeholders.find((s) => s.id === t.ownerStakeholderId)?.role).toBe(TEMPLATE_OWNER_ROLE);
      expect(t.sizes.length).toBeGreaterThan(0);
      for (const size of t.sizes) {
        expect(size.areas.length).toBeGreaterThan(0);
        for (const a of size.areas) {
          expect(a.width).toBeLessThanOrEqual(size.width);
          expect(a.height).toBeLessThanOrEqual(size.height);
        }
      }
    }
  });

  it('seeds a master whose variants hold one flagged, one approved and one waiting', () => {
    expect(seed.variants.map((v) => v.status).sort()).toEqual(['Approved', 'Flagged', 'Waiting for approval']);
    expect(flaggedVariants(seed.variants)[0].overflows.length).toBeGreaterThan(0);
    expect(listedVariants(seed.variants).every((v) => v.overflows.length === 0)).toBe(true);
    const master = assets.find((a) => a.id === seed.variants[0].masterAssetId) as ManagedAsset;
    expect(canGenerateFrom(master)).toBe(true);
    const owner = db.stakeholders.find((s) => s.role === TEMPLATE_OWNER_ROLE);
    expect(canApproveVariant(TEMPLATE_OWNER_ROLE, master.brandId, owner?.brandIds ?? [])).toBe(true);
  });

  it('seeds a retirement waiting on a campaign owner who can answer on this page', () => {
    const [record] = seed.retirements;
    expect(seed.retirements).toHaveLength(1);
    expect(record.state).toBe('Waiting on owner');
    expect(record.confirmations.length).toBeGreaterThan(0);
    const held = assets.find((a) => a.id === record.assetId) as ManagedAsset;
    expect(held.status).toBe('Approved');
    const manager = db.stakeholders.find((s) => s.role === DAM_MANAGER_ROLE);
    expect(manager?.brandIds).toContain(held.brandId);
    for (const c of record.confirmations) {
      const live = db.campaigns.find((x) => x.id === c.campaignId) as Campaign;
      expect(isLiveCampaign(live)).toBe(true);
      expect(c.ownerStakeholderId).toBe(live.ownerStakeholderId);
      const owner = db.stakeholders.find((s) => s.id === c.ownerStakeholderId);
      expect(owner?.role).toBe(CREATIVE_OPS_ROLE);
      expect(canReachPath(CREATIVE_OPS_ROLE, '/dam')).toBe(true);
    }
    expect(campaignsUsing(held.id, usage, db.campaigns).some((c) => isLiveCampaign(c))).toBe(true);
  });

  it('reads B2B assets as white papers, decks and proposals and B2C as packs, ads and social', () => {
    const view = (a: ManagedAsset) =>
      viewOfAsset(a, { seedAssets: db.assets, modelOf: (id) => businessModelOf(id, edb), reviews: [] });
    for (const a of assets) {
      const model = businessModelOf(a.brandId, edb);
      expect(assetKindsFor(model)).toContain(view(a).kind);
      expect(view(a).tags.length).toBeGreaterThan(0);
    }
  });

  it('gives a B2C-only brand no business kinds and a B2B-only brand no consumer ones', () => {
    expect(assetKindsFor('B2C')).toEqual([...ASSET_KINDS.B2C]);
    expect(assetKindsFor('B2B')).toEqual([...ASSET_KINDS.B2B]);
    expect(assetKindsFor('mixed')).toHaveLength(6);
  });

  it('shows retirement at a later date for a claim and for a campaign', () => {
    const linked = (id: string) => campaignsUsing(id, usage, db.campaigns);
    const later = '2027-12-31';
    const found = retirementCandidates(assets, { claims: market.claims, campaignsOf: linked, records: seed.retirements }, later);
    expect(found.some((c) => c.reason === 'Claim expired')).toBe(true);
    expect(retirementCandidates(assets, { claims: market.claims, campaignsOf: linked, records: [] }).every((c) => c.reason === 'Campaign ended')).toBe(true);
  });
});

describe('FR-6.3.01 upload with metadata', () => {
  const draft = (patch: Partial<AssetDraft> = {}): AssetDraft => ({
    ...emptyAssetDraft('BRD-1'),
    name: 'hero.png',
    kind: 'Pack',
    markets: ['REG-A'],
    channelKinds: ['social'],
    claimIds: ['CLM-1'],
    usageRights: 'Worldwide',
    expiryDate: '2027-01-01',
    ...patch,
  });
  const ctx = { claims: [claim()], channelKinds: ['social', 'web'] };

  it('always starts an upload in intake, at version 1, with a first version row', () => {
    const made = assetFromDraft(draft(), 'STK-1');
    expect(made).toMatchObject({ status: 'Intake', version: 1, uploadedByStakeholderId: 'STK-1' });
    const first = firstVersion('AST-901', made, 'STK-1');
    expect(first).toMatchObject({ id: 'AST-901-V1', version: 1, note: 'Uploaded master', retiredOn: '' });
  });

  it('treats a missing required field as a hold, not a form error', () => {
    expect(validateAssetDraft(draft({ expiryDate: '', usageRights: ' ' }), ctx)).toEqual({});
    const made = { ...assetFromDraft(draft({ expiryDate: '', usageRights: ' ' }), 'STK-1'), id: 'AST-901' };
    expect(missingAssetMetadata(made)).toEqual(['usage rights', 'expiry date']);
    expect(assetStage(made, [])).toBe('Held in intake');
  });

  it.each([
    ['market', { markets: [] }],
    ['channel', { channelKinds: [] }],
    ['claim ID', { claimIds: [] }],
    ['usage rights', { usageRights: '' }],
    ['expiry date', { expiryDate: '' }],
  ])('holds a file with no %s', (field, patch) => {
    const made = { ...assetFromDraft(draft(patch), 'STK-1'), id: 'AST-901' };
    expect(missingAssetMetadata(made)).toEqual([field]);
    expect(assetStage(made, [])).toBe('Held in intake');
    expect(submissionBlock(made, [])).toContain(field);
    expect(pickableAssets([made])).toEqual([]);
  });

  it('does not publish an upload with no expiry date, whatever its status says', () => {
    const noDate = asset({ expiryDate: '', status: 'Approved' });
    expect(pickableAssets([noDate])).toEqual([]);
    expect(assetStatusOf(noDate)).toBe('Intake');
    expect(pickerExclusionReason(noDate)).toBe('Held in intake: no expiry date');
  });

  it('marks complete metadata ready, not approved', () => {
    const made = { ...assetFromDraft(draft(), 'STK-1'), id: 'AST-901' };
    expect(assetStage(made, [])).toBe('Ready for approval');
    expect(pickableAssets([made])).toEqual([]);
    expect(pickerExclusionReason(made)).toBe('Not approved yet');
  });

  it('requires a name and a brand, and refuses a past date, keeping the rest', () => {
    const errors = validateAssetDraft(draft({ name: ' ', brandId: '', expiryDate: '2026-01-01' }), ctx);
    expect(errors).toMatchObject({ name: expect.any(String), brandId: expect.any(String), expiryDate: expect.any(String) });
  });

  it('lets an expired asset keep its date for a change that does not touch it', () => {
    const past = draft({ expiryDate: '2026-01-01' });
    expect(validateAssetDraft(past, { ...ctx, savedExpiry: '2026-01-01' }).expiryDate).toBeUndefined();
  });

  it('refuses a channel the brand may not use (SC-09)', () => {
    expect(validateAssetDraft(draft({ channelKinds: ['trade-show'] }), ctx).channelKinds).toContain('trade-show');
  });

  it('parses tags', () => {
    expect(parseTags(' Hero, hero ,, Hero')).toEqual(['Hero', 'hero']);
  });
});

describe('FR-4.2.02 outside the guardrails page', () => {
  const dead = claim({ id: 'CLM-9', status: 'Expired', expiresOn: '2026-05-31' });

  it('blocks selecting an expired claim and shows its date', () => {
    const picked = pickClaim([], dead);
    expect(picked.claimIds).toEqual([]);
    expect(picked.blocked).toContain(fmtDate('2026-05-31'));
  });

  it('counts a claim past its date as expired even with a stale status', () => {
    const stale = claim({ id: 'CLM-8', expiresOn: '2026-08-01' });
    expect(pickClaim([], stale).blocked).toContain(fmtDate('2026-08-01'));
  });

  it('stops a dead claim being saved through the draft, with the date', () => {
    const errors = validateAssetDraft({ ...emptyAssetDraft('BRD-1'), name: 'a', claimIds: ['CLM-9'] }, { claims: [dead], channelKinds: [] });
    expect(errors.claimIds).toBe(claimBlockMessage(dead));
    expect(errors.claimIds).toContain(fmtDate('2026-05-31'));
  });

  it('stops an unknown claim too', () => {
    const errors = validateAssetDraft({ ...emptyAssetDraft('BRD-1'), name: 'a', claimIds: ['CLM-404'] }, { claims: [], channelKinds: [] });
    expect(errors.claimIds).toContain('CLM-404');
  });
});

describe('FR-6.3.02 asset library', () => {
  const lapsed = [asset({ id: 'A' }), asset({ id: 'B', status: 'Expired', expiryDate: '2026-01-01' }), asset({ id: 'C', status: 'Retired' })];

  it('shows expired and retired assets to the DAM manager and hides them from other roles', () => {
    expect(libraryFor(DAM_MANAGER_ROLE, lapsed).shown).toHaveLength(3);
    for (const role of ['Campaign Manager', 'Brand Manager', 'Agency User'] as const) {
      const { shown, hiddenLapsed } = libraryFor(role, lapsed);
      expect(shown.map((a) => a.id)).toEqual(['A']);
      expect(hiddenLapsed).toBe(2);
    }
  });

  it('counts an approved asset past its date as expired for every role', () => {
    const stale = asset({ id: 'D', status: 'Approved', expiryDate: '2026-08-12' });
    expect(assetStatusOf(stale)).toBe('Expired');
    expect(libraryFor('Campaign Manager', [stale]).shown).toEqual([]);
    expect(libraryFor(DAM_MANAGER_ROLE, [stale]).shown).toEqual([stale]);
    expect(pickerPreview([stale], undefined, '')).toEqual([]);
  });

  it('keeps today in date', () => {
    expect(assetStatusOf(asset({ expiryDate: TODAY }))).toBe('Approved');
    expect(pickerPreview([asset({ expiryDate: TODAY })], undefined, '')).toHaveLength(1);
  });

  it('never offers an expired asset in a channel picker, even to the DAM manager', () => {
    const shownToManager = libraryFor(DAM_MANAGER_ROLE, lapsed).shown;
    expect(pickerPreview(shownToManager, undefined, '').map((a) => a.id)).toEqual(['A']);
    expect(pickerExclusionReason(lapsed[1])).toContain('Expired on');
    expect(pickerExclusionReason(lapsed[2])).toBe('Retired');
    expect(pickerExclusionReason(lapsed[0])).toBeNull();
  });

  it('narrows the picker by brand and channel, and keeps shared assets', () => {
    const rows = [
      asset({ id: 'A', brandId: 'BRD-1', channelKinds: ['web'] }),
      asset({ id: 'B', brandId: 'BRD-2', channelKinds: ['web'] }),
      asset({ id: 'C', brandId: 'BRD-2', channelKinds: ['web'], shared: true }),
      asset({ id: 'D', brandId: 'BRD-1', channelKinds: ['email'] }),
    ];
    expect(pickerPreview(rows, 'BRD-1', 'web').map((a) => a.id)).toEqual(['A', 'C']);
  });

  it('SC-04: hides a brand asset from other brands unless it is shared', () => {
    expect(visibleToActor(asset({ brandId: 'BRD-2' }), ['BRD-1'])).toBe(false);
    expect(visibleToActor(asset({ brandId: 'BRD-2', shared: true }), ['BRD-1'])).toBe(true);
    expect(visibleToActor(asset({ brandId: 'BRD-1' }), ['BRD-1'])).toBe(true);
  });

  it('filters by the scope switcher, keeping shared assets and assets with no market yet', () => {
    const allowed = new Set(['BRD-1']);
    expect(assetInDamScope(asset({ brandId: 'BRD-2' }), allowed)).toBe(false);
    expect(assetInDamScope(asset({ brandId: 'BRD-2', shared: true }), allowed)).toBe(true);
    expect(assetInDamScope(asset({ markets: ['REG-B'] }), null, 'REG-A')).toBe(false);
    expect(assetInDamScope(asset({ markets: [] }), null, 'REG-A')).toBe(true);
    expect(assetInDamScope(asset({ shared: true, markets: ['REG-B'] }), null, 'REG-A')).toBe(false);
  });

  it('filters by market, channel, status and expiry', () => {
    const row = (patch: Partial<DamAsset>, stage: 'Approved' | 'Expired' = 'Approved') => ({ ...asset(patch), stage });
    const rows = [
      row({ id: 'A', markets: ['REG-A'], channelKinds: ['web'], expiryDate: '2026-08-20' }),
      row({ id: 'B', markets: ['REG-B'], channelKinds: ['email'], expiryDate: '2026-10-20' }),
      row({ id: 'C', markets: ['REG-A'], channelKinds: ['email'], expiryDate: '2026-01-01' }, 'Expired'),
    ];
    const ids = (patch: Partial<typeof BLANK_LIBRARY_FILTERS>) => filterLibrary(rows, { ...BLANK_LIBRARY_FILTERS, ...patch }).map((r) => r.id);
    expect(ids({})).toEqual(['A', 'B', 'C']);
    expect(ids({ market: 'REG-A' })).toEqual(['A', 'C']);
    expect(ids({ channel: 'email' })).toEqual(['B', 'C']);
    expect(ids({ stage: 'Expired' })).toEqual(['C']);
    expect(ids({ expiry: 'within-30' })).toEqual(['A']);
    expect(ids({ expiry: 'within-90' })).toEqual(['A', 'B']);
    expect(ids({ expiry: 'past' })).toEqual(['C']);
    expect(ids({ expiry: 'in-date' })).toEqual(['A', 'B']);
    expect(ids({ market: 'REG-A', channel: 'web' })).toEqual(['A']);
  });

  it('separates an asset with no date from every dated bucket', () => {
    expect(matchesExpiry('', 'none')).toBe(true);
    expect(matchesExpiry('', 'in-date')).toBe(false);
    expect(matchesExpiry('', 'past')).toBe(false);
    expect(matchesExpiry('2027-01-01', 'none')).toBe(false);
  });

  it('builds seed rows a type from the seed asset and a fallback for the rest', () => {
    const view = viewOfAsset(asset({ id: 'X' }), { seedAssets: [{ id: 'X', mediaType: 'video' }], modelOf: () => 'B2C', reviews: [] });
    expect(view).toMatchObject({ mediaType: 'video', kind: 'Ad', stage: 'Approved', missing: [] });
    expect(defaultAssetKind('Y', 'image', 'B2B')).toBe('Deck');
    expect(['White paper', 'Proposal']).toContain(defaultAssetKind('Y', 'document', 'B2B'));
  });
});

describe('FR-6.3.03 versioning', () => {
  const v = (version: number, patch: Partial<AssetVersion> = {}): AssetVersion => ({
    id: `AST-900-V${version}`,
    assetId: 'AST-900',
    version,
    content: contentOf(asset({ usageRights: `Rights ${version}` })),
    note: '',
    changedOn: TODAY,
    changedByStakeholderId: 'STK-1',
    retiredOn: '',
    ...patch,
  });

  it('makes a new version for each change and leaves the record of the old one alone', () => {
    const before = asset({ version: 3 });
    const made = applyChange(before, { ...contentOf(before), tags: ['New'] }, { actorId: 'STK-1', note: 'Tagged' });
    expect(made?.version).toMatchObject({ id: 'AST-900-V4', version: 4, note: 'Tagged', retiredOn: '' });
    expect(made?.assetPatch.version).toBe(4);
    expect(before.version).toBe(3);
  });

  it('makes no version when nothing changed, reading blank and absent as the same', () => {
    const before = asset();
    expect(applyChange(before, { ...contentOf(before), usageTags: [], copy: '' }, { actorId: 'STK-1', note: '' })).toBeNull();
  });

  it('rolls back by adding a new version, never by overwriting', () => {
    const current = asset({ version: 3, usageRights: 'Rights 3' });
    const history = [v(1), v(2), v(3)];
    const { version, assetPatch } = rollBack(current, history[0], 'STK-1');
    expect(version).toMatchObject({ version: 4, rolledBackFrom: 1, note: 'Rolled back to version 1' });
    expect(version.content.usageRights).toBe('Rights 1');
    expect(assetPatch).toMatchObject({ version: 4, usageRights: 'Rights 1' });
    expect(history.map((row) => row.version)).toEqual([1, 2, 3]);
    expect(history[0].content.usageRights).toBe('Rights 1');
  });

  it('still adds a version when the old content equals the current', () => {
    const current = asset({ version: 2 });
    const target = v(1, { content: contentOf(current) });
    const { version, assetPatch } = rollBack(current, target, 'STK-1');
    expect(version.version).toBe(3);
    expect(assetPatch.status).toBe('Approved');
  });

  it('reopens approval for a change the rule check reads, and takes the asset out of pickers', () => {
    const before = asset();
    const made = applyChange(before, { ...contentOf(before), markets: ['REG-A', 'REG-B'] }, { actorId: 'STK-1', note: '' });
    expect(made?.assetPatch.status).toBe('Intake');
    expect(pickableAssets([{ ...before, ...made?.assetPatch }])).toEqual([]);
  });

  it('keeps approval for a change to tags or type', () => {
    const before = asset();
    const made = applyChange(before, { ...contentOf(before), tags: ['New'], kind: 'Ad' }, { actorId: 'STK-1', note: '' });
    expect(made?.assetPatch.status).toBe('Approved');
  });

  it('sends an approved asset back to intake when its expiry date is cleared', () => {
    const before = asset();
    const made = applyChange(before, { ...contentOf(before), expiryDate: '' }, { actorId: 'STK-1', note: '' });
    expect(made?.assetPatch.status).toBe('Intake');
    expect(statusAfterChange('Expired', contentOf(asset({ expiryDate: '' })), [])).toBe('Intake');
  });

  it('never changes a retired status', () => {
    expect(statusAfterChange('Retired', contentOf(asset()), ['markets'])).toBe('Retired');
  });

  it('keeps earlier versions available until retired', () => {
    expect(versionAvailable(v(1), asset())).toBe(true);
    expect(versionAvailable(v(1, { retiredOn: TODAY }), asset())).toBe(false);
    expect(versionAvailable(v(1), asset({ status: 'Retired' }))).toBe(false);
  });

  it('blocks rolling back to a retired version, the current one, or a retired asset', () => {
    const current = asset({ version: 3 });
    expect(rollbackBlock(current, v(2))).toBeNull();
    expect(rollbackBlock(current, v(2, { retiredOn: TODAY }))).toContain('no longer available');
    expect(rollbackBlock(current, v(3))).toContain('already the current');
    expect(rollbackBlock(asset({ version: 3, status: 'Retired' }), v(2))).toContain('retired asset');
  });

  it('will not retire the current version', () => {
    expect(versionRetireBlock(asset({ version: 3 }), v(3))).toContain('current version');
    expect(versionRetireBlock(asset({ version: 3 }), v(2))).toBeNull();
    expect(versionRetireBlock(asset({ version: 3 }), v(2, { retiredOn: TODAY }))).toContain('already retired');
  });

  it('sorts newest first and keeps to one asset', () => {
    const rows = [v(1), v(3), v(2), v(1, { assetId: 'AST-901', id: 'x' })];
    expect(versionsOf('AST-900', rows).map((row) => row.version)).toEqual([3, 2, 1]);
  });
});

describe('Approval through the rule check (FR-4.2.03)', () => {
  const ctx = { rules: [], claims: [claim()] };
  const ready = asset({ status: 'Intake' });

  it('fast tracks a clean asset with no claim straight to approved', () => {
    const plain = asset({ status: 'Intake', claimIds: [] });
    const { review: made, status } = submitAsset(plain, assetCheckInput(plain), ctx, 'STK-1');
    expect(status).toBe('Approved');
    expect(made).toMatchObject({ route: 'Fast track', state: 'Approved', conflicts: [], decidedByStakeholderId: '' });
  });

  it('sends an asset with a claim to full review, even with no conflict', () => {
    const { review: made, status } = submitAsset(ready, assetCheckInput(ready), ctx, 'STK-1');
    expect(status).toBe('Intake');
    expect(made).toMatchObject({ route: 'Full review', state: 'In review', conflicts: [] });
  });

  it('blocks the fast track on any conflict and keeps the asset out of channels', () => {
    const wrong = asset({ status: 'Intake', markets: ['REG-Z'] });
    const { review: made, status } = submitAsset(wrong, assetCheckInput(wrong), ctx, 'STK-1');
    expect(status).toBe('Intake');
    expect(made).toMatchObject({ route: 'Full review', state: 'In review' });
    expect(made.conflicts.map((c) => c.kind)).toEqual(['Market']);
    expect(pickableAssets([{ ...wrong, status }])).toEqual([]);
  });

  it('on Meridian, Claims Counsel\'s Approve records a signature and the asset waits on the Creative Lead and the VP of Brand (DAM-001)', () => {
    const people = routablePeople('cpg');
    const counsel = people.find((p) => p.name.startsWith('Claims Counsel')) as Stakeholder;
    const creativeLead = narrowestHolder(people.filter((p) => p.role === 'Creative Lead')) as Stakeholder;
    const vp = narrowestHolder(people.filter((p) => p.role === 'VP of Brand')) as Stakeholder;
    expect(counsel.role).toBe(FULL_REVIEWER_ROLE);
    const made: AssetReview = { ...submitAsset(ready, assetCheckInput(ready), ctx, 'STK-1').review, id: 'REV-900' };
    const as = (p: Stakeholder) => ({ id: p.id, role: p.role });

    const signed = decideAssetReview(made, ready, 'Approved', as(counsel), '');
    expect(signed).toMatchObject({ ok: true, released: false, waitingOn: ['Creative Lead', 'VP of Brand'] });
    if (signed.ok === false) throw new Error(signed.error);
    const held = { ...made, ...signed.patch };
    expect(held).toMatchObject({ state: 'In review', decidedByStakeholderId: '', signOffs: [{ role: FULL_REVIEWER_ROLE, stakeholderId: counsel.id }] });
    expect(reviewDecisionBlock(held, ready, as(counsel))).toContain('already signed');

    const one = decideAssetReview(held, ready, 'Approved', as(creativeLead), '');
    expect(one).toMatchObject({ ok: true, released: false, waitingOn: ['VP of Brand'] });
    if (one.ok === false) throw new Error(one.error);
    const done = decideAssetReview({ ...held, ...one.patch }, ready, 'Approved', as(vp), '');
    expect(done).toMatchObject({ ok: true, released: true, patch: { state: 'Approved', decidedByStakeholderId: vp.id } });

    /* A conflict and no claim still goes to Claims Counsel or a Creative Lead alone. */
    const plain = { ...made, signOffs: [] };
    expect(decideAssetReview(plain, { claimIds: [] }, 'Approved', as(counsel), '')).toMatchObject({ ok: true, released: true });
    expect(decideAssetReview(plain, { claimIds: [] }, 'Approved', as(creativeLead), '')).toMatchObject({ ok: true, released: true });
  });

  it('routes an expired claim on the asset to full review', () => {
    const lapsed = { rules: [], claims: [claim({ status: 'Expired', expiresOn: '2026-01-01' })] };
    const { review: made } = submitAsset(ready, assetCheckInput(ready), lapsed, 'STK-1');
    expect(made.route).toBe('Full review');
    expect(made.conflicts.map((c) => c.kind)).toContain('Claim not selectable');
  });

  it('reads usage tags and text from the asset and the M4.2 overlay together', () => {
    const input = assetCheckInput(
      asset({ usageTags: ['price-shown'], copy: 'Mine' }),
      { claimIds: ['CLM-2'], citedRuleIds: ['GRD-1'], usageTags: ['boilerplate-edited'], marketIds: ['X'], personaIds: [], copy: 'Theirs' },
    );
    expect(input).toMatchObject({
      claimIds: ['CLM-1', 'CLM-2'],
      citedRuleIds: ['GRD-1'],
      usageTags: ['price-shown', 'boilerplate-edited'],
      marketIds: ['REG-A'],
      copy: 'Mine\nTheirs',
    });
  });

  it('routes prohibited wording and a usage breach to full review', () => {
    const rules = [
      { id: 'GRD-1', brandId: '', type: 'Prohibited claim', wording: 'guaranteed results', condition: 'Never.' },
      { id: 'GRD-2', brandId: '', type: 'Usage rule', wording: 'Keep the boilerplate.', condition: 'Always.' },
    ] as never;
    const wording = asset({ status: 'Intake', copy: 'Guaranteed results' });
    const tagged = asset({ status: 'Intake', usageTags: ['boilerplate-edited'] });
    expect(submitAsset(wording, assetCheckInput(wording), { rules, claims: [claim()] }, 'S').review.route).toBe('Full review');
    expect(submitAsset(tagged, assetCheckInput(tagged), { rules, claims: [claim()] }, 'S').review.route).toBe('Full review');
  });

  it('blocks submitting what is held, already approved, in review or sent back', () => {
    expect(submissionBlock(asset({ status: 'Intake', expiryDate: '' }), [])).toContain('expiry date');
    expect(submissionBlock(asset({ status: 'Approved' }), [])).toContain('Only an asset in intake');
    expect(submissionBlock(asset({ status: 'Intake', expiryDate: '2026-01-01' }), [])).toContain('has passed');
    expect(submissionBlock(ready, [review()])).toContain('already in full review');
    expect(submissionBlock(ready, [review({ state: 'Sent back' })])).toContain('sent back');
    expect(submissionBlock(ready, [])).toBeNull();
  });

  it('lets a new version be submitted after one was sent back', () => {
    expect(submissionBlock(asset({ status: 'Intake', version: 2 }), [review({ state: 'Sent back' })])).toBeNull();
  });

  it('shows the stage of the current version only', () => {
    expect(assetStage(ready, [review()])).toBe('In full review');
    expect(assetStage(ready, [review({ state: 'Sent back' })])).toBe('Sent back');
    expect(assetStage(asset({ status: 'Intake', version: 2 }), [review()])).toBe('Ready for approval');
  });

  it('will not let a reviewer approve a dead claim, a passed date or a gap', () => {
    const dead = claim({ status: 'Expired', expiresOn: '2026-05-31' });
    expect(reviewApprovalBlock(ready, [dead])).toContain(fmtDate('2026-05-31'));
    expect(reviewApprovalBlock(asset({ expiryDate: '2026-01-01' }), [claim()])).toContain('has passed');
    expect(reviewApprovalBlock(asset({ expiryDate: '' }), [claim()])).toContain('expiry date');
    expect(reviewApprovalBlock(ready, [claim()])).toBeNull();
    expect(reviewApprovalBlock(ready, [])).toContain('not in the claim library');
  });

  it('needs a note to send back and records who decided', () => {
    expect(sendBackError('  ')).toBeDefined();
    expect(sendBackError('Fix it')).toBeUndefined();
    expect(decideReview('Sent back', 'STK-9', ' Fix it ')).toMatchObject({ state: 'Sent back', decidedByStakeholderId: 'STK-9', note: 'Fix it' });
  });
});

describe('FR-6.3.04 variant generator', () => {
  const master = asset({ version: 2 });

  it('works out capacity from area size and font alone', () => {
    expect(areaCapacity({ width: 800, height: 240, fontPx: 40 })).toBe(40 * 5);
    expect(areaCapacity({ width: 100, height: 24, fontPx: 20 })).toBe(10 * 1);
    expect(areaCapacity({ width: 100, height: 10, fontPx: 20 })).toBe(0);
    expect(areaCapacity({ width: 100, height: 100, fontPx: 0 })).toBe(0);
  });

  it('flags text one character over capacity and not at capacity', () => {
    const area = { field: 'headline', width: 100, height: 24, fontPx: 20 } as const;
    expect(textFit('x'.repeat(10), area)).toEqual({ field: 'headline', length: 10, capacity: 10, over: 0 });
    expect(textFit('x'.repeat(11), area)).toEqual({ field: 'headline', length: 11, capacity: 10, over: 1 });
    expect(textFit(`  ${'x'.repeat(10)}  `, area).over).toBe(0);
  });

  it('makes one variant per size from the master', () => {
    const made = generateVariants(master, TEMPLATE, { headline: 'Short' }, 'STK-1');
    expect(made.map((v) => v.sizeLabel)).toEqual(['Big', 'Small']);
    expect(made.every((v) => v.masterAssetId === master.id && v.masterVersion === 2)).toBe(true);
    expect(made.every((v) => v.status === 'Waiting for approval')).toBe(true);
  });

  it('flags an overflow before listing: the flagged variant is not in the approval list', () => {
    const made = generateVariants(master, TEMPLATE, { headline: 'A headline far too long' }, 'STK-1')
      .map((v, i) => ({ ...v, id: `V${i}` }));
    expect(made.map((v) => v.status)).toEqual(['Waiting for approval', 'Flagged']);
    expect(made[1].overflows).toEqual([{ field: 'headline', length: 23, capacity: 10, over: 13 }]);
    expect(listedVariants(made).map((v) => v.id)).toEqual(['V0']);
    expect(flaggedVariants(made).map((v) => v.id)).toEqual(['V1']);
  });

  it('will not let a flagged variant be decided', () => {
    const made = generateVariants(master, TEMPLATE, { headline: 'A headline far too long' }, 'STK-1');
    expect(variantDecisionBlock(made[1])).toContain('overflows');
    expect(variantDecisionBlock(made[0])).toBeNull();
    expect(variantDecisionBlock({ status: 'Approved', overflows: [] })).toContain('already approved');
  });

  it('releases a variant once its text fits, and holds it while it does not', () => {
    const [, small] = generateVariants(master, TEMPLATE, { headline: 'A headline far too long' }, 'STK-1');
    expect(refitVariant(small, { headline: 'Still far too long' }).status).toBe('Flagged');
    expect(refitVariant(small, { headline: 'Fits now' })).toMatchObject({ status: 'Waiting for approval', overflows: [] });
  });

  it('keeps the fit on the areas the variant was made with', () => {
    const [, small] = generateVariants(master, TEMPLATE, { headline: 'Short' }, 'STK-1');
    expect(areaFits(small.areas, small.texts)[0].capacity).toBe(10);
  });

  it('only makes variants from a master that can reach a channel', () => {
    expect(canGenerateFrom(asset())).toBe(true);
    expect(canGenerateFrom(asset({ status: 'Intake' }))).toBe(false);
    expect(canGenerateFrom(asset({ status: 'Retired' }))).toBe(false);
    expect(canGenerateFrom(asset({ expiryDate: '2026-01-01' }))).toBe(false);
  });

  it('offers enterprise templates to all and brand templates to their brand (SC-05)', () => {
    const rows = [{ id: 'A', brandId: '' }, { id: 'B', brandId: 'BRD-1' }, { id: 'C', brandId: 'BRD-2' }];
    expect(templatesForBrand(rows, 'BRD-1').map((t) => t.id)).toEqual(['A', 'B']);
  });

  it('asks for every text the template uses, a master and a template', () => {
    expect(templateFields(TEMPLATE)).toEqual(['headline']);
    expect(validateGeneratorDraft('', undefined, {})).toMatchObject({ master: expect.any(String), template: expect.any(String) });
    expect(validateGeneratorDraft('A', TEMPLATE, {}).headline).toBeDefined();
    expect(validateGeneratorDraft('A', TEMPLATE, { headline: 'Hi' }).headline).toBeUndefined();
  });

  it('validates a template: a name, sizes, and areas that fit the artwork', () => {
    const size = { ...blankSize('S', 'web'), label: 'Box', width: 100, height: 100, areas: [{ field: 'headline', width: 50, height: 50, fontPx: 10 }] } as VariantTemplate['sizes'][number];
    expect(validateTemplateDraft({ name: 'T', brandId: '', sizes: [size] })).toEqual({ sizes: undefined });
    expect(validateTemplateDraft({ name: ' ', brandId: '', sizes: [] })).toMatchObject({ name: expect.any(String), sizes: 'Add at least one size.' });
    expect(validateTemplateDraft({ name: 'T', brandId: '', sizes: [blankSize('S', 'web')] }).sizes).toBe('Name each size.');
    const big = { ...size, areas: [{ ...size.areas[0], width: 500 }] };
    expect(validateTemplateDraft({ name: 'T', brandId: '', sizes: [big] }).sizes).toContain('larger than the artwork');
    expect(validateTemplateDraft({ name: 'T', brandId: '', sizes: [{ ...size, areas: [] }] }).sizes).toContain('add a text area');
    expect(validateTemplateDraft({ name: 'T', brandId: '', sizes: [{ ...size, areas: [{ ...size.areas[0], fontPx: 0 }] }] }).sizes).toContain('font');
  });

  it('sets the owner scope from the brand', () => {
    expect(templateFromDraft({ name: ' T ', brandId: '', sizes: [] }, 'STK-1')).toMatchObject({ name: 'T', ownerScope: 'Enterprise' });
    expect(templateFromDraft({ name: 'T', brandId: 'BRD-1', sizes: [] }, 'STK-1').ownerScope).toBe('Brand');
  });

  it('numbers rows written in one tick', () => {
    expect(nextIds([{ id: 'VAR-007' }], 'VAR-', 2)).toEqual(['VAR-008', 'VAR-009']);
    expect(nextIds([], 'VAR-', 1)).toEqual(['VAR-001']);
  });
});

describe('FR-6.3.05 retirement', () => {
  const links = (ids: string[]) => new Map([['AST-900', ids.map((id, i) => ({ contentId: `C${i}`, contentTitle: 'T', campaignId: id }))]]);
  const live = campaign({ id: 'CMP-1', ownerStakeholderId: 'STK-1' });
  const liveTwo = campaign({ id: 'CMP-2', ownerStakeholderId: 'STK-2' });
  const ended = campaign({ id: 'CMP-3', status: 'Completed', endDate: '2026-07-01' });
  const ctxOf = (claims: Claim[], campaigns: Campaign[], records: RetirementRecord[] = []) => ({
    claims,
    campaignsOf: (id: string) => (id === 'AST-900' ? campaigns : []),
    records,
  });

  it('finds usage through content versions and their campaigns', () => {
    const index = buildUsageIndex({
      contentVersions: [
        { contentId: 'CNT-1', assetIds: ['AST-900'] },
        { contentId: 'CNT-1', assetIds: ['AST-900'] },
        { contentId: 'CNT-2', assetIds: ['AST-900'] },
        { contentId: 'CNT-404', assetIds: ['AST-900'] },
      ] as never,
      contents: [{ id: 'CNT-1', title: 'One', campaignId: 'CMP-1' }, { id: 'CNT-2', title: 'Two' }] as never,
    });
    expect(index.get('AST-900')).toHaveLength(2);
    expect(campaignsUsing('AST-900', index, [live, liveTwo]).map((c) => c.id)).toEqual(['CMP-1']);
  });

  it('reads a paused campaign as live, and a passed end date as ended', () => {
    expect(isLiveCampaign(campaign({ status: 'Paused' }))).toBe(true);
    expect(isLiveCampaign(campaign({ status: 'Planned' }))).toBe(false);
    expect(isLiveCampaign(campaign({ endDate: '2026-01-01' }))).toBe(false);
    expect(campaignEnded(campaign({ status: 'Cancelled' }))).toBe(true);
    expect(campaignEnded(campaign({ endDate: '2026-01-01' }))).toBe(true);
    expect(campaignEnded(campaign())).toBe(false);
  });

  it('lists an asset whose claim expired, with the date', () => {
    const [found] = retirementCandidates([asset()], ctxOf([claim({ status: 'Expired', expiresOn: '2026-05-31' })], [live]));
    expect(found).toMatchObject({ reason: 'Claim expired', liveCampaignIds: ['CMP-1'] });
    expect(found.detail).toContain(fmtDate('2026-05-31'));
  });

  it('lists an asset whose claim was withdrawn', () => {
    expect(retirementCandidates([asset()], ctxOf([claim({ status: 'Withdrawn' })], []))[0].reason).toBe('Claim withdrawn');
  });

  it('lists an asset once every campaign using it has ended, and not before', () => {
    expect(retirementCandidates([asset()], ctxOf([claim()], [ended]))[0].reason).toBe('Campaign ended');
    expect(retirementCandidates([asset()], ctxOf([claim()], [ended, live]))).toEqual([]);
    expect(retirementCandidates([asset()], ctxOf([claim()], []))).toEqual([]);
  });

  it('moves with the date, for the simulated clock', () => {
    expect(retirementCandidates([asset()], ctxOf([claim()], [live]))).toEqual([]);
    expect(retirementCandidates([asset()], ctxOf([claim()], [live]), '2027-01-15')[0].reason).toBe('Campaign ended');
    expect(retirementCandidates([asset()], ctxOf([claim()], [live]), '2027-07-01')[0].reason).toBe('Claim expired');
  });

  it('leaves out retired assets, intake and anything already waiting', () => {
    const dead = [claim({ status: 'Expired', expiresOn: '2026-05-31' })];
    expect(retirementCandidates([asset({ status: 'Retired' })], ctxOf(dead, []))).toEqual([]);
    expect(retirementCandidates([asset({ status: 'Intake' })], ctxOf(dead, []))).toEqual([]);
    const open = { assetId: 'AST-900', state: 'Waiting on owner' } as RetirementRecord;
    expect(retirementCandidates([asset()], ctxOf(dead, [], [open]))).toEqual([]);
  });

  it('retires at once when no live campaign uses the asset', () => {
    const made = requestRetirement(asset(), [ended], { reason: 'Campaign ended', detail: '', actorId: 'STK-9' });
    expect(made).toMatchObject({ state: 'Retired', confirmations: [] });
  });

  it('requires each live campaign owner to confirm, and leaves the asset alone until then', () => {
    const made = requestRetirement(asset(), [live, liveTwo, ended], { reason: 'Manual', detail: '', actorId: 'STK-9' });
    expect(made.state).toBe('Waiting on owner');
    expect(made.confirmations.map((c) => [c.campaignId, c.ownerStakeholderId, c.decision])).toEqual([
      ['CMP-1', 'STK-1', 'Waiting'],
      ['CMP-2', 'STK-2', 'Waiting'],
    ]);
  });

  it('lets only the campaign owner answer', () => {
    const waiting: OwnerConfirmation = { campaignId: 'CMP-1', ownerStakeholderId: 'STK-1', decision: 'Waiting', decidedOn: '', decidedByStakeholderId: '' };
    expect(ownerDecisionBlock(waiting, { id: 'STK-1', role: 'Campaign Manager' }, true)).toBeNull();
    expect(ownerDecisionBlock(waiting, { id: 'STK-9', role: DAM_MANAGER_ROLE }, true)).toContain('Only the campaign owner');
    expect(ownerDecisionBlock(waiting, { id: 'STK-9', role: 'CMO' }, true)).toContain('Only the campaign owner');
    expect(ownerDecisionBlock({ ...waiting, decision: 'Confirmed' }, { id: 'STK-1', role: 'Campaign Manager' }, true)).toContain('already');
  });

  it('lets the CMO answer only for an owner whose role cannot open the page', () => {
    const waiting: OwnerConfirmation = { campaignId: 'CMP-1', ownerStakeholderId: 'STK-1', decision: 'Waiting', decidedOn: '', decidedByStakeholderId: '' };
    expect(ownerDecisionBlock(waiting, { id: 'STK-9', role: 'CMO' }, false)).toBeNull();
    expect(ownerDecisionBlock(waiting, { id: 'STK-8', role: DAM_MANAGER_ROLE }, false)).toContain('Only the campaign owner');
  });

  it('retires only on the last confirmation, and one decline ends it', () => {
    const made = { ...requestRetirement(asset(), [live, liveTwo], { reason: 'Manual', detail: '', actorId: 'STK-9' }), id: 'RET-1' };
    const first = applyOwnerDecision(made, 'CMP-1', 'Confirmed', 'STK-1');
    expect(first.state).toBe('Waiting on owner');
    expect(applyOwnerDecision({ ...made, ...first }, 'CMP-2', 'Confirmed', 'STK-2').state).toBe('Retired');
    expect(applyOwnerDecision({ ...made, ...first }, 'CMP-2', 'Declined', 'STK-2').state).toBe('Declined');
  });

  it('refuses to start twice', () => {
    expect(retireBlock(asset({ status: 'Retired' }), [])).toContain('already retired');
    expect(retireBlock(asset(), [{ assetId: 'AST-900', state: 'Waiting on owner' } as RetirementRecord])).toContain('already waiting');
    expect(retireBlock(asset(), [{ assetId: 'AST-900', state: 'Declined' } as RetirementRecord])).toBeNull();
  });

  it('takes a retired asset out of pickers and warns the campaigns using it', () => {
    const retired = asset({ status: 'Retired' });
    expect(pickerPreview([retired], undefined, '')).toEqual([]);
    expect(campaignAssetWarnings('CMP-1', [retired], links(['CMP-1']))).toEqual([
      { assetId: 'AST-900', assetName: 'master.png', status: 'Retired' },
    ]);
    expect(campaignAssetWarnings('CMP-2', [retired], links(['CMP-1']))).toEqual([]);
    expect(campaignAssetWarnings('CMP-1', [asset()], links(['CMP-1']))).toEqual([]);
  });

  it('finds the next date for the simulated clock', () => {
    expect(nextDateAfter(['2026-01-01', '2026-10-01', '2026-09-01'])).toBe('2026-09-01');
    expect(nextDateAfter(['2026-01-01'])).toBeUndefined();
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
  });
});

describe('Roles', () => {
  it('maps the spec roles to app roles', () => {
    expect(DAM_MANAGER_ROLE).toBe('Content Manager');
    expect(CREATIVE_OPS_ROLE).toBe('Campaign Manager');
    expect(DESIGNER_ROLES.slice(0, 2)).toEqual(['Content Manager', 'Agency User']);
    expect(TEMPLATE_OWNER_ROLE).toBe('Brand Manager');
    expect(FULL_REVIEWER_ROLE).toBe('Legal/Compliance Reviewer');
  });

  it('lets the DAM manager edit their own brands, and a designer only in intake', () => {
    expect(canEditAsset(DAM_MANAGER_ROLE, asset(), ['BRD-1'])).toBe(true);
    expect(canEditAsset(DAM_MANAGER_ROLE, asset(), ['BRD-2'])).toBe(false);
    expect(canEditAsset(DAM_MANAGER_ROLE, asset({ status: 'Retired' }), ['BRD-1'])).toBe(false);
    expect(canEditAsset('Agency User', asset(), ['BRD-1'])).toBe(false);
    expect(canEditAsset('Agency User', asset({ status: 'Intake' }), ['BRD-1'])).toBe(true);
    expect(canEditAsset('CMO', asset(), ['BRD-1'])).toBe(false);
  });

  it('keeps retirement with the DAM manager and variant approval with the template owner', () => {
    expect(canRetireAsset(DAM_MANAGER_ROLE, asset(), ['BRD-1'])).toBe(true);
    expect(canRetireAsset('Campaign Manager', asset(), ['BRD-1'])).toBe(false);
    expect(canRetireAsset(DAM_MANAGER_ROLE, asset({ status: 'Retired' }), ['BRD-1'])).toBe(false);
    expect(canApproveVariant('Brand Manager', 'BRD-1', ['BRD-1'])).toBe(true);
    expect(canApproveVariant('Brand Manager', 'BRD-2', ['BRD-1'])).toBe(false);
    expect(canApproveVariant('Content Manager', 'BRD-1', ['BRD-1'])).toBe(false);
  });

  it('lets creative operations edit enterprise templates and their own brands', () => {
    expect(canEditTemplate(CREATIVE_OPS_ROLE, { brandId: '' }, [])).toBe(true);
    expect(canEditTemplate(CREATIVE_OPS_ROLE, { brandId: 'BRD-1' }, ['BRD-1'])).toBe(true);
    expect(canEditTemplate(CREATIVE_OPS_ROLE, { brandId: 'BRD-2' }, ['BRD-1'])).toBe(false);
    expect(canEditTemplate('Brand Manager', { brandId: '' }, ['BRD-1'])).toBe(false);
  });

  it('keeps sharing with the DAM manager', () => {
    expect(canShareAsset(DAM_MANAGER_ROLE)).toBe(true);
    expect(canShareAsset('Agency User')).toBe(false);
  });

  it('keeps lapsed assets from designers and channel roles', () => {
    expect(seesLapsedAssets('Content Manager')).toBe(true);
    expect(seesLapsedAssets('Agency User')).toBe(false);
    expect(seesLapsedAssets('Campaign Manager')).toBe(false);
  });
});

describe('the mounted page', () => {
  const db = getPackDB('default');
  const market = getBrandMarketSeed('default');
  const creative = getChannelCreativeSeed('default');
  const seed = getDamSeed('default');
  const usage = buildUsageIndex(db);
  const expiredClaim = market.claims.find((c) => c.status === 'Expired') as Claim;
  const heldId = (creative.assets.find((a) => a.expiryDate === '') as ManagedAsset).id;
  const heldBrand = (creative.assets.find((a) => a.expiryDate === '') as ManagedAsset).brandId;
  const expiredAsset = creative.assets.find((a) => a.status === 'Expired' && a.brandId === heldBrand) as ManagedAsset;
  const brandClaim = market.claims.find((c) => c.brandId === heldBrand && c.status === 'Approved') as Claim;
  const seededRetirement = seed.retirements[0];
  const linkedLive = (id: string) => campaignsUsing(id, usage, db.campaigns).filter((c) => isLiveCampaign(c));
  const approvedInBrand = creative.assets.filter((a) => a.status === 'Approved' && a.brandId === heldBrand && !a.shared);
  /* Live, owned by the Campaign Manager, and not the seeded retirement. */
  const liveAsset = approvedInBrand.find((a) => linkedLive(a.id).length > 0 && a.id !== seededRetirement.assetId) as ManagedAsset;
  const unusedAsset = approvedInBrand.find((a) => campaignsUsing(a.id, usage, db.campaigns).length === 0) as ManagedAsset;
  const versionedAsset = approvedInBrand.find((a) => a.version >= 2 && a.id !== liveAsset.id) as ManagedAsset;
  const citingVersion = seed.versions.find((v) => v.content.claimIds.includes(expiredClaim.id)) as AssetVersion;
  const consumerTemplate = seed.templates[1];
  const brandScope: Scope = { brandId: heldBrand };

  const view = {} as {
    assets: DamAsset[];
    versions: AssetVersion[];
    reviews: AssetReview[];
    templates: VariantTemplate[];
    variants: AssetVariant[];
    retirements: RetirementRecord[];
    claims: Claim[];
    addRetirement: (record: RetirementRecord) => void;
    setClaim: (id: string, patch: Partial<Claim>) => void;
  };

  function Probe() {
    const retirements = useCollection<RetirementRecord>(DAM_COLLECTIONS.retirements, seed.retirements);
    const claims = useCollection<Claim>(BRAND_COLLECTIONS.claims, market.claims);
    view.assets = useCollection<DamAsset>(CREATIVE_COLLECTIONS.assets, creative.assets).records;
    view.versions = useCollection<AssetVersion>(DAM_COLLECTIONS.versions, seed.versions).records;
    view.reviews = useCollection<AssetReview>(DAM_COLLECTIONS.reviews, seed.reviews).records;
    view.templates = useCollection<VariantTemplate>(DAM_COLLECTIONS.templates, seed.templates).records;
    view.variants = useCollection<AssetVariant>(DAM_COLLECTIONS.variants, seed.variants).records;
    view.retirements = retirements.records;
    view.claims = claims.records;
    view.addRetirement = (record) => retirements.createIn(record);
    view.setClaim = (id, patch) => claims.updateIn(id, patch);
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = DAM_MANAGER_ROLE, scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(DamPage) }), h(Probe))))),
      ) as never,
    );
  };
  /* The store writes on the next effect, so a second role reads what the first one saved. */
  const remount = (path: string, role: AppRole, scope: Scope = {}) => {
    cleanup();
    return mount(path, role, scope);
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));
  const openTab = (name: string | RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
  /**
   * DAM-002 changed the decide dialog: Approve on a review with an open conflict asks
   * why, in the shared confirm, before it signs. Without a conflict it signs at once.
   */
  const approve = () => {
    click('Approve');
    const confirm = screen.queryByTestId('decision-confirm');
    if (!confirm) return;
    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Conflict weighed and accepted' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
  };
  /** DAM-001: an asset with a claim is released by the Creative Lead and the VP of Brand together. */
  const releaseBySigners = (id: string) => {
    remount('/dam?tab=approval', 'Creative Lead' as AppRole);
    click(`Decide ${id}`);
    approve();
    expect(assetNow(id).status).toBe('Intake');
    remount('/dam?tab=approval', 'VP of Brand' as AppRole);
    click(`Decide ${id}`);
    approve();
    expect(assetNow(id).status).toBe('Approved');
  };
  const rowIds = (list: string) => screen.queryAllByTestId(`${list}-row`).map((r) => r.getAttribute('data-row-id'));
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const cards = () => screen.queryAllByTestId('dam-card').map((c) => c.getAttribute('data-row-id'));
  const picker = () => screen.queryAllByTestId('dam-picker-item').map((c) => c.getAttribute('data-row-id'));
  const dialog = () => screen.getByRole('dialog');
  const assetNow = (id: string) => view.assets.find((a) => a.id === id) as DamAsset;

  const fillRequired = (name: string, expiry = '2027-01-01') => {
    type('File name', name);
    /* DAM-005: the asset type is required, with no silent default. */
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    tick(db.regions[0].name);
    tick('Corporate web');
    tick(new RegExp(brandClaim.id));
    type('Usage rights', 'Worldwide, all media');
    if (expiry) type('Expiry date', expiry);
  };

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('shell', () => {
    it('shows the scope, the role mapping, a link to the asset library and the upload action', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      const brand = db.brands.find((b) => b.id === heldBrand)?.name as string;
      expect(screen.getByText(new RegExp(`^Scope: ${brand}`))).toBeInTheDocument();
      expect(screen.getByTestId('role-note')).toHaveTextContent('DAM manager');
      expect(screen.getByRole('link', { name: 'Open the asset library' })).toHaveAttribute('href', '/assets');
      expect(screen.getByRole('button', { name: 'Upload a master' })).toBeInTheDocument();
    });

    it('keeps the upload action from a role that cannot upload', () => {
      mount('/dam', 'CMO');
      expect(screen.queryByRole('button', { name: 'Upload a master' })).not.toBeInTheDocument();
      expect(screen.getByTestId('role-note')).toHaveTextContent('CMO');
    });

    it('shows governed tiles with a period, a refresh and a source', () => {
      mount('/dam', 'CMO');
      const tiles = screen.getAllByTestId('governed-tile');
      expect(tiles).toHaveLength(4);
      expect(tiles[0]).toHaveTextContent(String(pickableAssets(creative.assets).length));
      expect(tiles[1]).toHaveTextContent('Held in intake');
      expect(tiles[3]).toHaveTextContent('Seeded asset register');
    });
  });

  describe('FR-6.3.01 upload', () => {
    it('holds an upload with no expiry date in intake and never offers it to a channel', () => {
      mount('/dam?tab=intake', DAM_MANAGER_ROLE, brandScope);
      click('Upload a master');
      fillRequired('no-date.png', '');
      expect(screen.getByTestId('missing-note')).toHaveTextContent('Will be held in intake. Missing: expiry date.');
      click('Upload to intake');

      const made = view.assets[0];
      expect(made).toMatchObject({ name: 'no-date.png', status: 'Intake', expiryDate: '', version: 1 });
      expect(view.versions.find((v) => v.id === `${made.id}-V1`)).toBeDefined();
      expect(within(row('dam-intake', made.id)).getByTestId('dam-missing')).toHaveTextContent('expiry date');
      expect(within(row('dam-intake', made.id)).getByText('Held in intake')).toBeInTheDocument();

      remount('/dam?tab=picker', DAM_MANAGER_ROLE, brandScope);
      expect(picker()).not.toContain(made.id);
      expect(screen.getByTestId('dam-left-out')).toHaveTextContent(`${made.id} no-date.png: Held in intake: no expiry date`);
    });

    it('takes a complete upload through a clean check to full review, and into the picker once decided', () => {
      mount('/dam?tab=intake', 'Agency User');
      click('Upload a master');
      fillRequired('clean.png');
      expect(screen.getByTestId('missing-note')).toHaveTextContent('All required metadata is here');
      click('Upload to intake');

      const made = view.assets[0];
      expect(made.status).toBe('Intake');
      expect(within(row('dam-intake', made.id)).getByText('Ready for approval')).toBeInTheDocument();

      fireEvent.click(within(row('dam-intake', made.id)).getByRole('button', { name: `Open ${made.id}` }));
      openTab('Approval');
      expect(screen.getByTestId('dam-check')).toHaveTextContent('An asset with a claim cannot take the fast track.');
      click('Submit for approval');
      expect(assetNow(made.id).status).toBe('Intake');
      expect(view.reviews[0]).toMatchObject({ assetId: made.id, route: 'Full review', state: 'In review' });

      remount('/dam?tab=approval', FULL_REVIEWER_ROLE);
      click(`Decide ${made.id}`);
      click('Approve');
      expect(assetNow(made.id).status).toBe('Intake');
      releaseBySigners(made.id);

      remount('/dam?tab=picker', 'Agency User');
      expect(picker()).toContain(made.id);
    });

    it('holds a file for each missing field and shows the gap live', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      click('Upload a master');
      expect(screen.getByTestId('missing-note')).toHaveTextContent('market, channel, claim ID, usage rights, expiry date');
      tick(db.regions[0].name);
      expect(screen.getByTestId('missing-note')).not.toHaveTextContent('market');
    });

    it('shows errors by the field and in a summary, and keeps what was typed', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      click('Upload a master');
      type('Usage rights', 'kept');
      type('Expiry date', '2026-01-01');
      const before = view.assets.length;
      click('Upload to intake');
      /* DAM-005: the missing type is the third. */
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('3 items to fix');
      expect(within(dialog()).getAllByText('Name the file.')).toHaveLength(2);
      expect(within(dialog()).getAllByText('Choose the asset type.')).toHaveLength(2);
      expect(screen.getByLabelText('Usage rights')).toHaveValue('kept');
      expect(view.assets).toHaveLength(before);
    });

    it('keeps the shared corporate option with the DAM manager', () => {
      mount('/dam', 'Agency User');
      click('Upload a master');
      expect(screen.queryByRole('checkbox', { name: /Shared corporate asset/ })).not.toBeInTheDocument();
      remount('/dam', DAM_MANAGER_ROLE);
      click('Upload a master');
      expect(screen.getByRole('checkbox', { name: /Shared corporate asset/ })).toBeInTheDocument();
    });

    it('offers a brand only the channels and brands it may use', () => {
      mount('/dam', 'Agency User');
      click('Upload a master');
      const channels = within(screen.getByRole('group', { name: 'Channel' })).getAllByRole('checkbox').length;
      expect(channels).toBeGreaterThan(0);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Brand' }), { key: 'ArrowDown' });
      const held = db.stakeholders.find((s) => s.role === 'Agency User')?.brandIds ?? [];
      expect(screen.getAllByRole('option')).toHaveLength(held.length);
    });

    it('hides a B2B-only channel from a B2C brand (SC-09)', () => {
      const consumer = db.brands.find((b) => businessModelOf(b.id, getEnterpriseDB('default')) === 'B2C') as { id: string };
      mount('/dam', DAM_MANAGER_ROLE, { brandId: consumer.id });
      click('Upload a master');
      expect(screen.queryByRole('checkbox', { name: /Trade show/i })).not.toBeInTheDocument();
    });
  });

  describe('FR-4.2.02 the claim picker', () => {
    it('blocks selecting an expired claim with the expiry date shown, and saves without it', () => {
      mount('/dam', DAM_MANAGER_ROLE, { brandId: expiredClaim.brandId });
      click('Upload a master');
      type('File name', 'block.png');
      const box = screen.getByRole('checkbox', { name: new RegExp(expiredClaim.id) });
      fireEvent.click(box);

      expect(box).not.toBeChecked();
      const date = fmtDate(expiredClaim.expiresOn);
      expect(within(dialog()).getByRole('alert')).toHaveTextContent(`${expiredClaim.id} expired on ${date} and cannot be selected.`);
      expect(within(dialog()).getByText(`Expiry date ${date}`)).toBeInTheDocument();

      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getAllByRole('option')[0]);
      click('Upload to intake');
      expect(view.assets[0]).toMatchObject({ name: 'block.png', claimIds: [] });
    });

    it('blocks a withdrawn claim too', () => {
      const withdrawn = market.claims.find((c) => c.status === 'Withdrawn') as Claim;
      mount('/dam', DAM_MANAGER_ROLE, { brandId: withdrawn.brandId });
      click('Upload a master');
      const box = screen.getByRole('checkbox', { name: new RegExp(withdrawn.id) });
      fireEvent.click(box);
      expect(box).not.toBeChecked();
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('was withdrawn');
    });

    it('blocks an expired claim in the metadata form of an existing asset as well', () => {
      const brand = creative.assets.find((a) => a.brandId === expiredClaim.brandId && a.status === 'Approved') as ManagedAsset;
      mount(`/dam?asset=${brand.id}`, DAM_MANAGER_ROLE);
      const box = within(dialog()).getByRole('checkbox', { name: new RegExp(expiredClaim.id) });
      fireEvent.click(box);
      expect(box).not.toBeChecked();
      expect(within(dialog()).getByRole('alert')).toHaveTextContent(fmtDate(expiredClaim.expiresOn));
    });
  });

  describe('Approval', () => {
    it('blocks the fast track on a conflict: full review, out of channels until the legal reviewer approves', () => {
      mount(`/dam?tab=intake&asset=${heldId}`, DAM_MANAGER_ROLE, brandScope);
      openTab('Approval');
      expect(screen.getByTestId('dam-submit-block')).toHaveTextContent('Held in intake. Missing: expiry date.');
      expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();

      openTab('Details');
      type('Expiry date', '2027-03-01');
      click('Save new version');
      const version = assetNow(heldId).version;
      expect(view.versions.find((v) => v.assetId === heldId && v.version === version)?.content.expiryDate).toBe('2027-03-01');

      openTab('Approval');
      expect(screen.getByTestId('dam-check')).toHaveTextContent(/Fast track blocked by \d+ conflicts?\. Route: full review\./);
      click('Submit for approval');
      expect(view.reviews[0]).toMatchObject({ assetId: heldId, version, route: 'Full review', state: 'In review' });
      expect(assetNow(heldId).status).toBe('Intake');

      remount('/dam?tab=picker', DAM_MANAGER_ROLE, brandScope);
      expect(picker()).not.toContain(heldId);

      /* Report R06/N4 (merged): a conflict signs in order, Creative Lead, VP of Brand, then the
         legal reviewer (Claims Counsel), who releases it. The legal reviewer cannot go first. */
      remount('/dam?tab=approval', FULL_REVIEWER_ROLE);
      expect(row('dam-reviews', view.reviews[0].id)).toHaveTextContent('Full review');
      expect(screen.queryByRole('button', { name: `Decide ${heldId}` })).not.toBeInTheDocument();

      remount('/dam?tab=approval', 'Creative Lead' as AppRole);
      click(`Decide ${heldId}`);
      expect(screen.getByTestId('dam-review-conflicts').children.length).toBeGreaterThan(0);
      /* DAM-002: with an open conflict, Approve first asks why and signs nothing without a reason. */
      click('Approve');
      const confirm = screen.getByTestId('decision-confirm');
      expect(within(confirm).getByText(/^Approve with \d+ open conflicts?\?$/)).toBeInTheDocument();
      fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
      expect(view.reviews[0].signOffs ?? []).toEqual([]);
      fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Conflict weighed and accepted' } });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
      expect(assetNow(heldId).status).toBe('Intake');

      remount('/dam?tab=approval', 'VP of Brand' as AppRole);
      click(`Decide ${heldId}`);
      approve();
      /* Both signers in, still out of channels until the legal reviewer approves. */
      expect(assetNow(heldId).status).toBe('Intake');
      remount('/dam?tab=picker', DAM_MANAGER_ROLE, brandScope);
      expect(picker()).not.toContain(heldId);

      remount('/dam?tab=approval', FULL_REVIEWER_ROLE);
      click(`Decide ${heldId}`);
      approve();
      expect(assetNow(heldId).status).toBe('Approved');
      expect(view.reviews[0]).toMatchObject({ state: 'Approved', decidedByStakeholderId: expect.any(String) });
    });

    it('records the legal reviewer\'s Approve on an asset with a claim as a signature, still waiting on both (DAM-001)', () => {
      mount(`/dam?tab=intake&asset=${heldId}`, DAM_MANAGER_ROLE, brandScope);
      type('Expiry date', '2027-03-01');
      click('Save new version');
      openTab('Approval');
      click('Submit for approval');
      expect(assetNow(heldId).claimIds.length).toBeGreaterThan(0);

      /* Report R06/N4 (merged): this version has a conflict, so the legal reviewer signs last,
         as Claims Counsel, after the Creative Lead and the VP of Brand; each Approve before that
         is a signature that leaves the asset in review. */
      remount('/dam?tab=approval', FULL_REVIEWER_ROLE);
      expect(screen.queryByRole('button', { name: `Decide ${heldId}` })).not.toBeInTheDocument();

      remount('/dam?tab=approval', 'Creative Lead' as AppRole);
      click(`Decide ${heldId}`);
      approve();
      expect(assetNow(heldId).status).toBe('Intake');
      expect(view.reviews[0]).toMatchObject({ state: 'In review', decidedByStakeholderId: '', signOffs: [{ role: 'Creative Lead' }] });
      /* DAM-002: the row names the signer and who it still waits on. */
      expect(row('dam-reviews', view.reviews[0].id)).toHaveTextContent(/Signed by .+ · waiting on VP of Brand and Claims Counsel/);
      expect(screen.queryByRole('button', { name: `Decide ${heldId}` })).not.toBeInTheDocument();

      remount('/dam?tab=approval', 'VP of Brand' as AppRole);
      click(`Decide ${heldId}`);
      approve();
      expect(assetNow(heldId).status).toBe('Intake');
      expect(view.reviews[0].state).toBe('In review');
      expect(view.reviews[0].signOffs?.map((x) => x.role)).toEqual(['Creative Lead', 'VP of Brand']);
      expect(row('dam-reviews', view.reviews[0].id)).toHaveTextContent(/Signed by .+ · waiting on Claims Counsel/);
    });

    it('routes prohibited wording typed in the form to full review', () => {
      mount('/dam?tab=intake', DAM_MANAGER_ROLE, brandScope);
      click('Upload a master');
      fillRequired('wording.png');
      type('Asset text', 'Guaranteed results for everyone.');
      click('Upload to intake');
      const made = view.assets[0];
      fireEvent.click(within(row('dam-intake', made.id)).getByRole('button', { name: `Open ${made.id}` }));
      openTab('Approval');
      expect(screen.getByTestId('dam-check')).toHaveTextContent('Prohibited wording');
      click('Submit for approval');
      expect(view.reviews[0].route).toBe('Full review');
      expect(assetNow(made.id).status).toBe('Intake');
    });

    it('needs a note to send back, and the same version cannot be resubmitted', () => {
      mount(`/dam?tab=intake&asset=${heldId}`, DAM_MANAGER_ROLE, brandScope);
      type('Expiry date', '2027-03-01');
      click('Save new version');
      openTab('Approval');
      click('Submit for approval');

      /* Report R06/N4 (merged): with a conflict the Creative Lead decides first, so it sends back. */
      remount('/dam?tab=approval', 'Creative Lead' as AppRole);
      click(`Decide ${heldId}`);
      click('Send back');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Say what needs to change.');
      type('Note', 'Remove the persona.');
      click('Send back');
      expect(view.reviews[0]).toMatchObject({ state: 'Sent back', note: 'Remove the persona.' });

      remount(`/dam?tab=intake&asset=${heldId}`, DAM_MANAGER_ROLE, brandScope);
      openTab('Approval');
      expect(screen.getByTestId('dam-submit-block')).toHaveTextContent('was sent back');
      expect(screen.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
    });

    it('stops a reviewer approving a rolled-back version that cites an expired claim', () => {
      const id = citingVersion.assetId;
      mount(`/dam?asset=${id}`, DAM_MANAGER_ROLE);
      openTab('Versions');
      click(`Roll back to v${citingVersion.version}`);
      expect(assetNow(id).claimIds).toEqual([expiredClaim.id]);
      expect(assetNow(id).status).toBe('Intake');

      openTab('Approval');
      expect(screen.getByTestId('dam-check')).toHaveTextContent('Claim not selectable');
      click('Submit for approval');
      expect(view.reviews[0].route).toBe('Full review');

      /* Report R06/N4 (merged): the conflict puts the Creative Lead first in the signing order. */
      remount('/dam?tab=approval', 'Creative Lead' as AppRole);
      click(`Decide ${id}`);
      expect(screen.getByTestId('dam-approve-block')).toHaveTextContent(fmtDate(expiredClaim.expiresOn));
      expect(within(dialog()).getByRole('button', { name: 'Approve' })).toBeDisabled();
    });

    it('marks a review left behind by a later version as superseded, with nothing to decide', () => {
      mount(`/dam?tab=intake&asset=${heldId}`, DAM_MANAGER_ROLE, brandScope);
      type('Expiry date', '2027-03-01');
      click('Save new version');
      openTab('Approval');
      click('Submit for approval');
      const left = view.reviews[0];
      openTab('Details');
      type('Usage rights', 'Owned channels only');
      click('Save new version');
      remount('/dam?tab=approval', FULL_REVIEWER_ROLE);
      expect(within(row('dam-reviews', left.id)).getByText('Superseded')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `Decide ${heldId}` })).not.toBeInTheDocument();
    });

    it('offers the decision to the legal reviewer alone', () => {
      mount(`/dam?tab=intake&asset=${heldId}`, DAM_MANAGER_ROLE, brandScope);
      type('Expiry date', '2027-03-01');
      click('Save new version');
      openTab('Approval');
      click('Submit for approval');
      remount('/dam?tab=approval', DAM_MANAGER_ROLE, brandScope);
      expect(screen.queryByRole('button', { name: `Decide ${heldId}` })).not.toBeInTheDocument();
    });
  });

  describe('FR-6.3.02 library', () => {
    it('opens as a grid of placeholders with tags, status and version, and switches to a list', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      expect(cards().length).toBeGreaterThan(0);
      const card = screen.getAllByTestId('dam-card')[0];
      expect(within(card).getByTestId('media-thumb')).toBeInTheDocument();
      expect(card).toHaveTextContent(/v\d/);
      fireEvent.click(screen.getByRole('radio', { name: 'List view' }));
      expect(screen.queryAllByTestId('dam-card')).toHaveLength(0);
      expect(rowIds('dam-library').length).toBeGreaterThan(0);
      expect(within(screen.getAllByTestId('dam-library-row')[0]).getByTestId('media-thumb')).toBeInTheDocument();
    });

    it('shows an expired asset to the DAM manager with its status', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      expect(cards()).toContain(expiredAsset.id);
      const card = screen.getAllByTestId('dam-card').find((c) => c.getAttribute('data-row-id') === expiredAsset.id) as HTMLElement;
      expect(within(card).getByText('Expired')).toBeInTheDocument();
      expect(screen.queryByTestId('dam-hidden-note')).not.toBeInTheDocument();
    });

    it('hides an expired asset from other roles, says so, and opens nothing from a link', () => {
      mount(`/dam?asset=${expiredAsset.id}`, CREATIVE_OPS_ROLE);
      expect(cards()).not.toContain(expiredAsset.id);
      expect(screen.getByTestId('dam-hidden-note')).toHaveTextContent('Only the DAM manager (Content Manager) sees these.');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('SC-04: shows a one-brand user that brand and shared assets, and nothing else', () => {
      mount('/dam', 'Agency User');
      const held = db.stakeholders.find((s) => s.role === 'Agency User')?.brandIds ?? [];
      const expected = creative.assets
        .filter((a) => (a.shared || held.includes(a.brandId)) && !['Expired', 'Retired'].includes(a.status))
        .map((a) => a.id);
      expect(cards().sort()).toEqual(expected.sort());
      const other = creative.assets.find((a) => !a.shared && !held.includes(a.brandId)) as ManagedAsset;
      const shared = creative.assets.find((a) => a.shared && !held.includes(a.brandId) && a.status === 'Approved') as ManagedAsset;
      expect(cards()).not.toContain(other.id);
      expect(cards()).toContain(shared.id);
    });

    it('SC-04: opens nothing for a link to another brand asset', () => {
      const held = db.stakeholders.find((s) => s.role === 'Agency User')?.brandIds ?? [];
      const other = creative.assets.find((a) => !a.shared && !held.includes(a.brandId)) as ManagedAsset;
      mount(`/dam?asset=${other.id}`, 'Agency User');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('follows the scope switcher and keeps shared assets in it', () => {
      mount('/dam', 'CMO', brandScope);
      const expected = creative.assets.filter((a) => a.shared || a.brandId === heldBrand).map((a) => a.id);
      expect(cards().sort()).toEqual(expected.sort());
    });

    it('filters by market, channel, status and expiry', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      pick('Filter by expiry', 'Past expiry');
      expect(cards().length).toBeGreaterThan(0);
      expect(cards()).toContain(expiredAsset.id);
      expect(cards()).not.toContain(heldId);
      pick('Filter by expiry', 'No expiry date');
      expect(cards()).toEqual([heldId]);
      pick('Filter by expiry', 'Any expiry');
      pick('Filter by status', 'Held in intake');
      expect(cards()).toEqual([heldId]);
      pick('Filter by status', 'All statuses');
      const channel = creative.assets.find((a) => a.id === heldId)?.channelKinds[0] as string;
      const name = creative.channels.find((c) => c.kind === channel)?.name as string;
      pick('Filter by channel', name);
      expect(cards()).toContain(heldId);
      pick('Filter by market', db.regions[db.regions.length - 1].name);
      expect(cards()).not.toContain(heldId);
    });

    it('exports what is filtered and in scope from the grid, and from the list', () => {
      mount('/dam', 'CMO', brandScope);
      click('Export CSV');
      const rows = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      expect(rows).toHaveLength(cards().length);
      expect(Object.keys(rows[0])).toEqual(expect.arrayContaining(['Asset', 'Status', 'Version', 'Tags']));
      fireEvent.click(screen.getByRole('radio', { name: 'List view' }));
      click('Export CSV');
      expect(exportCsv).toHaveBeenCalledTimes(2);
    });

    it('saves a filter set and brings it back', () => {
      mount('/dam', DAM_MANAGER_ROLE, brandScope);
      pick('Filter by expiry', 'No expiry date');
      fireEvent.keyDown(screen.getByRole('button', { name: /Saved filters/ }), { key: 'Enter' });
      type('Filter set name', 'Undated');
      click('Save');
      expect(JSON.parse(localStorage.getItem('marcomm-views:default:dam.library') as string)[0].filters.expiry).toBe('none');
    });
  });

  describe('channel picker', () => {
    it('never offers expired or intake assets, and tells the DAM manager why', () => {
      mount('/dam?tab=picker', DAM_MANAGER_ROLE, brandScope);
      expect(picker().length).toBeGreaterThan(0);
      expect(picker()).not.toContain(expiredAsset.id);
      expect(picker()).not.toContain(heldId);
      expect(screen.getByTestId('dam-left-out')).toHaveTextContent(expiredAsset.id);
      expect(screen.getByTestId('dam-left-out')).toHaveTextContent(heldId);
    });

    it('matches the shared rule exactly', () => {
      mount('/dam?tab=picker', 'CMO', brandScope);
      const expected = pickableAssets(creative.assets, heldBrand).map((a) => a.id);
      expect(picker().sort()).toEqual(expected.sort());
    });

    it('shows no reasons to a role that cannot see lapsed assets', () => {
      mount('/dam?tab=picker', CREATIVE_OPS_ROLE, brandScope);
      expect(picker()).not.toContain(expiredAsset.id);
      expect(screen.queryByTestId('dam-left-out')).not.toBeInTheDocument();
    });

    it('narrows by channel', () => {
      mount('/dam?tab=picker', 'CMO', brandScope);
      pick('Channel', 'Corporate web');
      const expected = pickableAssets(creative.assets, heldBrand).filter((a) => a.channelKinds.includes('web')).map((a) => a.id);
      expect(picker().sort()).toEqual(expected.sort());
    });
  });

  describe('FR-6.3.03 versions', () => {
    const versionRows = () => screen.getAllByTestId('dam-version-row').map((r) => Number(r.getAttribute('data-version')));

    it('rolls back by creating a new version, leaving every old one in place', () => {
      const id = versionedAsset.id;
      const before = versionedAsset.version;
      mount(`/dam?asset=${id}`);
      openTab('Versions');
      expect(versionRows()).toEqual(Array.from({ length: before }, (_, i) => before - i));
      const oldContent = view.versions.find((v) => v.assetId === id && v.version === 1)?.content;

      click('Roll back to v1');

      expect(versionRows()[0]).toBe(before + 1);
      expect(versionRows()).toHaveLength(before + 1);
      expect(assetNow(id).version).toBe(before + 1);
      expect(assetNow(id).usageRights).toBe(oldContent?.usageRights);
      const made = view.versions.find((v) => v.assetId === id && v.version === before + 1);
      expect(made).toMatchObject({ rolledBackFrom: 1, note: 'Rolled back to version 1' });
      expect(view.versions.find((v) => v.assetId === id && v.version === 1)?.content).toEqual(oldContent);
    });

    it('makes a new version on each change, and keeps approval for a tag change', () => {
      const id = versionedAsset.id;
      const before = versionedAsset.version;
      mount(`/dam?asset=${id}`);
      type('Tags', 'Hero, Autumn');
      click('Save new version');
      expect(assetNow(id)).toMatchObject({ version: before + 1, status: 'Approved', tags: ['Hero', 'Autumn'] });
      type('Tags', 'Hero');
      click('Save new version');
      expect(assetNow(id).version).toBe(before + 2);
      expect(view.versions.filter((v) => v.assetId === id)).toHaveLength(before + 2);
    });

    it('makes no version when nothing changed', () => {
      const id = versionedAsset.id;
      mount(`/dam?asset=${id}`);
      const count = view.versions.length;
      click('Save new version');
      expect(view.versions).toHaveLength(count);
      expect(assetNow(id).version).toBe(versionedAsset.version);
    });

    it('reopens approval for a metadata change, which takes the asset out of pickers', () => {
      const id = versionedAsset.id;
      mount(`/dam?asset=${id}`);
      type('Usage rights', 'Owned channels only');
      click('Save new version');
      expect(assetNow(id).status).toBe('Intake');
      expect(pickableAssets(view.assets).map((a) => a.id)).not.toContain(id);
    });

    it('sends an approved asset to intake when its expiry date is removed', () => {
      const id = versionedAsset.id;
      mount(`/dam?asset=${id}`);
      type('Expiry date', '');
      click('Save new version');
      expect(assetNow(id)).toMatchObject({ status: 'Intake', expiryDate: '' });
      expect(pickableAssets(view.assets).map((a) => a.id)).not.toContain(id);
    });

    it('retires an old version after confirmation, and it can no longer be restored', () => {
      const id = versionedAsset.id;
      mount(`/dam?asset=${id}`);
      openTab('Versions');
      click('Retire v1');
      const confirm = screen.getByRole('alertdialog');
      fireEvent.click(within(confirm).getByRole('button', { name: 'Retire version' }));
      expect(view.versions.find((v) => v.assetId === id && v.version === 1)?.retiredOn).toBe(TODAY);
      expect(screen.queryByRole('button', { name: 'Roll back to v1' })).not.toBeInTheDocument();
    });

    it('offers no rollback to a role that cannot change the asset', () => {
      mount(`/dam?asset=${versionedAsset.id}`, 'CMO');
      openTab('Versions');
      expect(screen.getAllByTestId('dam-version-row').length).toBeGreaterThan(1);
      expect(screen.queryByRole('button', { name: /Roll back/ })).not.toBeInTheDocument();
      openTab('Details');
      expect(screen.getByTestId('dam-asset-summary')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save new version' })).not.toBeInTheDocument();
    });
  });

  describe('FR-6.3.04 variants', () => {
    const master = pickableAssets(creative.assets, consumerTemplate.brandId).find((a) => a.brandId === consumerTemplate.brandId) as ManagedAsset;
    const seededFlagged = seed.variants.find((v) => v.status === 'Flagged') as AssetVariant;
    const seededWaiting = seed.variants.find((v) => v.status === 'Waiting for approval') as AssetVariant;

    const startGenerator = (headline: string) => {
      pick('Master asset', new RegExp(`^${master.id} `));
      pick('Template', consumerTemplate.name);
      type('Headline', headline);
      type('Supporting line', 'Short line.');
      type('Call to action', 'Go');
    };

    it('flags an overflow before listing: flagged rows stay out of the approval list until fixed', () => {
      mount('/dam?tab=variants', CREATIVE_OPS_ROLE);
      const long = 'A headline that is far too long for the smallest size in this set, by some way';
      startGenerator(long);
      expect(screen.getAllByTestId('dam-fit').some((f) => f.textContent?.includes('over by'))).toBe(true);
      click('Generate variants');

      const made = view.variants.filter((v) => v.texts.headline === long);
      expect(made).toHaveLength(consumerTemplate.sizes.length);
      const flagged = made.filter((v) => v.status === 'Flagged');
      expect(flagged.length).toBeGreaterThan(0);
      const flaggedRows = screen.getAllByTestId('dam-flagged-row').map((r) => r.getAttribute('data-row-id'));
      const listed = rowIds('dam-variants');
      for (const v of flagged) {
        expect(flaggedRows).toContain(v.id);
        expect(listed).not.toContain(v.id);
      }
      for (const v of made.filter((x) => x.status !== 'Flagged')) expect(listed).toContain(v.id);

      click(`Fix ${flagged[0].id}`);
      fireEvent.change(within(dialog()).getByLabelText('Headline'), { target: { value: 'Short' } });
      click('Save and list');
      expect(view.variants.find((v) => v.id === flagged[0].id)).toMatchObject({ status: 'Waiting for approval', overflows: [] });
      expect(rowIds('dam-variants')).toContain(flagged[0].id);
    });

    it('lists every variant when the text fits', () => {
      mount('/dam?tab=variants', CREATIVE_OPS_ROLE);
      startGenerator('Short headline');
      click('Generate variants');
      const made = view.variants.filter((v) => v.texts.headline === 'Short headline');
      expect(made.map((v) => v.status)).toEqual(made.map(() => 'Waiting for approval'));
      expect(new Set(view.variants.map((v) => v.id)).size).toBe(view.variants.length);
    });

    it('needs a master, a template and the text', () => {
      mount('/dam?tab=variants', CREATIVE_OPS_ROLE);
      const before = view.variants.length;
      click('Generate variants');
      expect(screen.getAllByText('Choose a master asset.').length).toBeGreaterThan(0);
      expect(view.variants).toHaveLength(before);
    });

    it('offers only pickable masters', () => {
      mount('/dam?tab=variants', CREATIVE_OPS_ROLE, brandScope);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Master asset' }), { key: 'ArrowDown' });
      const options = screen.getAllByRole('option').map((o) => o.textContent);
      expect(options.some((o) => o?.startsWith(heldId))).toBe(false);
      expect(options.some((o) => o?.startsWith(expiredAsset.id))).toBe(false);
    });

    it('lets the template owner approve what is listed, and offers nothing on a flagged variant', () => {
      mount('/dam?tab=variants', TEMPLATE_OWNER_ROLE);
      expect(screen.queryByRole('button', { name: `Approve ${seededFlagged.id}` })).not.toBeInTheDocument();
      expect(rowIds('dam-variants')).not.toContain(seededFlagged.id);
      expect(screen.queryByRole('button', { name: /Fix/ })).not.toBeInTheDocument();
      click(`Approve ${seededWaiting.id}`);
      expect(view.variants.find((v) => v.id === seededWaiting.id)).toMatchObject({ status: 'Approved', decidedByStakeholderId: expect.any(String) });
    });

    it('does not offer approval to creative operations', () => {
      mount('/dam?tab=variants', CREATIVE_OPS_ROLE);
      expect(screen.queryByRole('button', { name: `Approve ${seededWaiting.id}` })).not.toBeInTheDocument();
    });

    it('lets creative operations add a template with sizes and text areas, with errors by the field', () => {
      mount('/dam?tab=variants', CREATIVE_OPS_ROLE);
      click('New template');
      click('Save template');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Name the template.');
      type('Template name', 'Shelf talker');
      type('Size 1 name', 'Shelf strip');
      type('Size 1 width', '600');
      type('Size 1 height', '200');
      type('Size 1 area 1 width', '500');
      type('Size 1 area 1 height', '100');
      type('Size 1 area 1 font', '20');
      expect(within(dialog()).getByText('Fits 200 characters')).toBeInTheDocument();
      click('Save template');
      const made = view.templates[0];
      expect(made).toMatchObject({ name: 'Shelf talker', brandId: '', ownerScope: 'Enterprise' });
      expect(made.sizes[0]).toMatchObject({ label: 'Shelf strip', width: 600, height: 200 });
      expect(rowIds('dam-templates')).toContain(made.id);
    });

    it('keeps template management from the template owner', () => {
      mount('/dam?tab=variants', TEMPLATE_OWNER_ROLE);
      expect(screen.queryByRole('button', { name: 'New template' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Generate variants' })).not.toBeInTheDocument();
    });
  });

  describe('FR-6.3.05 retirement', () => {
    const askOwners = (id: string) => {
      mount(`/dam?asset=${id}`);
      click('Retire asset');
      const confirm = screen.getByRole('alertdialog');
      expect(within(confirm).getByRole('button', { name: 'Ask campaign owners' })).toBeDisabled();
      fireEvent.change(within(confirm).getByLabelText(`Type ${id} to confirm`), { target: { value: id } });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Ask campaign owners' }));
    };

    it('requires the campaign owner to confirm: the asset stays until they do, then leaves pickers', () => {
      const id = liveAsset.id;
      askOwners(id);
      const record = view.retirements.find((r) => r.assetId === id) as RetirementRecord;
      expect(record.state).toBe('Waiting on owner');
      expect(record.confirmations.map((c) => c.campaignId).sort()).toEqual(linkedLive(id).map((c) => c.id).sort());
      expect(assetNow(id).status).toBe('Approved');

      remount('/dam?tab=retirement', DAM_MANAGER_ROLE);
      const waiting = within(row('dam-retirements', record.id));
      expect(waiting.queryByRole('button', { name: /^Confirm/ })).not.toBeInTheDocument();
      expect(waiting.getAllByText(/Only the campaign owner can confirm/).length).toBeGreaterThan(0);

      remount('/dam?tab=picker', CREATIVE_OPS_ROLE, brandScope);
      expect(picker()).toContain(id);

      remount('/dam?tab=retirement', CREATIVE_OPS_ROLE);
      for (const c of record.confirmations) {
        expect(assetNow(id).status).toBe('Approved');
        click(`Confirm ${id} for ${c.campaignId}`);
      }
      expect(assetNow(id).status).toBe('Retired');
      expect(view.retirements.find((r) => r.id === record.id)?.state).toBe('Retired');

      remount('/dam?tab=picker', CREATIVE_OPS_ROLE, brandScope);
      expect(picker()).not.toContain(id);
    });

    it('warns each running campaign that uses the retired asset', () => {
      const id = liveAsset.id;
      askOwners(id);
      remount('/dam?tab=retirement', CREATIVE_OPS_ROLE);
      const record = view.retirements.find((r) => r.assetId === id) as RetirementRecord;
      for (const c of record.confirmations) click(`Confirm ${id} for ${c.campaignId}`);
      for (const c of record.confirmations) {
        expect(row('dam-warnings', c.campaignId)).toHaveTextContent(`Uses retired asset ${id}`);
      }
    });

    it('keeps the asset when an owner declines, and it can be asked again', () => {
      const id = liveAsset.id;
      askOwners(id);
      remount('/dam?tab=retirement', CREATIVE_OPS_ROLE);
      const record = view.retirements.find((r) => r.assetId === id) as RetirementRecord;
      click(`Decline ${id} for ${record.confirmations[0].campaignId}`);
      expect(view.retirements.find((r) => r.id === record.id)?.state).toBe('Declined');
      expect(assetNow(id).status).toBe('Approved');
      remount(`/dam?asset=${id}`, DAM_MANAGER_ROLE);
      expect(screen.getByRole('button', { name: 'Retire asset' })).toBeEnabled();
    });

    it('retires at once, after confirmation, when no campaign uses the asset', () => {
      const id = unusedAsset.id;
      mount(`/dam?asset=${id}`);
      click('Retire asset');
      const confirm = screen.getByRole('alertdialog');
      fireEvent.click(within(confirm).getByRole('button', { name: 'Retire asset' }));
      expect(assetNow(id).status).toBe('Retired');
      expect(view.retirements[0]).toMatchObject({ assetId: id, state: 'Retired', confirmations: [] });
    });

    it('stops a second request while one is waiting', () => {
      mount(`/dam?asset=${seededRetirement.assetId}`);
      expect(screen.getByRole('button', { name: 'Retire asset' })).toBeDisabled();
    });

    it('keeps the action from every role but the DAM manager', () => {
      mount(`/dam?asset=${unusedAsset.id}`, CREATIVE_OPS_ROLE);
      expect(screen.queryByRole('button', { name: 'Retire asset' })).not.toBeInTheDocument();
    });

    it('lets the seeded owner answer the seeded request', () => {
      mount('/dam?tab=retirement', CREATIVE_OPS_ROLE);
      for (const c of seededRetirement.confirmations) click(`Confirm ${seededRetirement.assetId} for ${c.campaignId}`);
      expect(assetNow(seededRetirement.assetId).status).toBe('Retired');
    });

    it('retires the variants of a retired master', () => {
      const master = seed.variants[0].masterAssetId;
      const record = seed.retirements.find((r) => r.assetId === master) as RetirementRecord;
      expect(record).toBeDefined();
      mount('/dam?tab=retirement', CREATIVE_OPS_ROLE);
      for (const c of record.confirmations) click(`Confirm ${master} for ${c.campaignId}`);
      const made = view.variants.filter((v) => v.masterAssetId === master);
      expect(made.length).toBeGreaterThan(0);
      expect(made.every((v) => v.status === 'Retired')).toBe(true);
    });

    it('every live campaign owner can open the page, so each answers for themselves', () => {
      for (const campaign of db.campaigns.filter((c) => isLiveCampaign(c))) {
        const role = db.stakeholders.find((s) => s.id === campaign.ownerStakeholderId)?.role as AppRole;
        expect(canReachPath(role, '/dam'), `${campaign.id} owner ${role}`).toBe(true);
      }
    });

    it('keeps the CMO as a delegate only for an owner who cannot open the page', () => {
      const waiting = { ownerStakeholderId: 'STK-OWNER', decision: 'Waiting' as const };
      const cmo = { id: 'STK-CMO', role: 'CMO' as const };
      expect(ownerDecisionBlock(waiting, cmo, false)).toBeNull();
      expect(ownerDecisionBlock(waiting, cmo, true)).toContain('Only the campaign owner');
      expect(ownerDecisionBlock(waiting, { id: 'STK-OWNER', role: 'PR Manager' }, true)).toBeNull();
    });

    it('lists an asset as soon as its claim is withdrawn', () => {
      mount('/dam?tab=retirement', DAM_MANAGER_ROLE, brandScope);
      const before = rowIds('dam-retire-candidates');
      expect(before).not.toContain(unusedAsset.id);
      act(() => view.setClaim(unusedAsset.claimIds[0], { status: 'Withdrawn' }));
      remount('/dam?tab=retirement', DAM_MANAGER_ROLE, brandScope);
      expect(within(row('dam-retire-candidates', unusedAsset.id)).getByText('Claim withdrawn')).toBeInTheDocument();
    });

    it('shows what a claim expiry retires through the labelled simulated clock', () => {
      mount('/dam?tab=retirement', DAM_MANAGER_ROLE, brandScope);
      /* XC-013 (merged) dropped the "Simulated" tag beside the clock; the field keeps its
         "Simulated date" label and the note names today. */
      expect(screen.getByLabelText('Simulated date')).toHaveValue(TODAY);
      expect(screen.getByText(`Today is ${fmtDate(TODAY)}. This date only changes the list below.`)).toBeInTheDocument();
      click('Next claim expiry');
      const id = unusedAsset.id;
      expect(within(row('dam-retire-candidates', id)).getByText('Claim expired')).toBeInTheDocument();
      fireEvent.click(within(row('dam-retire-candidates', id)).getByRole('button', { name: `Retire ${id}` }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retire asset' }));
      expect(assetNow(id).status).toBe('Retired');
      expect(view.retirements[0].simulatedDate).not.toBe('');
      expect(row('dam-retirements', view.retirements[0].id)).toHaveTextContent('Simulated');
    });

    it('goes back to the demo clock', () => {
      mount('/dam?tab=retirement', DAM_MANAGER_ROLE, brandScope);
      const before = rowIds('dam-retire-candidates');
      click('Next claim expiry');
      click('Back to today');
      expect(rowIds('dam-retire-candidates')).toEqual(before);
      expect(screen.getByLabelText('Simulated date')).toHaveValue(TODAY);
    });

    it('warns a running campaign about an expired asset on the seed', () => {
      const pair = creative.assets
        .filter((a) => a.status === 'Expired')
        .flatMap((a) => campaignsUsing(a.id, usage, db.campaigns).filter((c) => !campaignEnded(c)).map((c) => ({ a, c })))[0];
      mount('/dam?tab=retirement', 'CMO');
      expect(row('dam-warnings', pair.c.id)).toHaveTextContent(`Uses expired asset ${pair.a.id}`);
    });
  });
});

describe('Pure helpers the page relies on', () => {
  it('reads a stage for each status', () => {
    expect(assetStage(asset({ status: 'Expired' }), [])).toBe('Expired');
    expect(assetStage(asset({ status: 'Retired' }), [])).toBe('Retired');
  });
});
