/**
 * M4.2 Brand Guardrails and Brand Health. Each acceptance check is proven on the
 * pure rules, the seeding on all four packs, and every block again through the
 * mounted page.
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BrandHealthTile } from '@/components/guardrails/BrandHealthTile';
import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import {
  BRAND_COLLECTIONS, getBrandMarketSeed, type Claim,
} from '@/data/enterprise/brandMarket';
import {
  claimFromRequest, emptyClaimDraft, getClaimRequestSeed, overrideDraft, validateClaimRequest,
  type ClaimRequest,
} from '@/data/enterprise/guardrailRequests';
import {
  BLANK_ASSET_CLAIMS, CLAIM_CATEGORIES, GUARDRAILS_COLLECTIONS, SEEDED_MISSING_RULE_ID, assetInScope, assetRoute,
  canApproveClaim, canChangeClaim, canEditRule, canEditStudy, canProposeClaim, canSetWeights, canSubmitAsset,
  checkAsset, claimApplies, claimBlockMessage, claimCategoriesFor, claimCategoryOf, claimInScope, claimStatusOf,
  claimsForBrand, danglingCitations, emptyRuleDraft, getGuardrailsSeed, overrideBlock, parseIdList, pickClaim,
  ruleBlockedTags, ruleFromDraft, ruleProofProblem, rulesForAsset, scanProhibitedWording, scopedBrandIds,
  validateAssetDraft, validateRenewal, validateRuleDraft,
  type AssetClaimsRecord, type ClaimRecord, type RuleRecord,
} from '@/data/enterprise/guardrails';
import {
  BRAND_MEASURES, brandHealthTileView, emptyStudyDraft, getBrandHealthSeed, indexHistory, marginOfError, studySeries,
  trendChange, trendChanges, validateStudyDraft, validateWeightDraft, weightChangeFor, weightDraftOf,
  type BrandStudy, type IndexWeights, type TrendPoint, type WeightChange,
} from '@/data/enterprise/guardrailsHealth';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { fmtDate } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import GuardrailsPage from '@/pages/GuardrailsPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

/* jsdom has no layout, so ResponsiveContainer would measure zero. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

/* Whole-page flows run many times slower when every core is busy. */
vi.setConfig({ testTimeout: 60_000 });

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

describe.each(PACKS)('M4.2 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const seed = getGuardrailsSeed(pack);
  const health = getBrandHealthSeed(pack);
  const requests = getClaimRequestSeed(pack);
  const context = { rules: market.rules, claims: market.claims };
  const assetOf = (o: AssetClaimsRecord) => db.assets.find((a) => a.id === o.id);
  const check = (o: AssetClaimsRecord) => checkAsset(assetOf(o) as { brandId: string }, o, context);

  it('seeds one clean asset, one citing a missing rule and one breaking a rule, all on live assets', () => {
    expect(seed.assetClaims).toHaveLength(3);
    expect(seed.assetClaims.every((o) => assetOf(o))).toBe(true);
    expect(new Set(seed.assetClaims.map((o) => o.id)).size).toBe(3);
    const [clean, missing, breaking] = seed.assetClaims;
    expect(check(clean)).toEqual([]);
    expect(assetRoute(check(clean)).route).toBe('Fast track');
    expect(clean.citedRuleIds.length).toBeGreaterThan(0);

    expect(missing.citedRuleIds).toContain(SEEDED_MISSING_RULE_ID);
    expect(market.rules.some((r) => r.id === SEEDED_MISSING_RULE_ID)).toBe(false);
    expect(check(missing).map((c) => c.kind)).toEqual(['Missing rule']);
    expect(danglingCitations(seed.assetClaims, market.rules)).toEqual([{ assetId: missing.id, ruleId: SEEDED_MISSING_RULE_ID }]);

    expect(check(breaking).map((c) => c.kind).sort()).toEqual(['Prohibited wording', 'Usage rule']);
    expect(assetRoute(check(breaking)).route).toBe('Full review');
  });

  it('has an asset form that offers the expired claim', () => {
    const expired = market.claims.find((c) => c.status === 'Expired') as Claim;
    expect(db.assets.some((a) => a.brandId === expired.brandId)).toBe(true);
    expect(claimsForBrand(market.claims, expired.brandId)).toContain(expired);
  });

  it('fills in every claim category for the business models the pack has', () => {
    for (const request of requests) {
      expect(db.brands.some((b) => b.id === request.brandId)).toBe(true);
      expect(claimCategoriesFor(businessModelOf(request.brandId, edb))).toContain(request.category);
      expect(request.status).toBe('In review');
    }
    expect(requests.map((r) => r.category).sort()).toEqual(['Compliance', 'Pricing', 'Safety', 'Security']);
    const shown = new Set([...market.claims.map((c) => claimCategoryOf(c, edb)), ...requests.map((r) => r.category)]);
    expect(shown.has('Performance')).toBe(true);
  });

  it('seeds a study per brand on real records, each with changes in and out of the interval', () => {
    expect(health.studies.map((s) => s.brandId).sort()).toEqual(db.brands.map((b) => b.id).sort());
    for (const study of health.studies) {
      expect(db.regions.some((r) => r.id === study.marketId)).toBe(true);
      const segment = market.targetSegments.find((s) => s.id === study.targetSegmentId);
      expect(segment).toBeDefined();
      expect(segment?.brandIds.length === 0 || segment?.brandIds.includes(study.brandId)).toBe(true);
      for (const measure of study.measures) {
        const series = studySeries(study, measure);
        expect(series.at(-1)?.date.slice(0, 7) < TODAY.slice(0, 7)).toBe(true);
        const changes = trendChanges(series);
        expect(changes).toHaveLength(1);
        expect(series.length - 1).toBeGreaterThan(changes.length);
      }
    }
  });

  it('seeds weights that add up to 100 and one logged change', () => {
    const [weights] = health.weights;
    expect(BRAND_MEASURES.reduce((sum, m) => sum + weights[m], 0)).toBe(100);
    expect(health.weightChanges).toHaveLength(1);
    expect(health.weightChanges[0].after).toEqual({ awareness: 30, consideration: 30, preference: 40 });
    expect(indexHistory(health.studies, weights)).toHaveLength(8);
  });

  it('is deterministic', () => {
    const study = health.studies[0];
    expect(studySeries(study, 'awareness')).toEqual(studySeries({ ...study }, 'awareness'));
    expect(getGuardrailsSeed(pack)).toBe(seed);
    expect(getBrandHealthSeed(pack)).toBe(health);
  });
});

describe('M4.2 rules', () => {
  const db = getPackDB('default');
  const edb = getEnterpriseDB('default');
  const market = getBrandMarketSeed('default');
  const seed = getGuardrailsSeed('default');
  const context = { rules: market.rules, claims: market.claims };
  const brandClaim = market.claims.find((c) => c.brandId === 'BRD-001') as Claim;
  const corporateLocked = market.claims.find((c) => c.ownerScope === 'Enterprise' && !c.overrideAllowed) as Claim;
  const corporateOpen = market.claims.find((c) => c.ownerScope === 'Enterprise' && c.overrideAllowed) as Claim;
  const expired = market.claims.find((c) => c.status === 'Expired') as Claim;
  const withdrawn = market.claims.find((c) => c.status === 'Withdrawn') as Claim;
  const overlay = (patch: Partial<AssetClaimsRecord> = {}) => ({ ...BLANK_ASSET_CLAIMS, ...patch });
  const asset = { brandId: 'BRD-001' };

  describe('roles', () => {
    it('maps the spec roles to app roles', () => {
      expect(canEditRule('Brand Manager', 'BRD-003', ['BRD-003'])).toBe(true);
      expect(canEditRule('Brand Manager', 'BRD-001', ['BRD-003'])).toBe(false);
      expect(canEditRule('Brand Manager', '', ['BRD-003'])).toBe(false);
      expect(canEditRule('CMO', '', [])).toBe(true);
      expect(canEditRule('Content Manager', 'BRD-003', ['BRD-003'])).toBe(false);
      expect(canApproveClaim('Legal/Compliance Reviewer')).toBe(true);
      expect(canApproveClaim('Brand Manager')).toBe(false);
      expect(canProposeClaim('Brand Manager')).toBe(true);
      expect(canEditStudy('Campaign Manager')).toBe(true);
      expect(canEditStudy('Brand Manager')).toBe(false);
      expect(canSetWeights('CMO')).toBe(true);
      expect(canSetWeights('Brand Manager')).toBe(false);
      expect(canSubmitAsset('Content Manager')).toBe(false);
    });
  });

  describe('scope', () => {
    const campaigns = db.campaigns;
    it('keeps corporate records in every brand scope', () => {
      const allowed = scopedBrandIds({ brandId: 'BRD-002' }, campaigns);
      expect(claimInScope(corporateLocked, allowed)).toBe(true);
      expect(claimInScope(brandClaim, allowed)).toBe(false);
    });

    it('reaches a business unit through its campaigns and narrows by market', () => {
      const unit = campaigns[0].businessUnitId;
      const allowed = scopedBrandIds({ businessUnitId: unit }, campaigns) as Set<string>;
      expect(allowed.has(campaigns[0].brandId)).toBe(true);
      expect(claimInScope({ brandId: 'BRD-002', markets: ['REG-AMER'] }, null, 'REG-APAC')).toBe(false);
      expect(assetInScope({ brandId: 'BRD-002' }, { marketIds: ['REG-AMER'] }, null, 'REG-APAC')).toBe(false);
      expect(assetInScope({ brandId: 'BRD-002' }, undefined, null, 'REG-APAC')).toBe(true);
    });
  });

  describe('FR-4.2.01 rule editor', () => {
    const ctx = { claims: market.claims, products: edb.products };

    it('needs wording and a condition', () => {
      const errors = validateRuleDraft(emptyRuleDraft('BRD-001'), ctx);
      expect(errors.wording && errors.condition).toBeTruthy();
    });

    it('needs a current approved proof for an allowed claim', () => {
      const draft = { ...emptyRuleDraft(expired.brandId), type: 'Allowed claim' as const, wording: 'x', condition: 'y' };
      expect(validateRuleDraft(draft, ctx).claimId).toContain('approved proof');
      expect(validateRuleDraft({ ...draft, claimId: expired.id }, ctx).claimId).toContain(fmtDate(expired.expiresOn));
      expect(validateRuleDraft({ ...draft, claimId: brandClaim.id }, ctx).claimId).toContain('another brand');
      expect(validateRuleDraft({ ...draft, claimId: corporateOpen.id }, ctx).claimId).toBeUndefined();
    });

    it('needs breaking tags on a usage rule so the check can apply it', () => {
      const draft = { ...emptyRuleDraft('BRD-001'), type: 'Usage rule' as const, wording: 'x', condition: 'y' };
      expect(validateRuleDraft(draft, ctx).blockedTags).toBeDefined();
      expect(validateRuleDraft({ ...draft, blockedTags: ['price-shown'] }, ctx).blockedTags).toBeUndefined();
    });

    it('holds a product to its brand', () => {
      const product = edb.products.find((p) => p.brandId !== 'BRD-001');
      const draft = { ...emptyRuleDraft('BRD-001'), wording: 'x', condition: 'y', productId: product?.id ?? '' };
      expect(validateRuleDraft(draft, ctx).productId).toBeDefined();
    });

    it('drops the fields that do not belong to the type', () => {
      const made = ruleFromDraft({ ...emptyRuleDraft(''), type: 'Prohibited claim', claimId: 'CLM-001', blockedTags: ['price-shown'], wording: ' x ', condition: ' y ' });
      expect(made).toMatchObject({ wording: 'x', condition: 'y', claimId: undefined, blockedTags: undefined });
    });

    it('reads the breaking tags of seeded usage rules from their wording', () => {
      const usage = market.rules.filter((r) => r.type === 'Usage rule');
      expect(usage.every((r) => ruleBlockedTags(r).length > 0)).toBe(true);
      expect(ruleBlockedTags(market.rules[0])).toEqual([]);
    });

    it('flags an asset citing a rule id with no matching rule', () => {
      const conflicts = checkAsset(asset, overlay({ citedRuleIds: ['GRD-999'] }), context);
      expect(conflicts).toMatchObject([{ kind: 'Missing rule', ruleId: 'GRD-999' }]);
      expect(danglingCitations([{ id: 'AST-1', citedRuleIds: ['GRD-999', 'GRD-001'] }], market.rules)).toEqual([{ assetId: 'AST-1', ruleId: 'GRD-999' }]);
    });

    it('flags a citation once its rule is deleted', () => {
      const cited = seed.assetClaims[0];
      const remaining = market.rules.filter((r) => r.id !== cited.citedRuleIds[0]);
      expect(danglingCitations([cited], remaining)).toHaveLength(1);
    });

    it('shares corporate rules and binds a product rule to its product', () => {
      const rules: RuleRecord[] = [
        { id: 'A', brandId: '', type: 'Usage rule', wording: '', condition: '' },
        { id: 'B', brandId: 'BRD-001', type: 'Usage rule', wording: '', condition: '' },
        { id: 'C', brandId: 'BRD-001', productId: 'PRD-1', type: 'Usage rule', wording: '', condition: '' },
        { id: 'D', brandId: 'BRD-002', type: 'Usage rule', wording: '', condition: '' },
      ];
      expect(rulesForAsset(rules, 'BRD-001').map((r) => r.id)).toEqual(['A', 'B']);
      expect(rulesForAsset(rules, 'BRD-001', 'PRD-1').map((r) => r.id)).toEqual(['A', 'B', 'C']);
      expect(rulesForAsset(rules, 'BRD-002').map((r) => r.id)).toEqual(['A', 'D']);
    });

    it('treats a citation of another brand\'s rule as a conflict', () => {
      const foreign = market.rules.find((r) => r.brandId === 'BRD-002') as RuleRecord;
      expect(checkAsset(asset, overlay({ citedRuleIds: [foreign.id] }), context)).toMatchObject([{ kind: 'Rule of another brand' }]);
    });

    it('reports a rule whose proof has lapsed', () => {
      const rule = { type: 'Allowed claim' as const, claimId: expired.id };
      expect(ruleProofProblem(rule, market.claims)).toContain(fmtDate(expired.expiresOn));
      expect(ruleProofProblem({ type: 'Allowed claim', claimId: 'CLM-999' }, market.claims)).toContain('not in the claim library');
      expect(ruleProofProblem({ type: 'Usage rule' }, market.claims)).toBeNull();
    });
  });

  describe('FR-4.2.02 claim library', () => {
    it('blocks selecting an expired claim and shows the expiry date', () => {
      const result = pickClaim([], expired);
      expect(result.claimIds).toEqual([]);
      expect(result.blocked).toContain(fmtDate(expired.expiresOn));
    });

    it('blocks a withdrawn claim, allows a current one, and always allows removal', () => {
      expect(pickClaim([], withdrawn).blocked).toContain('withdrawn');
      expect(pickClaim(['CLM-001'], brandClaim).claimIds).toEqual(['CLM-001', brandClaim.id]);
      expect(pickClaim([expired.id], expired)).toEqual({ claimIds: [], blocked: null });
    });

    it('counts an approved claim past its date as expired', () => {
      const lapsed = { ...brandClaim, expiresOn: '2026-01-01' };
      expect(claimStatusOf(lapsed)).toBe('Expired');
      expect(claimBlockMessage(lapsed)).toContain(fmtDate('2026-01-01'));
      expect(claimStatusOf(brandClaim)).toBe('Approved');
      expect(claimBlockMessage(brandClaim)).toBeNull();
    });

    it('sets applicability per market and persona', () => {
      const claim = { markets: ['REG-AMER'], personaIds: ['P1'] };
      expect(claimApplies(claim, 'REG-AMER', 'P1')).toBe(true);
      expect(claimApplies(claim, 'REG-AMER', 'P2')).toBe(false);
      expect(claimApplies(claim, 'REG-APAC', 'P1')).toBe(false);
      expect(claimApplies({ ...claim, personaIds: [] }, 'REG-AMER', 'P2')).toBe(true);
    });

    it('splits categories by business model, and a mixed brand gets both', () => {
      expect(claimCategoriesFor('B2B')).toEqual(['Performance', 'Security', 'Compliance']);
      expect(claimCategoriesFor('B2C')).toEqual(['Product benefits', 'Safety', 'Pricing']);
      expect(claimCategoriesFor('mixed')).toHaveLength(6);
      expect(claimCategoryOf(corporateOpen, edb)).toBe('Compliance');
      const b2c = market.claims.find((c) => c.brandId === 'BRD-002') as Claim;
      expect(CLAIM_CATEGORIES.B2C).toContain(claimCategoryOf(b2c, edb));
    });

    it('needs a future expiry date to renew', () => {
      expect(validateRenewal(TODAY)).toBeDefined();
      expect(validateRenewal('2027-01-01')).toBeUndefined();
    });

    it('validates a proposal field by field', () => {
      const ctx = { claims: market.claims, actorBrandIds: ['BRD-003'], edb };
      const errors = validateClaimRequest(emptyClaimDraft('BRD-001'), ctx);
      expect(errors.brandId && errors.wording && errors.category && errors.proofLink && errors.markets && errors.expiresOn).toBeTruthy();
      const wrongModel = { ...emptyClaimDraft('BRD-003'), category: 'Security' as const };
      expect(validateClaimRequest(wrongModel, ctx).category).toContain('business model');
    });
  });

  describe('SC-05 override', () => {
    const ctx = { claims: market.claims, actorBrandIds: ['BRD-003'], edb };

    it('blocks overriding an enterprise claim without permission', () => {
      expect(overrideBlock(corporateLocked, 'BRD-003')).toContain('does not allow an override');
      const draft = { ...overrideDraft(corporateLocked, 'BRD-003', edb), wording: 'Reworded', category: 'Pricing' as const };
      expect(validateClaimRequest(draft, ctx).override).toContain(corporateLocked.id);
    });

    it('lets a brand override where the owner allows it, or its own claim', () => {
      expect(overrideBlock(corporateOpen, 'BRD-003')).toBeNull();
      const own = market.claims.find((c) => c.brandId === 'BRD-003' && c.status === 'Approved') as Claim;
      expect(overrideBlock(own, 'BRD-003')).toBeNull();
      expect(overrideBlock(own, 'BRD-002')).not.toBeNull();
    });

    it('requires new wording', () => {
      const same = { ...overrideDraft(corporateOpen, 'BRD-003', edb), category: 'Pricing' as const };
      expect(validateClaimRequest(same, ctx).wording).toContain('Change the wording');
    });

    it('re-checks at approval, because the owner may have locked the claim', () => {
      const request = {
        ...overrideDraft(corporateOpen, 'BRD-003', edb), category: 'Pricing' as const, id: 'CRQ-9',
        requestedByStakeholderId: 'S', requestedOn: TODAY, status: 'In review' as const,
      } as ClaimRequest;
      expect(claimFromRequest(request, market.claims).claim).toMatchObject({ ownerScope: 'Brand', brandId: 'BRD-003', overridesClaimId: corporateOpen.id });
      const locked = market.claims.map((c) => (c.id === corporateOpen.id ? { ...c, overrideAllowed: false } : c));
      expect(claimFromRequest(request, locked)).toMatchObject({ claim: null });
    });

    it('replaces the enterprise claim for that brand only', () => {
      const override: ClaimRecord = { ...corporateOpen, id: 'CLM-900', brandId: 'BRD-003', ownerScope: 'Brand', overridesClaimId: corporateOpen.id };
      const claims = [...market.claims, override];
      expect(claimsForBrand(claims, 'BRD-003').map((c) => c.id)).not.toContain(corporateOpen.id);
      expect(claimsForBrand(claims, 'BRD-003').map((c) => c.id)).toContain('CLM-900');
      expect(claimsForBrand(claims, 'BRD-002').map((c) => c.id)).toContain(corporateOpen.id);
    });

    it('holds a lead to SC-05 on applicability too, while legal may always change it', () => {
      expect(canChangeClaim('Brand Manager', corporateLocked, ['BRD-003'])).toBe(false);
      expect(canChangeClaim('Brand Manager', corporateOpen, ['BRD-003'])).toBe(true);
      expect(canChangeClaim('Legal/Compliance Reviewer', corporateLocked, [])).toBe(true);
      expect(canChangeClaim('Content Manager', corporateOpen, ['BRD-003'])).toBe(false);
    });
  });

  describe('FR-4.2.03 asset rule check', () => {
    it('routes a clean asset to the fast track', () => {
      expect(assetRoute([])).toEqual({ route: 'Fast track', fastTrackBlocked: false, reason: 'No conflicts with the rules.' });
    });

    it('blocks the fast track on any conflict and routes to full review', () => {
      const route = assetRoute([{ kind: 'Usage rule', message: 'x' }]);
      expect(route).toMatchObject({ route: 'Full review', fastTrackBlocked: true });
      expect(route.reason).toContain('1 conflict');
    });

    it('finds each kind of claim conflict', () => {
      const kinds = (patch: Partial<AssetClaimsRecord>, brandId = 'BRD-001') =>
        checkAsset({ brandId }, overlay(patch), context).map((c) => c.kind);
      expect(kinds({ claimIds: ['CLM-999'] })).toEqual(['Unknown claim']);
      expect(kinds({ claimIds: [expired.id] }, expired.brandId)).toEqual(['Claim not selectable']);
      expect(kinds({ claimIds: [withdrawn.id] }, withdrawn.brandId)).toEqual(['Claim not selectable']);
      const foreign = market.claims.find((c) => c.brandId === 'BRD-002' && c.status === 'Approved') as Claim;
      expect(kinds({ claimIds: [foreign.id] })).toEqual(['Claim of another brand']);
    });

    it('holds a claim to its markets and personas', () => {
      const narrow: Claim = { ...brandClaim, markets: ['REG-AMER'], personaIds: ['P1'] };
      const ctx = { ...context, claims: [narrow], marketName: () => 'Asia Pacific', personaName: () => 'Sam' };
      const conflicts = checkAsset(asset, overlay({ claimIds: [narrow.id], marketIds: ['REG-APAC'], personaIds: ['P2'] }), ctx);
      expect(conflicts.map((c) => c.kind)).toEqual(['Market', 'Persona']);
      expect(conflicts[0].message).toContain('Asia Pacific');
      expect(conflicts[1].message).toContain('Sam');
      expect(checkAsset(asset, overlay({ claimIds: [narrow.id], marketIds: ['REG-AMER'], personaIds: ['P1'] }), ctx)).toEqual([]);
    });

    it('compares usage tags with the usage rules of the asset brand', () => {
      const conflicts = checkAsset(asset, overlay({ usageTags: ['boilerplate-edited', 'logo-clear-space-reduced'] }), context);
      expect(conflicts.map((c) => c.kind)).toEqual(['Usage rule', 'Usage rule']);
      const noLogoRule = checkAsset({ brandId: 'BRD-004' }, overlay({ usageTags: ['logo-clear-space-reduced'] }), context);
      expect(noLogoRule).toEqual([]);
    });

    it('flags a cited rule when its proof claim is withdrawn', () => {
      const [clean] = seed.assetClaims;
      const claimId = clean.claimIds[0];
      const pulled = market.claims.map((c) => (c.id === claimId ? { ...c, status: 'Withdrawn' as const } : c));
      const asset0 = db.assets.find((a) => a.id === clean.id) as { brandId: string };
      expect(checkAsset(asset0, clean, { ...context, claims: pulled }).map((c) => c.kind).sort()).toEqual(['Claim not selectable', 'Proof lapsed']);
    });

    it('scans text for prohibited wording, ignoring case, spacing and hyphens', () => {
      const hits = scanProhibitedWording('Our BEST-IN-CLASS range has guaranteed   results.', market.rules);
      expect(hits.map((h) => h.ruleId)).toEqual(['GRD-002', 'GRD-001']);
      expect(hits[0].found).toBe('BEST-IN-CLASS');
    });

    it('does not match inside a longer word, or text with no prohibited phrase', () => {
      const rules = [{ id: 'R', type: 'Prohibited claim' as const, wording: 'free' }];
      expect(scanProhibitedWording('A freedom to choose, carefree.', rules)).toEqual([]);
      expect(scanProhibitedWording('It is free.', rules)).toHaveLength(1);
      expect(scanProhibitedWording('Nothing to see here.', market.rules)).toEqual([]);
    });

    it('scans only prohibited rules', () => {
      const usage = market.rules.find((r) => r.type === 'Usage rule') as RuleRecord;
      expect(scanProhibitedWording(usage.wording, [usage])).toEqual([]);
    });

    it('lifts an "Unless" ban only for a current claim that proves the phrase', () => {
      const best: Claim = { ...brandClaim, id: 'CLM-950', wording: 'Rated best in class by an independent body.' };
      const ctx = { ...context, claims: [...market.claims, best] };
      const copy = 'We are best in class.';
      expect(checkAsset(asset, overlay({ copy }), ctx).map((c) => c.ruleId)).toEqual(['GRD-002']);
      expect(checkAsset(asset, overlay({ copy, claimIds: [best.id] }), ctx)).toEqual([]);
      const lapsed = { ...ctx, claims: ctx.claims.map((c) => (c.id === best.id ? { ...c, expiresOn: '2026-01-01' } : c)) };
      expect(checkAsset(asset, overlay({ copy, claimIds: [best.id] }), lapsed).map((c) => c.kind)).toContain('Prohibited wording');
    });

    it('never lifts a flat ban, even for wording inside a claim', () => {
      const banned: Claim = { ...brandClaim, id: 'CLM-951', wording: 'Guaranteed results every time.' };
      const ctx = { ...context, claims: [...market.claims, banned] };
      expect(checkAsset(asset, overlay({ claimIds: [banned.id] }), ctx).map((c) => c.ruleId)).toEqual(['GRD-001']);
    });

    it('needs a market before submit and parses typed rule ids', () => {
      expect(validateAssetDraft(overlay()).marketIds).toBeDefined();
      expect(validateAssetDraft(overlay({ marketIds: ['REG-AMER'] }))).toEqual({});
      expect(parseIdList(' grd-001, GRD-002 GRD-001,')).toEqual(['GRD-001', 'GRD-002']);
    });
  });

  describe('FR-4.2.04 tracker', () => {
    const point = (value: number, ci = 3): TrendPoint => ({ period: `P${value}`, date: TODAY, value, ci, lower: value - ci, upper: value + ci });

    it('shows a change only when it falls outside the interval, with a note', () => {
      expect(trendChange(point(50), point(52.9))).toBeNull();
      expect(trendChange(point(50), point(53))).toBeNull();
      expect(trendChange(point(50), point(47))).toBeNull();
      const up = trendChange(point(50), point(53.1));
      expect(up).toMatchObject({ delta: 3.1 });
      expect(up?.note).toContain('+3.1 pts');
      expect(up?.note).toContain('outside the ±3.0 pt interval');
      expect(trendChange(point(50), point(46))?.delta).toBe(-4);
      expect(trendChange(undefined, point(50))).toBeNull();
    });

    it('derives the interval from the sample size', () => {
      expect(marginOfError(50, 1000)).toBe(3.1);
      expect(marginOfError(50, 4000)).toBeLessThan(marginOfError(50, 1000));
      const study = { id: 'BHS-X', cadence: 'Quarterly' as const, sampleSize: 400 };
      for (const p of studySeries(study, 'preference')) {
        expect(p.lower).toBeCloseTo(p.value - p.ci, 1);
        expect(p.upper).toBeCloseTo(p.value + p.ci, 1);
      }
    });

    it('covers the same span at every cadence, ending on a closed period', () => {
      const of = (cadence: BrandStudy['cadence']) => studySeries({ id: 'BHS-X', cadence, sampleSize: 900 }, 'awareness');
      expect(of('Monthly')).toHaveLength(24);
      expect(of('Quarterly')).toHaveLength(8);
      expect(of('Half-yearly')).toHaveLength(4);
      expect(of('Monthly').at(-1)).toMatchObject({ date: '2026-07-31' });
      expect(of('Quarterly').at(-1)).toMatchObject({ date: '2026-06-30', period: 'Q2 2026' });
      expect(of('Half-yearly').at(-1)).toMatchObject({ date: '2026-06-30', period: 'H1 2026' });
    });

    it('validates the study setup', () => {
      const errors = validateStudyDraft({ ...emptyStudyDraft('', ''), measures: [], sampleSize: '20' });
      expect(errors.name && errors.brandId && errors.marketId && errors.measures && errors.targetSegmentId && errors.provider && errors.sampleSize).toBeTruthy();
    });
  });

  describe('FR-4.2.05 index', () => {
    const { studies, weights: [weights] } = getBrandHealthSeed('default');

    it('combines the measures by weight, in full', () => {
      const study = studies[0];
      const only = indexHistory([study], { awareness: 100, consideration: 0, preference: 0 });
      const series = studySeries(study, 'awareness');
      expect(only.at(-1)?.value).toBeCloseTo(series.at(-1)?.value as number, 1);
      const blended = indexHistory([study], { awareness: 50, consideration: 50, preference: 0 }).at(-1)?.value as number;
      const consider = studySeries(study, 'consideration').at(-1)?.value as number;
      expect(blended).toBeCloseTo(((series.at(-1)?.value as number) + consider) / 2, 1);
    });

    it('re-bases the weights when no study runs a measure', () => {
      const narrow = { ...studies[0], measures: ['awareness'] as BrandStudy['measures'] };
      const history = indexHistory([narrow], weights);
      expect(history.at(-1)?.value).toBe(studySeries(narrow, 'awareness').at(-1)?.value);
    });

    it('recalculates the whole history and logs the change when a weight changes', () => {
      const before = indexHistory(studies, weights);
      const after = { awareness: 60, consideration: 20, preference: 20 };
      const next = indexHistory(studies, after);
      expect(next).toHaveLength(before.length);
      next.forEach((p, i) => expect(p.value).not.toBe(before[i].value));
      const change = weightChangeFor(weights, after, { studies, reason: ' Test ', actorId: 'S1', changedOn: 'T' });
      expect(change).toMatchObject({
        reason: 'Test',
        changedByStakeholderId: 'S1',
        changedOn: 'T',
        after,
        before: { awareness: 30, consideration: 30, preference: 40 },
        periodsRecalculated: before.length,
        indexBefore: before.at(-1)?.value,
        indexAfter: next.at(-1)?.value,
      });
    });

    it('validates a weight change', () => {
      const draft = { ...weightDraftOf(weights), reason: 'r' };
      expect(validateWeightDraft(draft, weights).total).toContain('at least one');
      expect(validateWeightDraft({ ...draft, awareness: '31' }, weights).total).toContain('101');
      expect(validateWeightDraft({ ...draft, awareness: '-1' }, weights).awareness).toBeDefined();
      expect(validateWeightDraft({ ...draft, awareness: '1.5' }, weights).awareness).toBeDefined();
      expect(validateWeightDraft({ ...draft, reason: ' ' }, { ...weights, awareness: 29 }).reason).toBeDefined();
      expect(validateWeightDraft({ ...draft, awareness: '40', preference: '30' }, weights)).toEqual({});
    });

    /* GRD-012, SCORE-006: the tile always compares the last two quarters, with the change in points. */
    it('builds a governed tile, with the trend over the last two quarters', () => {
      const view = brandHealthTileView(studies, weights);
      const history = indexHistory(studies, weights);
      expect(view.valueText).toBe(history.at(-1)?.value.toFixed(1));
      expect(view.unitLabel).toContain('per individual');
      expect(view.sourceLabel).toContain('Simulated');
      expect(view.periodLabel).toBe('Q2 2026');
      expect(view.lastRefreshAt).toContain('2026-06-30');
      expect(view.stale).toBe(false);
      /* SCORE-006: the change against the quarter before always shows; inside the interval it reads flat. */
      expect(view.trend?.text).toContain(`pts vs ${history.at(-2)?.period}`);
      expect(view.trend?.movement === 'flat').toBe(trendChange(history.at(-2), history.at(-1) as TrendPoint) === null);
      expect(brandHealthTileView([], weights)).toMatchObject({ valueText: 'No figure', status: 'No data yet', lastRefreshAt: null });
    });

    it('warns once the quarterly refresh is missed', () => {
      expect(brandHealthTileView(studies, weights, '2026-09-30').stale).toBe(false);
      expect(brandHealthTileView(studies, weights, '2026-10-15').stale).toBe(true);
    });
  });
});

describe('M4.2 through the mounted page', () => {
  const db = getPackDB('default');
  const market = getBrandMarketSeed('default');
  const seed = getGuardrailsSeed('default');
  const health = getBrandHealthSeed('default');
  const [clean, missing, breaking] = seed.assetClaims;
  const expired = market.claims.find((c) => c.status === 'Expired') as Claim;
  const expiredAsset = db.assets.find((a) => a.brandId === expired.brandId && !seed.assetClaims.some((o) => o.id === a.id)) as { id: string };
  const corporateLocked = market.claims.find((c) => c.ownerScope === 'Enterprise' && !c.overrideAllowed) as Claim;
  const corporateOpen = market.claims.find((c) => c.ownerScope === 'Enterprise' && c.overrideAllowed) as Claim;

  const view = {} as {
    rules: RuleRecord[];
    claims: ClaimRecord[];
    overlays: AssetClaimsRecord[];
    requests: ClaimRequest[];
    studies: BrandStudy[];
    weights: IndexWeights[];
    changes: WeightChange[];
  };

  function Probe() {
    view.rules = useCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules).records;
    view.claims = useCollection<ClaimRecord>(BRAND_COLLECTIONS.claims, market.claims).records;
    view.overlays = useCollection<AssetClaimsRecord>(GUARDRAILS_COLLECTIONS.assetClaims, seed.assetClaims).records;
    view.requests = useCollection<ClaimRequest>(GUARDRAILS_COLLECTIONS.claimRequests, getClaimRequestSeed('default')).records;
    view.studies = useCollection<BrandStudy>(GUARDRAILS_COLLECTIONS.studies, health.studies).records;
    view.weights = useCollection<IndexWeights>(GUARDRAILS_COLLECTIONS.weights, health.weights).records;
    view.changes = useCollection<WeightChange>(GUARDRAILS_COLLECTIONS.weightChanges, health.weightChanges).records;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}, page: ReactNode = h(GuardrailsPage)) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: page }), h(Probe))))),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const rowIds = (list: string) => screen.getAllByTestId(`${list}-row`).map((r) => r.getAttribute('data-row-id'));
  const dialog = () => screen.getByRole('dialog');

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
    it('shows the scope in the header, the role mapping and a link to the rulebook', () => {
      mount('/guardrails', 'Brand Manager', { brandId: 'BRD-003' });
      expect(screen.getByText(/^Scope: Volt/)).toBeInTheDocument();
      expect(screen.getByTestId('role-note')).toHaveTextContent('brand governance lead');
      expect(screen.getByRole('link', { name: /rulebook/i })).toHaveAttribute('href', '/rulebook');
    });

    it('hides the rulebook link from a role that cannot open it', () => {
      mount('/guardrails', 'Campaign Manager');
      expect(screen.queryByRole('link', { name: /rulebook/i })).not.toBeInTheDocument();
    });

    it('shows governed tiles with a period, a refresh and a source', () => {
      mount('/guardrails');
      const tiles = screen.getAllByTestId('governed-tile');
      expect(tiles).toHaveLength(4);
      expect(tiles[0]).toHaveTextContent('Brand health index');
      expect(tiles[0]).toHaveTextContent('Simulated tracker series');
      expect(tiles[3]).toHaveTextContent('Assets with conflicts');
      expect(tiles[3]).toHaveTextContent('2');
    });
  });

  describe('FR-4.2.01 rule editor', () => {
    it('lets the lead add a brand rule with an id assets can cite', () => {
      mount('/guardrails', 'Brand Manager', { brandId: 'BRD-003' });
      click('New rule');
      type('Wording', 'lowest price ever');
      type('Condition', 'Never.');
      click('Save rule');
      const made = view.rules.find((r) => r.wording === 'lowest price ever');
      expect(made).toMatchObject({ id: `GRD-${String(market.rules.length + 1).padStart(3, '0')}`, brandId: 'BRD-003', type: 'Prohibited claim' });
      expect(row('guardrails-rules', made?.id as string)).toBeInTheDocument();
    });

    it('shows errors by the field and in a summary, and keeps what was typed', () => {
      mount('/guardrails', 'Brand Manager', { brandId: 'BRD-003' });
      click('New rule');
      type('Wording', 'kept text');
      click('Save rule');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('1 item to fix');
      expect(within(dialog()).getAllByText('Say when the rule applies.')).toHaveLength(2);
      expect(screen.getByLabelText('Wording')).toHaveValue('kept text');
      expect(view.rules).toHaveLength(market.rules.length);
    });

    it('offers an allowed claim only approved, current proofs', () => {
      mount('/guardrails', 'Brand Manager', { brandId: 'BRD-003' });
      click('New rule');
      pick('Type', 'Allowed claim');
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Approved proof' }), { key: 'ArrowDown' });
      const options = screen.getAllByRole('option').map((o) => o.textContent);
      const withdrawn = market.claims.find((c) => c.status === 'Withdrawn') as Claim;
      expect(options.some((o) => o?.startsWith(withdrawn.id))).toBe(false);
      expect(options.some((o) => o?.startsWith(corporateOpen.id))).toBe(true);
    });

    it('keeps corporate rules and other brands read-only for the lead', () => {
      mount('/guardrails', 'Brand Manager');
      expect(within(row('guardrails-rules', 'GRD-001')).getByText('View only')).toBeInTheDocument();
      const own = market.rules.find((r) => r.brandId === 'BRD-003') as RuleRecord;
      expect(within(row('guardrails-rules', own.id)).getByRole('button', { name: `Edit ${own.id}` })).toBeInTheDocument();
    });

    it('lets the CMO edit a corporate rule', () => {
      mount('/guardrails', 'CMO');
      click('Edit GRD-001');
      type('Condition', 'Never, anywhere.');
      click('Save rule');
      expect(view.rules.find((r) => r.id === 'GRD-001')?.condition).toBe('Never, anywhere.');
    });

    it('gives a creative lead no way to edit', () => {
      mount('/guardrails', 'Content Manager');
      expect(screen.queryByRole('button', { name: 'New rule' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Edit GRD/ })).not.toBeInTheDocument();
    });

    it('flags the asset citing a missing rule', () => {
      mount('/guardrails');
      const banner = screen.getByTestId('dangling-citations');
      expect(banner).toHaveTextContent(missing.id);
      expect(banner).toHaveTextContent(SEEDED_MISSING_RULE_ID);
    });

    /* GRD-015: a claim rule an asset cites is retired through Claims Counsel, never deleted. */
    it('offers Retire, not Delete, on a cited claim rule, and counts the assets citing it', () => {
      mount('/guardrails');
      const cited = clean.citedRuleIds[0];
      expect(screen.queryByRole('button', { name: `Delete ${cited}` })).not.toBeInTheDocument();
      click(`Retire ${cited}`);
      const confirm = screen.getByTestId('decision-confirm');
      expect(confirm).toHaveTextContent('Assets that cite it: 1.');
      fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'The claim no longer runs anywhere.' } });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Retire' }));
      expect(view.rules.find((r) => r.id === cited)?.retirement).toMatchObject({ reason: 'The claim no longer runs anywhere.' });
      expect(screen.queryByTestId('dangling-citations')).not.toHaveTextContent(clean.id);
    });

    it('exports the scoped list', () => {
      mount('/guardrails', 'CMO', { brandId: 'BRD-004' });
      click('Export CSV');
      const [name, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(name).toBe('guardrails-rules.csv');
      expect(rows.map((r) => r['Rule id'])).toEqual(
        market.rules.filter((r) => r.brandId === '' || r.brandId === 'BRD-004').map((r) => r.id),
      );
    });
  });

  describe('FR-4.2.02 claim library', () => {
    it('searches the library and shows status, proof and markets', () => {
      mount('/guardrails?tab=claims');
      fireEvent.change(screen.getByLabelText('Search guardrails-claims'), { target: { value: 'withdrawn pending' } });
      const rows = rowIds('guardrails-claims');
      expect(rows).toHaveLength(1);
      const hit = row('guardrails-claims', rows[0] as string);
      expect(hit).toHaveTextContent('Withdrawn');
      /* GRD-014: the proof opens in a read-only sheet, never by navigating to /governance. */
      expect(within(hit).queryByRole('link', { name: 'Open proof' })).not.toBeInTheDocument();
      expect(within(hit).getByRole('button', { name: /^Open proof for / })).toBeInTheDocument();
      expect(hit).toHaveTextContent('AMER');
    });

    it('filters by status and by category', () => {
      mount('/guardrails?tab=claims');
      pick('Filter by statuses', 'Expired');
      expect(rowIds('guardrails-claims')).toEqual([expired.id]);
      pick('Filter by statuses', 'All statuses');
      pick('Filter by category', 'Compliance');
      expect(rowIds('guardrails-claims')).toEqual(expect.arrayContaining(['CLM-001', 'CLM-002']));
    });

    it('filters by scope, and region reaches the claim markets', () => {
      mount('/guardrails?tab=claims', 'CMO', { brandId: expired.brandId, regionId: 'REG-APAC' });
      const ids = rowIds('guardrails-claims');
      expect(ids).toContain('CLM-001');
      expect(ids).not.toContain(expired.id);
      expect(market.claims.filter((c) => ids.includes(c.id)).every((c) => c.markets.includes('REG-APAC'))).toBe(true);
    });

    /* GRD-001: this used to approve on Legal's one click. Legal now signs last of three. */
    it('lets the legal reviewer approve a request into the library once both signers have', () => {
      const seeded = getClaimRequestSeed('default');
      const signed = seeded.map((r) => (r.id === 'CRQ-001'
        ? { ...r, signOffs: [{ role: 'Creative Lead', stakeholderId: 'X-CL', on: TODAY }, { role: 'VP of Brand', stakeholderId: 'X-VP', on: TODAY }] }
        : r));
      localStorage.setItem('marcomm-store:default', JSON.stringify({ __v: 'v1', data: { [GUARDRAILS_COLLECTIONS.claimRequests]: signed }, audit: [] }));
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      /* GRD-005 via WF-003: the next signer reads "waiting on you". */
      expect(within(row('guardrails-requests', 'CRQ-001')).getByTestId('claim-route')).toHaveTextContent('Signed by Creative Lead and VP of Brand, waiting on you');
      click('Approve CRQ-001');
      /* XC-004: the confirm shows the wording, the proof, the markets and the expiry. */
      expect(screen.getByTestId('claim-approve-facts')).toHaveTextContent('Open proof');
      fireEvent.change(within(screen.getByTestId('decision-confirm')).getByRole('textbox'), { target: { value: 'Proof read against the audit' } });
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
      const request = view.requests.find((r) => r.id === 'CRQ-001') as ClaimRequest;
      expect(request.status).toBe('Approved');
      expect(request.signOffs?.at(-1)).toMatchObject({ role: 'Legal/Compliance Reviewer', note: 'Proof read against the audit' });
      const claim = view.claims.find((c) => c.id === request.claimId);
      expect(claim).toMatchObject({ status: 'Approved', ownerScope: 'Brand', category: 'Security', wording: request.wording });
      expect(row('guardrails-claims', request.claimId as string)).toBeInTheDocument();
    });

    /* WF-003: Legal's Approve on a fresh request used to record a signature. Legal signs last now. */
    it('offers Legal no Approve on a fresh request, which waits on the Creative Lead', () => {
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      expect(screen.queryByRole('button', { name: 'Approve CRQ-001' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject CRQ-001' })).toBeInTheDocument();
      expect(view.claims).toHaveLength(market.claims.length);
      expect(within(row('guardrails-requests', 'CRQ-001')).getByTestId('claim-route')).toHaveTextContent('Waiting on Creative Lead');
    });

    it('rejects a request without touching the library', () => {
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      click('Reject CRQ-002');
      /* XC-004: a rejection is refused without a reason, then keeps it. */
      const box = screen.getByTestId('decision-confirm');
      fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
      expect(within(box).getByText(/Give a reason/)).toBeInTheDocument();
      expect(view.requests.find((r) => r.id === 'CRQ-002')?.status).toBe('In review');
      fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'The audit is older than a year' } });
      fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
      expect(view.requests.find((r) => r.id === 'CRQ-002')).toMatchObject({ status: 'Rejected', decisionNote: 'The audit is older than a year' });
      expect(view.claims).toHaveLength(market.claims.length);
    });

    it('gives only the legal reviewer the approve step', () => {
      mount('/guardrails?tab=claims', 'Brand Manager');
      expect(screen.queryByRole('button', { name: 'Approve CRQ-001' })).not.toBeInTheDocument();
    });

    /* GRD-007: the confirm now lists what carries the claim and needs a reason. It was an
       alert dialog with no reason field, and withdrew on one click. */
    it('lets legal withdraw a claim after confirming its links and giving a reason', () => {
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      const claimId = clean.claimIds[0];
      click(`Withdraw ${claimId}`);
      const confirm = screen.getByTestId('decision-confirm');
      expect(confirm).toHaveTextContent(clean.id);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Withdraw' }));
      expect(view.claims.find((c) => c.id === claimId)?.status).toBe('Approved');
      fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'The study behind it was withdrawn.' } });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Withdraw' }));
      expect(view.claims.find((c) => c.id === claimId)?.status).toBe('Withdrawn');
    });

    /* R47: Legal no longer approves a renewal alone. Renew raises a request carrying Legal's
       signature, and the Creative Lead and the VP of Brand sign before the claim is live again. */
    it('lets legal ask to renew an expired claim only with a future date and a reason', () => {
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      click(`Renew ${expired.id}`);
      type('New expiry date', TODAY);
      type('Reason and new evidence (required)', 'New panel study on file from last month.');
      click('Send for signature');
      expect(within(dialog()).getAllByText('Choose an expiry date after today.').length).toBeGreaterThan(0);
      type('New expiry date', '2027-02-01');
      click('Send for signature');
      expect(view.claims.find((c) => c.id === expired.id)?.status).toBe('Expired');
      const asked = view.requests.find((r) => r.changesClaimId === expired.id) as ClaimRequest;
      expect(asked).toMatchObject({ kind: 'Renewal', status: 'In review', expiresOn: '2027-02-01' });
      expect(asked.signOffs?.map((s) => s.role)).toEqual(['Legal/Compliance Reviewer']);
    });

    /* R15: a change of markets or personas waits on the signers; the claim keeps its own until then. */
    it('sends a change of applicability per persona and market for signature', () => {
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      click('Set applicability of CLM-001');
      const persona = db.customerPersonas[0];
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Asia Pacific' }));
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: new RegExp(`^${persona.name}`) }));
      click('Send for signature');
      const saved = view.claims.find((c) => c.id === 'CLM-001') as ClaimRecord;
      expect(saved.markets).toContain('REG-APAC');
      const asked = view.requests.find((r) => r.changesClaimId === 'CLM-001') as ClaimRequest;
      expect(asked).toMatchObject({ kind: 'Applicability', status: 'In review', personaIds: [persona.id] });
      expect(asked.markets).not.toContain('REG-APAC');
    });

    it('holds a claim to at least one market', () => {
      mount('/guardrails?tab=claims', 'Legal/Compliance Reviewer');
      click('Set applicability of CLM-001');
      for (const region of db.regions) fireEvent.click(within(dialog()).getByRole('checkbox', { name: region.name }));
      click('Send for signature');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('at least one market');
      expect(view.claims.find((c) => c.id === 'CLM-001')?.markets).toHaveLength(db.regions.length);
    });
  });

  describe('SC-05 override', () => {
    it('blocks overriding an enterprise claim without permission, with no way to send it', () => {
      mount('/guardrails?tab=claims', 'Brand Manager');
      click(`Override ${corporateLocked.id}`);
      expect(screen.getByTestId('override-blocked')).toHaveTextContent('does not allow an override');
      expect(within(dialog()).queryByRole('button', { name: 'Send to legal' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Claim wording')).not.toBeInTheDocument();
      expect(view.requests).toHaveLength(getClaimRequestSeed('default').length);
    });

    it('sends an allowed override to legal, and the library waits for approval', () => {
      mount('/guardrails?tab=claims', 'Brand Manager');
      click(`Override ${corporateOpen.id}`);
      type('Claim wording', 'Volt legal boilerplate.');
      pick('Category', 'Safety');
      click('Send to legal');
      expect(view.requests[0]).toMatchObject({ kind: 'Override', overridesClaimId: corporateOpen.id, brandId: 'BRD-003', status: 'In review' });
      expect(view.claims).toHaveLength(market.claims.length);
    });

    it('offers a lead no applicability change on a locked enterprise claim', () => {
      mount('/guardrails?tab=claims', 'Brand Manager');
      expect(screen.queryByRole('button', { name: `Set applicability of ${corporateLocked.id}` })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Set applicability of ${corporateOpen.id}` })).toBeInTheDocument();
    });

    it('lets a lead propose a claim, kept on a failed save', () => {
      mount('/guardrails?tab=claims', 'Brand Manager');
      click('Propose claim');
      type('Claim wording', 'A new claim');
      click('Send to legal');
      expect(within(dialog()).getAllByRole('alert')[0]).toHaveTextContent('to fix before saving');
      expect(screen.getByLabelText('Claim wording')).toHaveValue('A new claim');
      expect(view.requests).toHaveLength(getClaimRequestSeed('default').length);
    });

    it('gives a creative lead no claim actions', () => {
      mount('/guardrails?tab=claims', 'Content Manager');
      expect(screen.queryByRole('button', { name: 'Propose claim' })).not.toBeInTheDocument();
      expect(within(row('guardrails-claims', 'CLM-001')).getByText('View only')).toBeInTheDocument();
    });
  });

  describe('FR-4.2.03 asset check', () => {
    it('lists the seeded cases first with their rule check', () => {
      mount('/guardrails?tab=assets');
      expect(rowIds('guardrails-assets').slice(0, 3).sort()).toEqual(seed.assetClaims.map((o) => o.id).sort());
      expect(row('guardrails-assets', clean.id)).toHaveTextContent('Clean');
      expect(row('guardrails-assets', missing.id)).toHaveTextContent('Missing rule');
      expect(row('guardrails-assets', breaking.id)).toHaveTextContent('2 conflicts');
    });

    it('blocks selecting an expired claim in the asset form and shows the date', () => {
      holdEveryBrand('Brand Manager');
      mount(`/guardrails?tab=assets&asset=${expiredAsset.id}`, 'Brand Manager');
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: new RegExp(expired.id) }));
      expect(within(dialog()).getAllByText(`${expired.id} expired on ${fmtDate(expired.expiresOn)} and cannot be selected.`).length).toBeGreaterThan(0);
      expect(within(dialog()).getByRole('checkbox', { name: new RegExp(expired.id) })).not.toBeChecked();
      click('Save');
      expect(view.overlays.find((o) => o.id === expiredAsset.id)?.claimIds).toEqual([]);
    });

    it('lets a current claim be selected in the same form', () => {
      mount(`/guardrails?tab=assets&asset=${expiredAsset.id}`, 'Brand Manager');
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: /CLM-001/ }));
      expect(within(dialog()).getByRole('checkbox', { name: /CLM-001/ })).toBeChecked();
    });

    it('sends a conflicting asset to full review on submit', () => {
      holdEveryBrand('Brand Manager');
      mount(`/guardrails?tab=assets&asset=${breaking.id}`, 'Brand Manager');
      const check = screen.getByTestId('asset-check');
      expect(check).toHaveTextContent('Fast track blocked by 2 conflicts');
      expect(check).toHaveTextContent('Route: full review');
      expect(check).toHaveTextContent('guaranteed results');
      click('Submit for approval');
      const stored = view.overlays.find((o) => o.id === breaking.id);
      expect(stored?.submission).toMatchObject({ route: 'Full review' });
      expect(stored?.submission?.conflicts).toHaveLength(2);
      expect(screen.getByTestId('asset-submission')).toHaveTextContent('full review');
      fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' })[0]);
      expect(row('guardrails-assets', breaking.id)).toHaveTextContent('Full review');
    });

    it('sends a missing citation to full review too', () => {
      holdEveryBrand('Brand Manager');
      mount(`/guardrails?tab=assets&asset=${missing.id}`, 'Brand Manager');
      click('Submit for approval');
      expect(view.overlays.find((o) => o.id === missing.id)?.submission?.route).toBe('Full review');
    });

    it('lets a clean asset take the fast track', () => {
      holdEveryBrand('Campaign Manager');
      mount(`/guardrails?tab=assets&asset=${clean.id}`, 'Campaign Manager');
      expect(screen.getByTestId('asset-check')).toHaveTextContent('Fast track');
      click('Submit for approval');
      expect(view.overlays.find((o) => o.id === clean.id)?.submission).toMatchObject({ route: 'Fast track', conflicts: [] });
    });

    it('drops the earlier route when an edit is saved, so it must be submitted again', () => {
      holdEveryBrand('Brand Manager');
      mount(`/guardrails?tab=assets&asset=${clean.id}`, 'Brand Manager');
      click('Submit for approval');
      expect(view.overlays.find((o) => o.id === clean.id)?.submission?.route).toBe('Fast track');
      type('Asset text', 'Now with guaranteed results.');
      click('Save');
      expect(view.overlays.find((o) => o.id === clean.id)?.submission).toBeUndefined();
    });

    it('re-checks as the form changes', () => {
      holdEveryBrand('Brand Manager');
      mount(`/guardrails?tab=assets&asset=${clean.id}`, 'Brand Manager');
      type('Cited rule ids', 'GRD-777');
      expect(screen.getByTestId('asset-check')).toHaveTextContent('Cites GRD-777, which matches no rule.');
      type('Cited rule ids', '');
      type('Asset text', 'Best in class, truly.');
      expect(screen.getByTestId('asset-check')).toHaveTextContent('prohibited by GRD-002');
    });

    it('needs a market before submit and writes nothing', () => {
      mount(`/guardrails?tab=assets&asset=${expiredAsset.id}`, 'Brand Manager');
      click('Submit for approval');
      expect(within(dialog()).getAllByText('Choose at least one market for this asset.').length).toBe(2);
      expect(view.overlays.some((o) => o.id === expiredAsset.id)).toBe(false);
    });

    it('creates the overlay for an asset that had none', () => {
      mount(`/guardrails?tab=assets&asset=${expiredAsset.id}`, 'Brand Manager');
      fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Americas' }));
      click('Submit for approval');
      expect(view.overlays.find((o) => o.id === expiredAsset.id)).toMatchObject({ marketIds: ['REG-AMER'], submission: { route: 'Fast track' } });
    });

    it('keeps the form read-only for a creative lead', () => {
      holdEveryBrand('Content Manager');
      mount(`/guardrails?tab=assets&asset=${breaking.id}`, 'Content Manager');
      expect(screen.getByTestId('asset-check')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Submit for approval' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Asset text')).toBeDisabled();
    });

    it('scans pasted text for prohibited wording', () => {
      mount('/guardrails?tab=assets');
      type('Scan text for prohibited wording', 'These are Guaranteed Results.');
      expect(screen.getByTestId('scan-result')).toHaveTextContent('"Guaranteed Results" breaks GRD-001');
      type('Scan text for prohibited wording', 'Plain copy.');
      expect(screen.getByTestId('scan-result')).toHaveTextContent('No prohibited wording found.');
    });

    it('filters assets by brand scope', () => {
      mount('/guardrails?tab=assets', 'CMO', { brandId: 'BRD-004' });
      expect(rowIds('guardrails-assets')).toHaveLength(db.assets.filter((a) => a.brandId === 'BRD-004').length);
    });
  });

  describe('FR-4.2.04 tracker', () => {
    const study = health.studies[0];
    const charts = () => screen.getAllByTestId('trend-chart');

    it('draws a trend line with an interval per measure, labelled simulated', () => {
      mount('/guardrails?tab=tracker');
      expect(charts()).toHaveLength(study.measures.length);
      expect(screen.getByText('Simulated results')).toBeInTheDocument();
      expect(charts()[0].querySelectorAll('.recharts-area').length).toBe(1);
      expect(charts()[0].querySelectorAll('.recharts-line').length).toBe(1);
    });

    it('marks and notes only the changes outside the interval', () => {
      mount('/guardrails?tab=tracker');
      study.measures.forEach((measure, index) => {
        const series = studySeries(study, measure);
        const [change] = trendChanges(series);
        const chart = charts()[index];
        expect(within(chart).getByTestId('chart-notes')).toHaveTextContent(change.note);
        expect(chart.querySelectorAll('.recharts-reference-dot')).toHaveLength(1);
        const rows = within(chart).getAllByRole('row', { hidden: true }).slice(1);
        const shown = rows.filter((r) => !r.textContent?.includes('None shown'));
        expect(shown).toHaveLength(1);
        expect(shown[0]).toHaveTextContent(change.period);
      });
    });

    it('lets the researcher set up a study and shows its results', () => {
      holdEveryBrand('Campaign Manager');
      mount('/guardrails?tab=tracker', 'Campaign Manager');
      click('Set up study');
      type('Study name', 'New tracker');
      pick('Brand', db.brands[0].name);
      pick('Market', 'Americas');
      pick('Target segment', market.targetSegments.find((s) => s.brandIds.includes(db.brands[0].id))?.name as string);
      type('Provider', 'Harbourline Panels');
      click('Save study');
      const made = view.studies.find((s) => s.name === 'New tracker') as BrandStudy;
      expect(made).toMatchObject({ sampleSize: 1000, cadence: 'Quarterly', measures: [...BRAND_MEASURES] });
      expect(screen.getByRole('heading', { name: 'New tracker' })).toBeInTheDocument();
    });

    it('keeps the setup on a failed save', () => {
      mount('/guardrails?tab=tracker', 'Campaign Manager');
      click('Set up study');
      type('Study name', 'Half done');
      click('Save study');
      expect(within(dialog()).getAllByRole('alert')[0]).toHaveTextContent('to fix before saving');
      expect(screen.getByLabelText('Study name')).toHaveValue('Half done');
      expect(view.studies).toHaveLength(health.studies.length);
    });

    it('gives only the researcher the study controls', () => {
      mount('/guardrails?tab=tracker', 'Brand Manager');
      expect(screen.queryByRole('button', { name: 'Set up study' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `Edit ${study.id}` })).not.toBeInTheDocument();
    });

    it('asks before deleting a study', () => {
      holdEveryBrand('Campaign Manager');
      mount('/guardrails?tab=tracker', 'Campaign Manager');
      click(`Delete ${study.id}`);
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
      expect(view.studies.some((s) => s.id === study.id)).toBe(false);
    });

    it('filters studies and the index by scope', () => {
      mount('/guardrails?tab=tracker', 'CMO', { brandId: 'BRD-004' });
      expect(rowIds('guardrails-studies')).toEqual(health.studies.filter((s) => s.brandId === 'BRD-004').map((s) => s.id));
    });
  });

  describe('FR-4.2.05 index', () => {
    const latest = (weights: Parameters<typeof indexHistory>[1]) => indexHistory(health.studies, weights).at(-1)?.value.toFixed(1) as string;

    it('recalculates the history, updates the tile and logs the change when the CMO saves', () => {
      mount('/guardrails?tab=index');
      const tile = () => screen.getAllByTestId('governed-tile')[0];
      expect(tile()).toHaveTextContent(latest(health.weights[0]));
      type('Awareness weight', '50');
      type('Consideration weight', '30');
      type('Preference weight', '20');
      type('Reason for the change', 'Reach is the priority this year.');
      click('Save weights');
      const after = { awareness: 50, consideration: 30, preference: 20 };
      expect(view.weights[0]).toMatchObject(after);
      expect(tile()).toHaveTextContent(latest(after));
      expect(view.changes[0]).toMatchObject({
        id: 'WCH-002',
        after,
        before: { awareness: 30, consideration: 30, preference: 40 },
        reason: 'Reach is the priority this year.',
        periodsRecalculated: 8,
      });
      const log = screen.getByRole('region', { name: 'Weight change log' });
      expect(log).toHaveTextContent('Reach is the priority this year.');
      const figures = within(screen.getByTestId('trend-chart')).getAllByRole('row', { hidden: true }).at(-1);
      expect(figures).toHaveTextContent(latest(after));
    });

    it('refuses weights that do not add up, and keeps them', () => {
      mount('/guardrails?tab=index');
      type('Awareness weight', '70');
      type('Reason for the change', 'r');
      click('Save weights');
      expect(screen.getAllByText('The weights must add up to 100. They add up to 140.').length).toBeGreaterThan(0);
      expect(screen.getByLabelText('Awareness weight')).toHaveValue('70');
      expect(view.weights[0].awareness).toBe(30);
      expect(view.changes).toHaveLength(1);
    });

    it('lets only the CMO set the weights', () => {
      mount('/guardrails?tab=index', 'Brand Manager');
      expect(screen.getByLabelText('Awareness weight')).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Save weights' })).not.toBeInTheDocument();
      expect(screen.getByText('Only the CMO sets the weights.')).toBeInTheDocument();
    });

    it('notes on the chart only what left the interval', () => {
      mount('/guardrails?tab=index');
      const history = indexHistory(health.studies, health.weights[0]);
      const changes = trendChanges(history);
      const notes = screen.getByTestId('chart-notes');
      if (changes.length === 0) expect(notes).toHaveTextContent('No change fell outside');
      else expect(notes).toHaveTextContent(changes[0].note);
    });

    it('shows the empty state when no study is in scope', () => {
      mount('/guardrails?tab=index', 'CMO', { brandId: 'BRD-001', regionId: 'REG-APAC' });
      expect(screen.getByText('The index needs a study in this scope.')).toBeInTheDocument();
    });
  });

  describe('BrandHealthTile', () => {
    it('reads the live index for the scope, on its own', () => {
      mount('/', 'Executive', {}, h(BrandHealthTile, { title: 'Brand health' }));
      const tile = screen.getByTestId('governed-tile');
      expect(tile).toHaveTextContent('Brand health');
      expect(tile).toHaveTextContent(indexHistory(health.studies, health.weights[0]).at(-1)?.value.toFixed(1) as string);
    });

    it('can pin one brand', () => {
      mount('/', 'Executive', {}, h(BrandHealthTile, { brandId: 'BRD-004' }));
      const brand = health.studies.filter((s) => s.brandId === 'BRD-004');
      expect(screen.getByTestId('governed-tile')).toHaveTextContent(indexHistory(brand, health.weights[0]).at(-1)?.value.toFixed(1) as string);
    });

    it('reads weights saved earlier', () => {
      const saved = { awareness: 100, consideration: 0, preference: 0 };
      mount('/guardrails?tab=index');
      type('Awareness weight', '100');
      type('Consideration weight', '0');
      type('Preference weight', '0');
      type('Reason for the change', 'Reach only.');
      click('Save weights');
      cleanup();
      mount('/', 'Executive', {}, h(BrandHealthTile));
      expect(screen.getByTestId('governed-tile')).toHaveTextContent(indexHistory(health.studies, saved).at(-1)?.value.toFixed(1) as string);
    });
  });
});
