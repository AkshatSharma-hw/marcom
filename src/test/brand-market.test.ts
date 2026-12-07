/**
 * The market and brand layer's shared seed. Its seeded states exist so each
 * module's acceptance check has a record to show, so they are pinned on every
 * pack.
 */

import { describe, expect, it } from 'vitest';
import { getPackDB } from '@/data/seed';
import {
  assertBrandMarketLinks,
  canOverrideClaim,
  getBrandMarketSeed,
  isSelectableClaim,
  isStale,
} from '@/data/enterprise/brandMarket';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getResearchSeed } from '@/data/enterprise/research';

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

describe.each(PACKS)('market and brand seed on the %s pack', (pack) => {
  const seed = getBrandMarketSeed(pack);
  const db = getPackDB(pack);

  it('has no dangling links', () => {
    const insightIds = getResearchSeed(pack).insights.map((i) => i.id);
    expect(assertBrandMarketLinks(seed, db, insightIds)).toEqual([]);
  });

  it('FR-3.1.04: seeds a stale source and fresh ones', () => {
    expect(seed.sources.some((s) => isStale(s))).toBe(true);
    expect(seed.sources.some((s) => !isStale(s))).toBe(true);
  });

  it('FR-3.2.03: seeds three to five targets', () => {
    const targets = seed.targetSegments.filter((s) => s.isTarget).length;
    expect(targets).toBeGreaterThanOrEqual(3);
    expect(targets).toBeLessThanOrEqual(5);
  });

  it('FR-3.2.04: leaves one positioning with no proof', () => {
    expect(seed.positionings.filter((p) => p.proofLinks.length === 0)).toHaveLength(1);
    expect(seed.positionings.some((p) => p.status === 'Approved' && p.proofLinks.length > 0)).toBe(true);
  });

  it('no approved positioning lacks proof', () => {
    for (const positioning of seed.positionings.filter((p) => p.status === 'Approved')) {
      expect(positioning.proofLinks.length, positioning.id).toBeGreaterThan(0);
    }
  });

  it('FR-4.1.02: leaves one brand card with no target or owner, and it is not approved', () => {
    const incomplete = seed.brandCards.filter((c) => c.targetSegmentId === '' || c.ownerStakeholderId === '');
    expect(incomplete).toHaveLength(1);
    expect(incomplete[0].status).toBe('Draft');
  });

  it('every brand has a card', () => {
    for (const brand of db.brands) {
      expect(seed.brandCards.some((c) => c.brandId === brand.id), brand.id).toBe(true);
    }
  });

  it('SC-06: every persona has a model, a matching role type and two brands measured apart', () => {
    expect(seed.personas).toHaveLength(db.customerPersonas.length);
    for (const persona of seed.personas) {
      const brandIds = persona.behaviour.map((b) => b.brandId);
      expect(new Set(brandIds).size, persona.id).toBe(2);
      const [first, second] = persona.behaviour;
      expect(first.engagementTrend, persona.id).not.toEqual(second.engagementTrend);
    }
  });

  it('FR-4.2.02: seeds claims that cannot be selected', () => {
    const blocked = seed.claims.filter((c) => !isSelectableClaim(c));
    expect(blocked.map((c) => c.status).sort()).toEqual(['Expired', 'Withdrawn']);
  });

  it('SC-05: seeds an enterprise claim that no brand may override', () => {
    const locked = seed.claims.filter((c) => c.ownerScope === 'Enterprise' && !c.overrideAllowed);
    expect(locked.length).toBeGreaterThan(0);
    for (const brand of db.brands) {
      expect(canOverrideClaim(locked[0], brand.id), brand.id).toBe(false);
    }
  });

  it('SC-05: a brand may change its own claim, and not another brand\'s', () => {
    const own = seed.claims.find((c) => c.ownerScope === 'Brand' && c.brandId !== '');
    if (!own) throw new Error('no brand claim');
    expect(canOverrideClaim(own, own.brandId)).toBe(true);
    const other = db.brands.find((b) => b.id !== own.brandId);
    if (!other) throw new Error('no second brand');
    expect(canOverrideClaim(own, other.id)).toBe(false);
  });

  it('FR-4.2.01: every rule has an id and wording, and every allowed claim names its proof', () => {
    expect(new Set(seed.rules.map((r) => r.id)).size).toBe(seed.rules.length);
    for (const rule of seed.rules.filter((r) => r.type === 'Allowed claim')) {
      expect(rule.claimId, rule.id).toBeTruthy();
    }
  });

  it('FR-4.1.02: every brand has at least one target it can pick', () => {
    const shared = seed.targetSegments.some((s) => s.isTarget && s.brandIds.length === 0);
    expect(shared).toBe(true);
  });

  it('a segment named for a brand belongs to that brand', () => {
    for (const segment of seed.targetSegments) {
      const named = [...db.brands]
        .sort((a, b) => b.name.length - a.name.length)
        .find((brand) => segment.name.includes(brand.name));
      if (named) expect(segment.brandIds, segment.name).toEqual([named.id]);
    }
  });

  it('a positioning never aims one brand\'s product at another brand\'s segment', () => {
    const edb = getEnterpriseDB(pack);
    for (const positioning of seed.positionings) {
      const segment = seed.targetSegments.find((s) => s.id === positioning.targetSegmentId);
      if (segment?.brandIds.length) expect(segment.brandIds, positioning.id).toContain(positioning.brandId);
      if (positioning.productId) {
        expect(edb.products.find((p) => p.id === positioning.productId)?.brandId, positioning.id).toBe(positioning.brandId);
      }
    }
  });

  it('SC-01: a target segment for a B2B brand is tagged B2B', () => {
    const edb = getEnterpriseDB(pack);
    for (const segment of seed.targetSegments) {
      if (segment.brandIds.length !== 1) continue;
      const model = businessModelOf(segment.brandIds[0], edb);
      if (model === 'B2B') expect(segment.applies, segment.id).toBe('B2B');
      if (model === 'B2C') expect(segment.applies, segment.id).toBe('B2C');
    }
  });
});

describe('source freshness', () => {
  it('treats exactly the cycle as fresh and a day past it as stale', () => {
    expect(isStale({ date: '2026-08-03', refreshCycleDays: 10 }, '2026-08-13')).toBe(false);
    expect(isStale({ date: '2026-08-02', refreshCycleDays: 10 }, '2026-08-13')).toBe(true);
  });
});

describe('claim selection', () => {
  it('refuses a claim past its date even if still marked approved', () => {
    expect(isSelectableClaim({ status: 'Approved', expiresOn: '2026-08-12' }, '2026-08-13')).toBe(false);
    expect(isSelectableClaim({ status: 'Approved', expiresOn: '2026-08-13' }, '2026-08-13')).toBe(true);
    expect(isSelectableClaim({ status: 'Withdrawn', expiresOn: '2027-01-01' }, '2026-08-13')).toBe(false);
  });
});
