/**
 * GRD-002, GRD-003 and GRD-004 on Meridian. The claim requests are the brands' own asks
 * (no software or security claim on a dish liquid), the library holds one real claim per
 * brand with the data set's two claims-register claims, and each claim is valid only
 * where its brand is sold.
 */

import { describe, expect, it, vi } from 'vitest';

import { assertBrandMarketLinks, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { emptyClaimDraft, getClaimRequestSeed, validateClaimRequest } from '@/data/enterprise/guardrailRequests';
import {
  claimBlockMessage, claimCategoriesBySide, claimCategoriesFor, getGuardrailsSeed, renewBlock, type ClaimRecord,
} from '@/data/enterprise/guardrails';
import { getEnterpriseDB } from '@/data/enterprise';
import { getResearchSeed } from '@/data/enterprise/research';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));

const PACK = 'cpg';
const db = getPackDB(PACK);
const market = getBrandMarketSeed(PACK);
const claims = market.claims as ClaimRecord[];
const claim = (id: string) => claims.find((c) => c.id === id) as ClaimRecord;
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const codes = (ids: readonly string[]) => ids.map((id) => db.regions.find((r) => r.id === id)?.code).join(', ');

describe('GRD-002: Meridian claim requests', () => {
  const requests = getClaimRequestSeed(PACK);

  it('seeds the four requests the brands asked for, worded as the data set words them', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(requests.map((r) => [r.id, r.brandId, r.category, r.wording, r.sourceRef])).toEqual([
      ['CRQ-001', brandId('Sparkle Dish'), 'Product benefits', 'Sparkle Dish removes dried-on grease in one wash (in-house soak test, 2026)', undefined],
      ['CRQ-002', brandId('Glow Pure'), 'Safety', 'Dermatologist tested', 'CL-2026-012'],
      ['CRQ-003', brandId('Hearth Tea'), 'Product benefits', 'Zero added sugar', 'CL-2026-013'],
      ['CRQ-004', brandId('Sparkle Dish'), 'Environmental', 'Sparkle Dish Refill Pouch uses 70% less plastic than the 750 ml bottle', undefined],
    ]);
    expect(requests.find((r) => r.id === 'CRQ-002')?.productId).toBe('PRD-GP-SER');
    expect(requests.find((r) => r.id === 'CRQ-004')?.productId).toBe('PRD-SD-REF');
    expect(requests.every((r) => r.status === 'In review')).toBe(true);
  });

  it('asks for no software claim and no Security category', () => {
    expect(requests.some((r) => r.category === 'Security' || r.category === 'Compliance')).toBe(false);
    expect(requests.some((r) => /encrypt|customer data|compliance audit|tax included/i.test(r.wording))).toBe(false);
  });

  it('hides the Security category for every Meridian brand, including mixed Sparkle Dish', () => {
    expect(claimCategoriesFor('mixed', PACK)).not.toContain('Security');
    /* GRD-008: comparative claims are a consumer category on Meridian too. */
    expect(claimCategoriesFor('B2C', PACK)).toEqual(['Product benefits', 'Safety', 'Pricing', 'Environmental', 'Comparative']);
    expect(claimCategoriesBySide(PACK).B2B).toEqual(['Performance', 'Compliance']);
    /* The rule is held in validation too, not only in the form's options. */
    const draft = { ...emptyClaimDraft(brandId('Sparkle Dish')), wording: 'Encrypts data', category: 'Security' as const, proofLink: '/research', markets: ['REG-GB'], expiresOn: '2027-12-31' };
    const errors = validateClaimRequest(draft, { claims, actorBrandIds: [draft.brandId], edb: getEnterpriseDB(PACK) });
    expect(errors.category).toBe('This category does not apply to the brand\'s business model.');
  });

  it('leaves the other packs\' categories as they were', () => {
    expect(claimCategoriesFor('B2B', 'default')).toEqual(['Performance', 'Security', 'Compliance']);
    expect(claimCategoriesFor('B2C', 'default')).toEqual(['Product benefits', 'Safety', 'Pricing']);
  });

  it('has no CLM-010 in the library', () => {
    expect(claims.map((c) => c.id)).not.toContain('CLM-010');
  });
});

describe('GRD-003: Meridian claim library', () => {
  it('holds one real claim per brand, with proof', () => {
    expect(['CLM-003', 'CLM-004', 'CLM-005', 'CLM-006', 'CLM-007'].map((id) => [id, claim(id).brandId, claim(id).wording, claim(id).status])).toEqual([
      ['CLM-003', brandId('Sparkle Dish'), 'Cuts through grease in cold water', 'Approved'],
      ['CLM-004', brandId('Glow Pure'), 'Dermatologist tested', 'In review'],
      ['CLM-005', brandId('Hearth Tea'), 'Zero added sugar', 'Under review'],
      ['CLM-006', brandId('Brightwash'), 'Keeps colours bright for 30 washes', 'Approved'],
      ['CLM-007', brandId('Silk Hair'), '62% less breakage after four weeks of use', 'Approved'],
    ]);
    for (const id of ['CLM-003', 'CLM-004', 'CLM-005', 'CLM-006', 'CLM-007']) expect(claim(id).proofLink).toMatch(/^\//);
    expect(claim('CLM-005').proofLink).toBe('/assets/AST-009');
    expect(claims.some((c) => /satisfaction than the category average/.test(c.wording))).toBe(false);
  });

  it('carries both claims-register ids, so a search finds them', () => {
    expect(claim('CLM-004')).toMatchObject({ sourceRef: 'CL-2026-012', category: 'Safety' });
    expect(claim('CLM-005')).toMatchObject({ sourceRef: 'CL-2026-013', reviewIncidentId: 'CRI-002' });
  });

  it('offers neither CL claim to a form until it is cleared, and says why', () => {
    expect(claimBlockMessage(claim('CLM-004'))).toBe('CLM-004 is in review until it is substantiated and cannot be selected.');
    expect(claimBlockMessage(claim('CLM-005'))).toBe('CLM-005 is under review while CRI-002 is active and cannot be selected.');
    expect(renewBlock(claim('CLM-004'))).toMatch(/in review/);
    expect(renewBlock(claim('CLM-009'))).toBeNull();
  });

  it('keeps every rule id and link: GRD-004 to GRD-008 prove CLM-003 to CLM-007', () => {
    const rules = market.rules.filter((r) => r.type === 'Allowed claim').map((r) => [r.id, r.claimId]);
    expect(rules).toEqual([['GRD-004', 'CLM-003'], ['GRD-005', 'CLM-004'], ['GRD-006', 'CLM-005'], ['GRD-007', 'CLM-006'], ['GRD-008', 'CLM-007']]);
    expect(assertBrandMarketLinks(market, db, getResearchSeed(PACK).insights.map((i) => i.id))).toEqual([]);
    expect(getGuardrailsSeed(PACK).assetClaims.find((o) => o.id === 'AST-003')?.claimIds).toEqual(['CLM-004']);
  });
});

describe('GRD-004: valid markets follow where each brand is sold', () => {
  it('Glow Pure IN, BR; Hearth Tea US; the corporate claim everywhere', () => {
    for (const c of claims.filter((x) => x.brandId === brandId('Glow Pure'))) expect(codes(c.markets)).toBe('IN, BR');
    for (const c of claims.filter((x) => x.brandId === brandId('Hearth Tea'))) expect(codes(c.markets)).toBe('US');
    expect(codes(claim('CLM-001').markets)).toBe('IN, GB, US, BR');
    expect(codes(claim('CLM-003').markets)).toBe('IN, GB, US, BR');
    expect(codes(claim('CLM-006').markets)).toBe('IN, GB');
    expect(codes(claim('CLM-007').markets)).toBe('IN, BR, US');
  });
});
