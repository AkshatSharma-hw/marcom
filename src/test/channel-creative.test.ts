/**
 * The channel and creative layer's shared seed, pinned on every pack: its seeded
 * states exist so each module's acceptance check has a record to show.
 */

import { describe, expect, it } from 'vitest';
import { getPackDB } from '@/data/seed';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import {
  assertChannelCreativeLinks,
  canUseInPlan,
  getChannelCreativeSeed,
  missingAssetMetadata,
  pickableAssets,
  selectableChannels,
} from '@/data/enterprise/channelCreative';

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

describe.each(PACKS)('channel and creative seed on the %s pack', (pack) => {
  const seed = getChannelCreativeSeed(pack);
  const db = getPackDB(pack);

  it('has no dangling links', () => {
    const claimIds = getBrandMarketSeed(pack).claims.map((c) => c.id);
    expect(assertChannelCreativeLinks(seed, db, claimIds)).toEqual([]);
  });

  it('FR-5.1.01: seeds one channel with no PESO class, and it cannot be used', () => {
    const unclassified = seed.channels.filter((c) => !canUseInPlan(c));
    expect(unclassified).toHaveLength(1);
    expect(selectableChannels(seed.channels, 'mixed').map((c) => c.id)).not.toContain(unclassified[0].id);
  });

  it('SC-09: a B2C brand cannot select a trade show, and a B2B brand cannot select retail media', () => {
    expect(selectableChannels(seed.channels, 'B2C').map((c) => c.kind)).not.toContain('trade-show');
    expect(selectableChannels(seed.channels, 'B2B').map((c) => c.kind)).not.toContain('retail-media');
    expect(selectableChannels(seed.channels, 'B2B').map((c) => c.kind)).toContain('trade-show');
  });

  it('every seed asset is managed', () => {
    expect(seed.assets).toHaveLength(db.assets.length);
  });

  it('FR-6.3.01: holds an asset with no expiry date in intake', () => {
    const held = seed.assets.filter((a) => a.status === 'Intake');
    expect(held.length).toBeGreaterThan(0);
    expect(missingAssetMetadata(held[0])).toContain('expiry date');
  });

  it('FR-6.3.02: an expired or held asset never reaches a channel picker', () => {
    const offered = pickableAssets(seed.assets).map((a) => a.id);
    expect(offered.length).toBeGreaterThan(0);
    for (const asset of seed.assets.filter((a) => a.status !== 'Approved')) {
      expect(offered, asset.id).not.toContain(asset.id);
    }
  });

  it('SC-04: a brand sees its own assets and corporate ones only', () => {
    const brand = db.brands[1].id;
    for (const asset of pickableAssets(seed.assets, brand)) {
      expect(asset.shared || asset.brandId === brand, asset.id).toBe(true);
    }
  });

  it('every entry starts in a legal state with a source field set', () => {
    expect(seed.entries.length).toBeGreaterThan(0);
    for (const entry of seed.entries) {
      expect(entry.fields.title, entry.id).toBeTruthy();
      expect(entry.state === 'Published', entry.id).toBe(entry.publishedOn !== '');
    }
  });

  it('FR-6.2.03: seeds a draft entry', () => {
    expect(seed.entries.some((e) => e.state === 'Draft')).toBe(true);
  });
});

describe('asset rules', () => {
  const complete = {
    markets: ['REG-EMEA'],
    channelKinds: ['web'],
    claimIds: ['CLM-001'],
    usageRights: 'Worldwide',
    expiryDate: '2027-01-01',
  };

  it('FR-6.3.01: names each missing field, and passes when none is', () => {
    expect(missingAssetMetadata(complete)).toEqual([]);
    expect(missingAssetMetadata({ ...complete, markets: [], usageRights: ' ' })).toEqual(['market', 'usage rights']);
  });

  it('drops an approved asset the moment it passes its date', () => {
    const asset = {
      id: 'A',
      name: 'a',
      brandId: 'B',
      shared: false,
      personaIds: [],
      version: 1,
      status: 'Approved' as const,
      ...complete,
    };
    expect(pickableAssets([asset], undefined, '2027-01-01')).toHaveLength(1);
    expect(pickableAssets([asset], undefined, '2027-01-02')).toHaveLength(0);
  });
});
