/**
 * M6.1 Creative Briefing and Testing. Each acceptance check is proven on the pure
 * rules, the seeding on all four packs, and every block again through the mounted page.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed, isSelectableClaim, type Claim, type Positioning } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, selectableChannels } from '@/data/enterprise/channelCreative';
import {
  BRIEF_COLLECTIONS, BRIEF_GUIDES, BRIEF_OWNER_ROLES, CLAIMS_REVIEWER_ROLE, CREATIVE_DIRECTOR_ROLE, MAX_CONCEPTS, MEASURES,
  SIXTH_CONCEPT_MESSAGE, TEST_ANALYST_ROLE, assertCreativeLinks, assetDecisionPatch, briefFromDraft, briefInScope,
  briefPatchFromDraft, briefProgress, briefVisibleTo, canApproveDecision, canReviewClaims, canRunTests, canSeePositioningTests,
  canSeeTestDetail, canWorkOnBrief, channelOptions, claimOptions, clearIncident, clearIncidentText, closeBlockers, conceptAddBlock, conceptRemoveBlock,
  conceptTestLinks, creativeRoleNote, decisionAssetOptions, decisionBlock, decisionEvidence, decisionFromDraft, draftForBrand,
  draftFromBrief, emptyBriefDraft, emptyTestDraft, estimateSampleCost, getCreativeSeed, isBriefOwner, lapsedClaims, latestResult,
  measureLead, minimumSample, moveToConceptBlockers, personaOptions, positioningReturn, positioningTestDraft, rateOf, resultVerdict,
  resultsPatch, runFor, sampleOf, sampleWarning, segmentOptions, sendBackNoteError, sidesFor, simulateCells, simulateStatementCell,
  statementOutcome, testFromDraft, testLaunchBlock, toneOptions, validateBriefDraft, validateConceptDraft, validateDecisionDraft,
  validateTestDraft, winnerOf,
  NO_TEST_TO_CLOSE, type BriefActor, type CreativeAsset, type CreativeBrief, type CreativeConcept, type CreativeTest, type TestCell,
} from '@/data/enterprise/creative';
import { requiredSamplePerArm, testResult } from '@/data/enterprise/loop';
import {
  CONCEPT_TEST_PASS_PCT, STP_COLLECTIONS, conceptTestFrom, getStpSeed, simulatedResult, statusAfterResult, type ConceptTest,
} from '@/data/enterprise/stp';
import { getPackDB } from '@/data/seed';
import { routablePeople } from '@/data/enterprise/access';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { agencyScopeForRole } from '@/lib/agencyScope';
import { RoleProvider, canReachPath, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import CreativePage from '@/pages/CreativePage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
type Pack = (typeof PACKS)[number];

const actorOf = (pack: Pack, role: AppRole): BriefActor => {
  const db = getPackDB(pack);
  return {
    role,
    brandIds: (db.stakeholders.find((s) => s.role === role) ?? routablePeople(pack).find((s) => s.role === role))?.brandIds ?? [],
    agencyCampaignIds: agencyScopeForRole(db, role)?.campaignIds ?? null,
  };
};

const cell = (conceptId: string, respondents: number, intent: number): TestCell => ({
  conceptId,
  headline: conceptId,
  respondents,
  positives: { comprehension: 100, distinctiveness: 100, purchaseIntent: intent },
});

const testWith = (cells: TestCell[]): Pick<CreativeTest, 'cells' | 'decisionMeasure'> => ({ cells, decisionMeasure: 'purchaseIntent' });

const seededBrief = (pack: Pack, testId: string): CreativeBrief => {
  const seed = getCreativeSeed(pack);
  const test = seed.tests.find((t) => t.id === testId) as CreativeTest;
  return seed.briefs.find((b) => b.id === test.briefId) as CreativeBrief;
};

const noProofBrief = (pack: Pack): CreativeBrief =>
  getCreativeSeed(pack).briefs.find((b) => b.proofPoint === '') as CreativeBrief;

describe.each(PACKS)('seeding on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const shared = getChannelCreativeSeed(pack);
  const seed = getCreativeSeed(pack);
  const modelOf = (id: string) => businessModelOf(id, edb);

  it('keeps every link real', () => {
    expect(assertCreativeLinks(seed, db, edb, pack)).toEqual([]);
  });

  it('extends every seed brief and is built once', () => {
    expect(seed.briefs.map((b) => b.id)).toEqual(db.briefs.map((b) => b.id));
    expect(getCreativeSeed(pack)).toBe(seed);
  });

  it('fills every field of the brief form', () => {
    for (const brief of seed.briefs) {
      for (const value of [brief.objective, brief.audience, brief.message, brief.callToAction, brief.tone, brief.deadline]) {
        expect(value.trim()).not.toBe('');
      }
      expect(brief.channelIds.length).toBeGreaterThan(0);
      expect(brief.deadline >= TODAY).toBe(true);
    }
  });

  it('links each brief to its brand and to a product when the brand has any', () => {
    for (const brief of seed.briefs) {
      expect(db.campaigns.find((c) => c.id === brief.campaignId)?.brandId).toBe(brief.brandId);
      const products = edb.products.filter((p) => p.brandId === brief.brandId).map((p) => p.id);
      if (products.length > 0) expect(products).toContain(brief.productId);
      else expect(brief.productId).toBe('');
    }
  });

  it('links a brief to the product its campaign or title names', () => {
    for (const brief of seed.briefs) {
      const linked = edb.campaignProducts.find((l) => l.id === brief.campaignId)?.productId;
      const named = edb.products.find((p) => brief.title.includes(p.name))?.id;
      if (linked ?? named) expect(brief.productId).toBe(linked ?? named);
    }
  });

  it('offers only channels the brand may use and claims that can be selected', () => {
    for (const brief of seed.briefs) {
      const offered = selectableChannels(shared.channels, modelOf(brief.brandId)).map((c) => c.id);
      for (const id of brief.channelIds) expect(offered).toContain(id);
      for (const id of brief.claimIds) {
        const claim = market.claims.find((c) => c.id === id) as Claim;
        expect(isSelectableClaim(claim)).toBe(true);
        expect(['', brief.brandId]).toContain(claim.brandId);
      }
    }
  });

  it('reads B2B briefs as technical and ROI-led, B2C as benefit and emotion-led', () => {
    for (const brief of seed.briefs) {
      expect(sidesFor(modelOf(brief.brandId))).toContain(brief.side);
      expect(toneOptions(brief.side)).toContain(brief.tone);
      expect(validateBriefDraft(draftFromBrief(brief), {
        model: modelOf(brief.brandId),
        productIds: edb.products.filter((p) => p.brandId === brief.brandId).map((p) => p.id),
        campaigns: db.campaigns,
        channels: shared.channels,
        claims: market.claims,
      })).toEqual({});
    }
    const concepts = seed.concepts.filter((c) => c.briefId === seededBrief(pack, 'CTS-001').id);
    const side = seededBrief(pack, 'CTS-001').side;
    expect(concepts[0].rationale).toMatch(side === 'B2B' ? /return|buying committee/i : /feeling|benefit/i);
  });

  it('seeds a draft with no proof point, and no brief past draft without one', () => {
    const brief = noProofBrief(pack);
    expect(brief.stage).toBe('Draft');
    expect(moveToConceptBlockers(brief, market.claims)).toContain('Add a proof point before moving to concept stage.');
    for (const b of seed.briefs.filter((x) => x.stage !== 'Draft')) expect(b.proofPoint.trim()).not.toBe('');
  });

  it('seeds a brief with a full board', () => {
    const brief = seededBrief(pack, 'CTS-001');
    expect(seed.concepts.filter((c) => c.briefId === brief.id)).toHaveLength(MAX_CONCEPTS);
    expect(conceptAddBlock(brief, seed.concepts)).toBe(SIXTH_CONCEPT_MESSAGE);
  });

  it('seeds one test with a clear winner and one with none, through the real test', () => {
    const [clear, close, running] = seed.tests;
    expect(winnerOf(clear)).toBe(clear.cells[1].conceptId);
    expect(winnerOf(close)).toBeNull();
    expect(running.status).toBe('Running');
    expect(running.cells).toEqual([]);
    expect(sampleWarning(running.sampleSize, running.measures)).not.toBeNull();
    expect(sampleWarning(clear.sampleSize, clear.measures)).toBeNull();
    expect(seed.tests.every((t) => t.simulated)).toBe(true);
  });

  it('runs seeded concept tests against a persona of the brief side', () => {
    const [clear] = seed.tests;
    const persona = market.personas.find((p) => p.id === clear.personaId);
    expect(persona?.businessModel).toBe(clear.side);
    expect(segmentOptions(market.targetSegments, clear.brandId, clear.side).map((s) => s.id)).toContain(clear.targetSegmentId);
  });

  it('gives each role something to do on the demo briefs', () => {
    const analyst = actorOf(pack, TEST_ANALYST_ROLE);
    /* CRE-010: the Creative Lead (or the VP of Brand) decides; the Content Manager reads. */
    const deciders = routablePeople(pack).map((p) => ({ role: p.role as AppRole, brandIds: p.brandIds, agencyCampaignIds: null }));
    for (const brief of [seededBrief(pack, 'CTS-001'), seededBrief(pack, 'CTS-002'), noProofBrief(pack)]) {
      expect(canRunTests(analyst, brief.brandId)).toBe(true);
      expect(deciders.some((d) => canApproveDecision(d, brief.brandId))).toBe(true);
      expect(canApproveDecision(actorOf(pack, CREATIVE_DIRECTOR_ROLE), brief.brandId)).toBe(false);
    }
    const agency = actorOf(pack, 'Agency User');
    expect(briefVisibleTo(agency, seededBrief(pack, 'CTS-001'))).toBe(true);
  });

  it('leaves the winner brief one decision short of closing', () => {
    const brief = seededBrief(pack, 'CTS-001');
    expect(brief.claimReview.state).toBe('Cleared');
    expect(closeBlockers(brief, seed.tests)).toEqual(['Record a decision before closing: no decision record exists.']);
    expect(decisionAssetOptions(shared.assets, brief.brandId).length).toBeGreaterThan(0);
    expect(seed.briefs.some((b) => b.decision)).toBe(false);
  });

  it('has an M3.2 record awaiting a result', () => {
    const [record] = getStpSeed(pack).conceptTests;
    expect(record.status).toBe('Awaiting result');
    expect(market.positionings.some((p) => p.id === record.positioningId)).toBe(true);
  });
});

describe('roles', () => {
  const brief = getCreativeSeed('default').briefs[0];
  const owner = (brandIds: string[], role: AppRole = 'Campaign Manager'): BriefActor => ({ role, brandIds, agencyCampaignIds: null });

  it('maps the spec roles to named constants', () => {
    expect(BRIEF_OWNER_ROLES.slice(0, 2)).toEqual(['Campaign Manager', 'Brand Manager']);
    expect(CREATIVE_DIRECTOR_ROLE).toBe('Content Manager');
    expect(TEST_ANALYST_ROLE).toBe('Brand Manager');
    expect(CLAIMS_REVIEWER_ROLE).toBe('Legal/Compliance Reviewer');
    expect(creativeRoleNote('Content Manager')).toBe('View only: the Creative Lead approves decisions.');
    expect(creativeRoleNote('Brand Manager')).toMatch(/insights analyst/);
  });

  it('lets each role act only on the brands it holds (SC-16)', () => {
    expect(isBriefOwner(owner([brief.brandId]), brief)).toBe(true);
    expect(isBriefOwner(owner(['BRD-OTHER']), brief)).toBe(false);
    expect(isBriefOwner(owner([brief.brandId], 'CMO'), brief)).toBe(false);
    expect(canRunTests(owner([brief.brandId], 'Brand Manager'), brief.brandId)).toBe(true);
    expect(canRunTests(owner([brief.brandId], 'Campaign Manager'), brief.brandId)).toBe(false);
    expect(canRunTests(owner(['BRD-OTHER'], 'Brand Manager'), brief.brandId)).toBe(false);
    expect(canApproveDecision(owner([brief.brandId], 'Creative Lead'), brief.brandId)).toBe(true);
    expect(canApproveDecision(owner([brief.brandId], 'Content Manager'), brief.brandId)).toBe(false);
    expect(canApproveDecision(owner([brief.brandId], 'Campaign Manager'), brief.brandId)).toBe(false);
    expect(canReviewClaims(owner([brief.brandId], 'Legal/Compliance Reviewer'), brief.brandId)).toBe(true);
    expect(canReviewClaims(owner([brief.brandId], 'Content Manager'), brief.brandId)).toBe(false);
  });

  it('holds an agency to its assigned campaigns (src/lib/agencyScope.ts)', () => {
    const agency = actorOf('default', 'Agency User');
    const seed = getCreativeSeed('default');
    const assigned = seed.briefs.filter((b) => agency.agencyCampaignIds?.has(b.campaignId));
    const other = seed.briefs.filter((b) => !agency.agencyCampaignIds?.has(b.campaignId));
    expect(assigned.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    for (const b of assigned) expect(briefVisibleTo(agency, b)).toBe(true);
    for (const b of other) {
      expect(briefVisibleTo(agency, b)).toBe(false);
      expect(canWorkOnBrief(agency, b)).toBe(false);
    }
    expect(canWorkOnBrief(agency, { ...assigned[0], stage: 'Concept' })).toBe(true);
    expect(isBriefOwner(agency, assigned[0])).toBe(false);
    expect(canSeeTestDetail('Agency User')).toBe(false);
    expect(canSeePositioningTests('Agency User')).toBe(false);
    expect(canSeeTestDetail('CMO')).toBe(true);
  });

  it('freezes a closed brief', () => {
    expect(canWorkOnBrief(owner([brief.brandId]), { ...brief, stage: 'Closed' })).toBe(false);
  });

  it('scopes briefs by brand, business unit and region', () => {
    expect(briefInScope(brief, {})).toBe(true);
    expect(briefInScope(brief, { brandId: brief.brandId })).toBe(true);
    expect(briefInScope(brief, { brandId: 'BRD-OTHER' })).toBe(false);
    expect(briefInScope(brief, { businessUnitId: 'BU-OTHER' })).toBe(false);
    expect(briefInScope(brief, { regionId: brief.regionIds[0] })).toBe(true);
    expect(briefInScope(brief, { regionId: 'REG-OTHER' })).toBe(false);
  });
});

describe('FR-6.1.01 brief form', () => {
  const pack = 'default';
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const shared = getChannelCreativeSeed(pack);
  const seed = getCreativeSeed(pack);
  const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C')?.id as string;
  const b2b = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B')?.id as string;
  const contextFor = (brandId: string) => ({
    model: businessModelOf(brandId, edb),
    productIds: edb.products.filter((p) => p.brandId === brandId).map((p) => p.id),
    campaigns: db.campaigns,
    channels: shared.channels,
    claims: market.claims,
  });
  const brief = seed.briefs.find((b) => b.brandId === b2c) as CreativeBrief;
  const draft = draftFromBrief(brief);

  it('requires every marked field and allows a draft without a proof point', () => {
    const errors = validateBriefDraft(emptyBriefDraft(b2c, 'B2C'), contextFor(b2c));
    for (const key of ['title', 'objective', 'audience', 'message', 'callToAction', 'tone', 'deadline', 'channelIds', 'productId', 'campaignId']) {
      expect(errors[key]).toBeTruthy();
    }
    expect(validateBriefDraft({ ...draft, proofPoint: '' }, contextFor(b2c))).toEqual({});
  });

  it('blocks concept stage without a proof point, however blank', () => {
    expect(moveToConceptBlockers({ ...brief, stage: 'Draft', proofPoint: '   ' }, market.claims)).toEqual(['Add a proof point before moving to concept stage.']);
    expect(moveToConceptBlockers({ ...brief, stage: 'Draft', proofPoint: 'Rated first' }, market.claims)).toEqual([]);
    expect(moveToConceptBlockers({ ...brief, stage: 'Concept' }, market.claims)).toHaveLength(1);
  });

  it('refuses a channel the brand model may not use (SC-09)', () => {
    const tradeShow = shared.channels.find((c) => c.kind === 'trade-show');
    const retail = shared.channels.find((c) => c.kind === 'retail-media');
    expect(channelOptions(shared.channels, 'B2C').map((c) => c.id)).not.toContain(tradeShow?.id);
    expect(channelOptions(shared.channels, 'B2B').map((c) => c.id)).not.toContain(retail?.id);
    const errors = validateBriefDraft({ ...draft, channelIds: [tradeShow?.id as string] }, contextFor(b2c));
    expect(errors.channelIds).toMatch(/Trade shows cannot be selected/);
  });

  it('refuses a channel with no PESO class (FR-5.1.01)', () => {
    const unclassified = shared.channels.find((c) => c.peso === '');
    expect(validateBriefDraft({ ...draft, channelIds: [unclassified?.id as string] }, contextFor(b2c)).channelIds).toBeTruthy();
  });

  it('refuses a mandatory claim that fails isSelectableClaim, or belongs to another brand', () => {
    const expired = market.claims.find((c) => c.status === 'Expired') as Claim;
    const withdrawn = market.claims.find((c) => c.status === 'Withdrawn') as Claim;
    const foreign = market.claims.find((c) => c.brandId === b2b && isSelectableClaim(c)) as Claim;
    expect(validateBriefDraft({ ...draft, brandId: expired.brandId, claimIds: [expired.id] }, contextFor(expired.brandId)).claimIds).toMatch(/expired/);
    expect(validateBriefDraft({ ...draft, brandId: withdrawn.brandId, claimIds: [withdrawn.id] }, contextFor(withdrawn.brandId)).claimIds).toMatch(/cannot be selected/);
    expect(validateBriefDraft({ ...draft, claimIds: [foreign.id] }, contextFor(b2c)).claimIds).toMatch(/another brand/);
    expect(claimOptions(market.claims, expired.brandId).map((c) => c.id)).not.toContain(expired.id);
    expect(claimOptions(market.claims, b2c).some((c) => c.brandId === '')).toBe(true);
  });

  it('holds a claim that lapsed after it was picked at the stage gate', () => {
    const lapsing = market.claims.find((c) => c.id === brief.claimIds[0]) as Claim;
    const after = '2099-01-01';
    expect(lapsedClaims(brief.claimIds, market.claims, after)[0]).toMatch(/expired/);
    expect(moveToConceptBlockers({ ...brief, stage: 'Draft' }, [{ ...lapsing, status: 'Withdrawn' }])).toHaveLength(1);
  });

  it('holds tone to the brief side and a campaign to the brand', () => {
    expect(BRIEF_GUIDES.B2B.label).toBe('Technical and ROI-led');
    expect(BRIEF_GUIDES.B2C.label).toBe('Benefit and emotion-led');
    expect(validateBriefDraft({ ...draft, tone: 'ROI-led' }, contextFor(b2c)).tone).toBeTruthy();
    expect(sidesFor('mixed')).toEqual(['B2B', 'B2C']);
    expect(sidesFor('B2C')).toEqual(['B2C']);
    expect(validateBriefDraft({ ...draft, side: 'B2B', tone: 'ROI-led' }, contextFor(b2c)).side).toBeTruthy();
    const foreign = db.campaigns.find((c) => c.brandId !== b2c)?.id as string;
    expect(validateBriefDraft({ ...draft, campaignId: foreign }, contextFor(b2c)).campaignId).toBeTruthy();
  });

  it('keeps an agency on its assigned campaigns', () => {
    const agency = new Set(['CMP-X']);
    expect(validateBriefDraft(draft, { ...contextFor(b2c), agencyCampaignIds: agency }).campaignId).toMatch(/not assigned/);
  });

  it('drops picks a new brand may not use', () => {
    const next = draftForBrand(draft, b2b, 'B2B');
    expect(next).toMatchObject({ brandId: b2b, side: 'B2B', productId: '', campaignId: '', tone: '', channelIds: [], claimIds: [] });
    expect(next.objective).toBe(draft.objective);
  });

  it('takes unit and regions from the campaign and starts a new brief as a draft', () => {
    const campaign = db.campaigns.find((c) => c.id === draft.campaignId) as (typeof db.campaigns)[number];
    expect(briefFromDraft(draft, campaign, 'STK-X')).toMatchObject({
      businessUnitId: campaign.businessUnitId, regionIds: campaign.regionIds, ownerStakeholderId: 'STK-X', stage: 'Draft',
      claimReview: { state: 'Awaiting review' },
    });
  });

  it('sends changed claims back to legal and leaves an unchanged review alone', () => {
    const cleared: CreativeBrief = { ...brief, claimReview: { state: 'Cleared' } };
    const campaign = db.campaigns.find((c) => c.id === draft.campaignId) as (typeof db.campaigns)[number];
    expect(briefPatchFromDraft(cleared, { ...draft, title: 'New' }, campaign).claimReview?.state).toBe('Cleared');
    expect(briefPatchFromDraft(cleared, { ...draft, claimIds: [] }, campaign).claimReview?.state).toBe('Awaiting review');
    expect(sendBackNoteError(' ')).toBeTruthy();
    expect(sendBackNoteError('Add a source')).toBeUndefined();
  });

  it('reports progress from the stage, the tests and the decision', () => {
    const concept: CreativeBrief = { ...brief, stage: 'Concept' };
    const running = { briefId: brief.id, status: 'Running' as const };
    const done = { briefId: brief.id, status: 'Results in' as const };
    expect(briefProgress({ ...brief, stage: 'Draft' }, [])).toBe('Draft');
    expect(briefProgress(concept, [])).toBe('Concepts');
    expect(briefProgress(concept, [running])).toBe('In test');
    expect(briefProgress(concept, [done])).toBe('Results in');
    expect(briefProgress({ ...concept, stage: 'Closed' }, [done])).toBe('Closed');
  });
});

describe('FR-6.1.02 concept board', () => {
  const brief = { id: 'BRF-1', stage: 'Concept' as const };
  const concepts = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `CON-${i}`, briefId: 'BRF-1' }));

  it('allows up to five and refuses a sixth until one is removed', () => {
    expect(MAX_CONCEPTS).toBe(5);
    expect(conceptAddBlock(brief, concepts(4))).toBeNull();
    expect(conceptAddBlock(brief, concepts(5))).toBe(SIXTH_CONCEPT_MESSAGE);
    expect(SIXTH_CONCEPT_MESSAGE).toMatch(/brief owner must remove one/);
    expect(conceptAddBlock(brief, concepts(5).slice(1))).toBeNull();
  });

  it('counts only this brief, and only at concept stage', () => {
    expect(conceptAddBlock(brief, concepts(5).map((c) => ({ ...c, briefId: 'BRF-2' })))).toBeNull();
    expect(conceptAddBlock({ ...brief, stage: 'Draft' }, [])).toMatch(/concept stage/);
    expect(conceptAddBlock({ ...brief, stage: 'Closed' }, [])).toMatch(/closed/);
  });

  it('needs an image or file, a headline and a rationale', () => {
    expect(Object.keys(validateConceptDraft({ headline: '', rationale: '', fileName: '', assetId: '' })).sort()).toEqual(['fileName', 'headline', 'rationale']);
    expect(validateConceptDraft({ headline: 'H', rationale: 'R', fileName: 'a.png', assetId: '' })).toEqual({});
  });

  it('keeps a chosen or running concept, and lists the tests a removal touches', () => {
    const concept = { id: 'CON-1' };
    const running = { id: 'T1', conceptIds: ['CON-1'], status: 'Running' as const };
    const finished = { id: 'T2', conceptIds: ['CON-1'], status: 'Results in' as const };
    expect(conceptRemoveBlock(concept, {}, [finished])).toBeNull();
    expect(conceptRemoveBlock(concept, {}, [running])).toMatch(/running test/);
    expect(conceptRemoveBlock(concept, { decision: { conceptId: 'CON-1' } as CreativeBrief['decision'] }, [])).toMatch(/recorded decision/);
    expect(conceptTestLinks('CON-1', [running, finished, { id: 'T3', conceptIds: [], status: 'Running' as const }]).map((t) => t.id)).toEqual(['T1', 'T2']);
  });
});

describe('FR-6.1.03 test setup', () => {
  it('sizes the minimum to the hardest chosen measure, with loop.ts', () => {
    const intent = requiredSamplePerArm(30, 30);
    expect(minimumSample(['purchaseIntent'])).toBe(intent);
    expect(minimumSample(['comprehension'])).toBeLessThan(intent);
    expect(minimumSample(MEASURES)).toBe(Math.max(requiredSamplePerArm(70, 15), requiredSamplePerArm(40, 25), intent));
    expect(minimumSample([])).toBe(0);
  });

  it('warns below the minimum for the chosen measures, and only then', () => {
    const minimum = minimumSample(['purchaseIntent']);
    expect(sampleWarning(minimum - 1, ['purchaseIntent'])).toMatch(/below the \d+ needed for purchase intent/);
    expect(sampleWarning(minimum, ['purchaseIntent'])).toBeNull();
    /* The same sample passes once the demanding measure is dropped. */
    expect(sampleWarning(minimum - 1, ['comprehension'])).toBeNull();
  });

  it('estimates the cost from the type, the side, the sample and the cells', () => {
    const concept = estimateSampleCost('Concept', 'B2C', 400, 3);
    expect(concept).toEqual({ completes: 1200, perComplete: 9, setupFee: 1500, total: 12300 });
    expect(estimateSampleCost('Concept', 'B2B', 400, 3).total).toBeGreaterThan(concept.total);
    expect(estimateSampleCost('In-market', 'B2C', 400, 3).total).toBeGreaterThan(concept.total);
    expect(estimateSampleCost('Message', 'B2C', 400, 3).total).toBeLessThan(concept.total);
    expect(estimateSampleCost('Concept', 'B2C', 0, 0).total).toBe(1500);
  });

  it('asks a concept test for a persona, and the others for a segment only', () => {
    const base = { ...emptyTestDraft(['A', 'B']), targetSegmentId: 'TSG-1' };
    expect(validateTestDraft(base).personaId).toMatch(/persona/);
    expect(validateTestDraft({ ...base, personaId: 'PER-1' })).toEqual({});
    expect(validateTestDraft({ ...base, type: 'Message' })).toEqual({});
    expect(validateTestDraft({ ...base, type: 'In-market' })).toEqual({});
    expect(validateTestDraft({ ...base, type: 'Message', targetSegmentId: '' }).targetSegmentId).toBeTruthy();
  });

  it('validates the sample, the measures and the concepts', () => {
    const base = { ...emptyTestDraft(['A', 'B']), targetSegmentId: 'T', personaId: 'P' };
    expect(validateTestDraft({ ...base, sampleSize: '0' }).sampleSize).toBeTruthy();
    expect(validateTestDraft({ ...base, sampleSize: '1.5' }).sampleSize).toBeTruthy();
    expect(validateTestDraft({ ...base, measures: [] }).measures).toBeTruthy();
    expect(validateTestDraft({ ...base, measures: ['comprehension'] }).decisionMeasure).toBeTruthy();
    expect(validateTestDraft({ ...base, conceptIds: ['A'] }).conceptIds).toMatch(/at least two/);
    expect(validateTestDraft({ ...base, conceptIds: [] }, { standalone: true })).toEqual({});
    expect(sampleOf({ sampleSize: 'abc' })).toBe(0);
  });

  it('needs a brief at concept stage', () => {
    expect(testLaunchBlock({ stage: 'Concept' })).toBeNull();
    expect(testLaunchBlock({ stage: 'Draft' })).toMatch(/concept stage/);
    expect(testLaunchBlock({ stage: 'Closed' })).toMatch(/closed/);
  });

  it('records the estimate and a simulated, running test', () => {
    const draft = { ...emptyTestDraft(['A', 'B']), type: 'Message' as const, sampleSize: '300', targetSegmentId: 'T', personaId: 'P' };
    const test = testFromDraft(draft, { name: 'N', brandId: 'B', briefId: 'BRF', side: 'B2C' }, 'STK-1');
    expect(test).toMatchObject({
      sampleSize: 300, personaId: '', status: 'Running', simulated: true, cells: [], launchedOn: TODAY,
      estimatedCost: estimateSampleCost('Message', 'B2C', 300, 2).total,
    });
  });

  it('offers segments and personas that fit the brand and side', () => {
    const market = getBrandMarketSeed('default');
    for (const side of ['B2B', 'B2C'] as const) {
      expect(personaOptions(market.personas, side).every((p) => p.businessModel === side)).toBe(true);
      for (const s of segmentOptions(market.targetSegments, 'BRD-003', side)) {
        expect(s.brandIds.length === 0 || s.brandIds.includes('BRD-003')).toBe(true);
        expect(['both', side]).toContain(s.applies);
      }
    }
  });
});

describe('FR-6.1.04 results view', () => {
  it('gives each rate a 95 percent interval held inside 0 to 100', () => {
    const rate = rateOf(cell('A', 400, 200), 'purchaseIntent');
    expect(rate.ratePct).toBe(50);
    expect(rate.lowPct).toBeCloseTo(45.1, 1);
    expect(rate.highPct).toBeCloseTo(54.9, 1);
    expect(rateOf(cell('A', 10, 0), 'purchaseIntent').lowPct).toBe(0);
    expect(rateOf(cell('A', 10, 10), 'purchaseIntent').highPct).toBe(100);
    expect(rateOf(cell('A', 0, 0), 'purchaseIntent').ratePct).toBe(0);
  });

  it('marks a winner only when the difference is significant', () => {
    expect(winnerOf(testWith([cell('A', 500, 150), cell('B', 500, 235)]))).toBe('B');
    expect(winnerOf(testWith([cell('A', 500, 160), cell('B', 500, 165)]))).toBeNull();
  });

  it('agrees with the two-proportion test in loop.ts on two concepts', () => {
    const [a, b] = [cell('A', 400, 120), cell('B', 400, 150)];
    const direct = testResult({
      control: { exposed: 400, conversions: 120 },
      treatment: { exposed: 400, conversions: 150 },
    });
    const lead = measureLead([a, b], 'purchaseIntent');
    expect(lead?.leaderId).toBe('B');
    expect(lead?.pValue).toBeCloseTo(direct?.pValue as number, 10);
    expect(lead?.significant).toBe(direct?.significant);
  });

  it('never names a winner on a tie, a lone cell or a sample too small to tell', () => {
    expect(winnerOf(testWith([cell('A', 500, 200), cell('B', 500, 200)]))).toBeNull();
    expect(winnerOf(testWith([cell('A', 500, 200)]))).toBeNull();
    expect(winnerOf(testWith([]))).toBeNull();
    /* The same 16-point gap: clear at 500 a cell, not at 20. */
    expect(winnerOf(testWith([cell('A', 500, 160), cell('B', 500, 240)]))).toBe('B');
    expect(winnerOf(testWith([cell('A', 20, 6), cell('B', 20, 10)]))).toBeNull();
  });

  it('holds the best of several to a stricter bar, against every other concept', () => {
    /* p about 0.03: enough for two concepts, not for the best of four. */
    const close = [cell('A', 500, 150), cell('B', 500, 182)];
    expect(winnerOf(testWith(close))).toBe('B');
    expect(winnerOf(testWith([...close, cell('C', 500, 145), cell('D', 500, 140)]))).toBeNull();
  });

  it('treats a concept with no positive answers as no comparison', () => {
    expect(winnerOf(testWith([cell('A', 500, 0), cell('B', 500, 200)]))).toBeNull();
  });

  it('names a winner on the decision measure alone', () => {
    const cells: TestCell[] = [
      { conceptId: 'A', headline: 'A', respondents: 500, positives: { comprehension: 400, distinctiveness: 200, purchaseIntent: 150 } },
      { conceptId: 'B', headline: 'B', respondents: 500, positives: { comprehension: 300, distinctiveness: 201, purchaseIntent: 250 } },
    ];
    expect(winnerOf({ cells, decisionMeasure: 'purchaseIntent' })).toBe('B');
    expect(winnerOf({ cells, decisionMeasure: 'comprehension' })).toBe('A');
    expect(winnerOf({ cells, decisionMeasure: 'distinctiveness' })).toBeNull();
  });

  it('says so in words either way', () => {
    const [clear, close] = getCreativeSeed('default').tests;
    expect(resultVerdict(clear)).toMatch(/leads on purchase intent by 17\.0 points, a significant difference/);
    expect(resultVerdict(close)).toMatch(/^No winner: a lead of 1\.0 points on purchase intent is not significant/);
  });

  it('simulates deterministically and still judges the outcome by the test', () => {
    const concepts = [{ id: 'A', headline: 'A' }, { id: 'B', headline: 'B' }, { id: 'C', headline: 'C' }];
    const test = { id: 'CTS-T', sampleSize: 500, measures: [...MEASURES] };
    const clear = simulateCells(test, concepts, 'clear');
    expect(simulateCells(test, concepts, 'clear')).toEqual(clear);
    expect(winnerOf(testWith(clear))).not.toBeNull();
    expect(winnerOf(testWith(simulateCells(test, concepts, 'close')))).toBeNull();
    /* A clear gap on a tiny sample earns no label: the control sets rates, not winners. */
    expect(winnerOf(testWith(simulateCells({ ...test, sampleSize: 20 }, concepts, 'clear')))).toBeNull();
    expect(resultsPatch(clear)).toEqual({ cells: clear, status: 'Results in', resultsOn: TODAY });
  });
});

describe('FR-6.1.05 decision record', () => {
  const pack = 'default';
  const seed = getCreativeSeed(pack);
  const shared = getChannelCreativeSeed(pack);
  const brief = seededBrief(pack, 'CTS-001');
  const concept = seed.concepts.find((c) => c.briefId === brief.id) as CreativeConcept;
  const asset = decisionAssetOptions(shared.assets, brief.brandId)[0];
  const decision = decisionFromDraft({ conceptId: concept.id, reason: ' Clear lead ', assetId: asset.id }, concept, asset, 'STK-1', 'CTS-001');

  it('blocks closing without a decision record', () => {
    expect(closeBlockers({ ...brief, stage: 'Concept', decision: undefined }, [])).toContain('Record a decision before closing: no decision record exists.');
    /* Report R37: a brief closes only once a test has run on it. */
    const done = [{ briefId: brief.id, status: 'Results in' as const }];
    expect(closeBlockers({ ...brief, decision }, [])).toEqual([NO_TEST_TO_CLOSE]);
    expect(closeBlockers({ ...brief, decision }, done)).toEqual([]);
  });

  it('holds a draft, a running test and uncleared claims back too', () => {
    expect(closeBlockers({ ...brief, stage: 'Draft', decision }, []).length).toBeGreaterThan(0);
    expect(closeBlockers({ ...brief, decision }, [{ briefId: brief.id, status: 'Running' }])).toEqual(['A test on this brief is still running.']);
    const done = [{ briefId: brief.id, status: 'Results in' as const }];
    expect(closeBlockers({ ...brief, decision, claimReview: { state: 'Sent back' } }, done)).toEqual(['Legal has not cleared the mandatory claims.']);
    expect(closeBlockers({ ...brief, decision, claimIds: [], claimReview: { state: 'Awaiting review' } }, done)).toEqual([]);
    expect(closeBlockers({ ...brief, stage: 'Closed' }, [])).toEqual(['This brief is already closed.']);
  });

  it('needs the concept, the reason and a named asset', () => {
    expect(Object.keys(validateDecisionDraft({ conceptId: '', reason: ' ', assetId: '' }, [concept.id], [asset.id])).sort()).toEqual(['assetId', 'conceptId', 'reason']);
    expect(validateDecisionDraft({ conceptId: concept.id, reason: 'R', assetId: asset.id }, [concept.id], [asset.id])).toEqual({});
  });

  it('records the concept, reason and approver, and copies them to the asset', () => {
    expect(decision).toMatchObject({ conceptId: concept.id, reason: 'Clear lead', approverStakeholderId: 'STK-1', assetId: asset.id, assetName: asset.name, decidedOn: TODAY, testId: 'CTS-001' });
    const patch = assetDecisionPatch({}, brief, decision);
    expect(patch.creativeDecisions).toEqual([{
      briefId: brief.id, briefTitle: brief.title, conceptId: concept.id, conceptHeadline: concept.headline,
      reason: 'Clear lead', approverStakeholderId: 'STK-1', decidedOn: TODAY,
    }]);
    expect(assetDecisionPatch(patch, { id: 'BRF-2', title: 'T' }, decision).creativeDecisions).toHaveLength(2);
  });

  it('never saves to a lapsed asset, or to another brand\'s', () => {
    const base = { ...asset, shared: false };
    const options = decisionAssetOptions([
      { ...base, id: 'OK' },
      { ...base, id: 'INTAKE', status: 'Intake' as const },
      { ...base, id: 'EXPIRED', status: 'Expired' as const },
      { ...base, id: 'PAST', expiryDate: '2020-01-01' },
      { ...base, id: 'RETIRED', status: 'Retired' as const },
      { ...base, id: 'OTHER', brandId: 'BRD-OTHER' },
      { ...base, id: 'SHARED', brandId: 'BRD-OTHER', shared: true },
    ], base.brandId).map((a) => a.id);
    /* CRE-013: only the brief's brand's approved, in-date assets; a shared asset of
       another brand is not offered either. */
    expect(options).toEqual(['OK']);
  });

  it('allows one decision, at concept stage, with a concept on the board', () => {
    expect(decisionBlock(brief, seed.concepts)).toBeNull();
    expect(decisionBlock({ ...brief, decision }, seed.concepts)).toMatch(/already recorded/);
    expect(decisionBlock({ ...brief, stage: 'Draft' }, seed.concepts)).toMatch(/concept stage/);
    expect(decisionBlock(brief, [])).toMatch(/Add a concept/);
  });

  it('says plainly whether the choice follows the evidence', () => {
    const [clear, close] = seed.tests;
    const winner = winnerOf(clear) as string;
    expect(decisionEvidence(winner, clear)).toMatch(/Matches the winner/);
    expect(decisionEvidence('OTHER', clear)).toMatch(/Differs from the winner/);
    expect(decisionEvidence('OTHER', close)).toMatch(/no winner/);
    expect(decisionEvidence('OTHER', undefined)).toMatch(/No test result/);
    expect(latestResult(brief.id, seed.tests)?.id).toBe('CTS-001');
    expect(latestResult('NONE', seed.tests)).toBeUndefined();
  });
});

describe('the M3.2 link', () => {
  const market = getBrandMarketSeed('default');
  const [record] = getStpSeed('default').conceptTests;
  const positioning = market.positionings.find((p) => p.id === record.positioningId) as Positioning;
  const run = { id: 'CTS-009', sampleSize: 400, positioningId: positioning.id, decisionMeasure: 'purchaseIntent' as const };

  it('starts from the positioning target and the first persona that fits', () => {
    const personas = personaOptions(market.personas, 'B2C');
    const draft = positioningTestDraft(record, positioning.targetSegmentId, personas);
    expect(draft.targetSegmentId).toBe(positioning.targetSegmentId);
    expect(personas.map((p) => p.id)).toContain(draft.personaId);
    expect(record.personaIds).toContain(draft.personaId);
  });

  it('measures the statement either side of M3.2\'s pass mark', () => {
    const passed = simulateStatementCell(run, record.statement, 'Passed');
    const failed = simulateStatementCell(run, record.statement, 'Failed');
    expect(rateOf(passed, 'purchaseIntent').ratePct).toBeGreaterThanOrEqual(CONCEPT_TEST_PASS_PCT);
    expect(rateOf(failed, 'purchaseIntent').ratePct).toBeLessThan(CONCEPT_TEST_PASS_PCT);
    expect(statementOutcome(CONCEPT_TEST_PASS_PCT)).toBe('Passed');
    expect(statementOutcome(CONCEPT_TEST_PASS_PCT - 0.1)).toBe('Failed');
  });

  it('returns through simulatedResult and statusAfterResult, with the measured figures', () => {
    const passed = simulateStatementCell(run, record.statement, 'Passed');
    const result = positioningReturn(record, 'Draft', passed, 'purchaseIntent');
    expect(result.status).toBe(statusAfterResult('Draft', 'Passed'));
    expect(result.status).toBe('In review');
    const base = simulatedResult(record, 'Passed');
    expect(result.testPatch).toMatchObject({ status: base.status, returnedOn: base.returnedOn, outcome: 'Passed', respondents: 400 });
    expect(result.testPatch.topBoxPct).toBeCloseTo(rateOf(passed, 'purchaseIntent').ratePct, 1);
  });

  it('withdraws an approval on a fail, as M3.2 does', () => {
    const failed = simulateStatementCell(run, record.statement, 'Failed');
    const result = positioningReturn(record, 'Approved', failed, 'purchaseIntent');
    expect(result.status).toBe('Draft');
    expect(result.testPatch.outcome).toBe('Failed');
  });

  it('finds the running test that answers a record', () => {
    const tests = [{ conceptTestId: record.id, status: 'Results in' as const }, { conceptTestId: record.id, status: 'Running' as const }];
    expect(runFor(record, tests)).toBe(tests[1]);
    expect(runFor(record, [])).toBeUndefined();
    expect(conceptTestFrom(positioning, [], 'X').positioningId).toBe(positioning.id);
  });
});

describe('the mounted page', () => {
  const pack = 'default';
  const db = getPackDB(pack);
  const market = getBrandMarketSeed(pack);
  const shared = getChannelCreativeSeed(pack);
  const seed = getCreativeSeed(pack);
  const stp = getStpSeed(pack);
  const winnerBrief = seededBrief(pack, 'CTS-001');
  const closeBrief = seededBrief(pack, 'CTS-002');
  const draftBrief = noProofBrief(pack);
  const [clearTest, closeTest, runningTest] = seed.tests;
  const winnerId = winnerOf(clearTest) as string;
  const brandScope: Scope = { brandId: winnerBrief.brandId };
  const untested = seed.concepts.find((c) => c.briefId === winnerBrief.id && c.status === 'Draft') as CreativeConcept;
  const testedConcept = seed.concepts.find((c) => c.briefId === winnerBrief.id && c.status === 'Tested') as CreativeConcept;
  const [record] = stp.conceptTests;

  const view = {} as {
    briefs: CreativeBrief[];
    concepts: CreativeConcept[];
    tests: CreativeTest[];
    assets: CreativeAsset[];
    records: ConceptTest[];
    positionings: Positioning[];
    answerRecord: (patch: Partial<ConceptTest>) => void;
  };

  function Probe() {
    const records = useCollection<ConceptTest>(STP_COLLECTIONS.conceptTests, stp.conceptTests);
    view.briefs = useCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, seed.briefs).records;
    view.concepts = useCollection<CreativeConcept>(BRIEF_COLLECTIONS.concepts, seed.concepts).records;
    view.tests = useCollection<CreativeTest>(BRIEF_COLLECTIONS.tests, seed.tests).records;
    view.assets = useCollection<CreativeAsset>(CREATIVE_COLLECTIONS.assets, shared.assets).records;
    view.records = records.records;
    view.answerRecord = (patch) => records.updateIn(record.id, patch);
    view.positionings = useCollection<Positioning>(BRAND_COLLECTIONS.positionings, market.positionings).records;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole, scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(CreativePage) }), h(Probe))))),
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
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));
  const rowIds = (list: string) => screen.queryAllByTestId(`${list}-row`).map((r) => r.getAttribute('data-row-id'));
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const briefNow = (id: string) => view.briefs.find((b) => b.id === id) as CreativeBrief;
  const board = (briefId: string) => `/creative?tab=concepts&brief=${briefId}`;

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
    it('shows the scope, the role mapping, governed tiles and every tab', () => {
      mount('/creative', 'CMO');
      expect(screen.getByText(/^Scope: All brands/)).toBeInTheDocument();
      expect(screen.getByTestId('role-note')).toHaveTextContent('View only');
      expect(screen.getByText('Missing a proof point')).toBeInTheDocument();
      expect(screen.getAllByText(/Seeded briefs, simulated tests/).length).toBeGreaterThan(0);
      for (const name of [/^Briefs$/, /Concept board/, /Tests/, /Results/, /Decisions/, /Claims review/, /Positioning tests/]) {
        expect(screen.getByRole('tab', { name })).toBeInTheDocument();
      }
      expect(canReachPath('Agency User', '/creative')).toBe(true);
    });

    it('filters by the scope switcher and shows it in the header', () => {
      mount('/creative', 'CMO', brandScope);
      const name = db.brands.find((b) => b.id === winnerBrief.brandId)?.name as string;
      expect(screen.getByText(new RegExp(`^Scope: ${name}`))).toBeInTheDocument();
      const expected = seed.briefs.filter((b) => b.brandId === winnerBrief.brandId).map((b) => b.id);
      expect(rowIds('creative-briefs').sort()).toEqual(expected.sort());
    });

    it('hides other brands\' briefs from a person who does not hold them (SC-04)', () => {
      mount('/creative', 'Brand Manager');
      const held = db.stakeholders.find((s) => s.role === 'Brand Manager')?.brandIds as string[];
      const shown = rowIds('creative-briefs');
      expect(shown.length).toBeGreaterThan(0);
      expect(shown).toEqual(seed.briefs.filter((b) => held.includes(b.brandId)).map((b) => b.id));
      remount(`/creative?open=${seed.briefs.find((b) => !held.includes(b.brandId))?.id}`, 'Brand Manager');
      expect(screen.queryByTestId('brief-dialog')).not.toBeInTheDocument();
    });

    it('exports the list', () => {
      mount('/creative', 'CMO', brandScope);
      click('Export CSV');
      expect(exportCsv).toHaveBeenCalledTimes(1);
      const [name, rows] = exportCsv.mock.calls[0];
      expect(name).toBe('creative-briefs.csv');
      expect(rows.length).toBe(rowIds('creative-briefs').length);
    });
  });

  describe('FR-6.1.01 brief form', () => {
    it('blocks concept stage without a proof point, keeps the form, then lets it through', () => {
      mount(`/creative?open=${draftBrief.id}`, 'Campaign Manager');
      const dialog = within(screen.getByTestId('brief-dialog'));
      type('Audience *', 'Typed just now');
      click('Move to concept stage');
      expect(dialog.getByTestId('blocked-note')).toHaveTextContent('Add a proof point before moving to concept stage.');
      expect(briefNow(draftBrief.id).stage).toBe('Draft');
      expect(dialog.getByLabelText('Audience *')).toHaveValue('Typed just now');

      type(/^Proof point \*/, 'Independently rated first for ease of use.');
      click('Move to concept stage');
      expect(briefNow(draftBrief.id).stage).toBe('Concept');
      expect(briefNow(draftBrief.id).proofPoint).toBe('Independently rated first for ease of use.');
      expect(briefNow(draftBrief.id).audience).toBe('Typed just now');
    });

    it('marks the required fields and shows errors beside them with a summary', () => {
      mount('/creative', 'Campaign Manager');
      fireEvent.click(screen.getAllByRole('button', { name: 'New brief' })[0]);
      expect(screen.getByText(/Fields marked \* are required/)).toBeInTheDocument();
      for (const label of ['Title *', 'Objective *', 'Audience *', 'Message *', 'Call to action *', 'Deadline *']) {
        expect(screen.getByLabelText(label)).toBeInTheDocument();
      }
      expect(screen.getByLabelText(/^Proof point \*/)).toBeInTheDocument();
      click('Save brief');
      expect(screen.getByRole('alert')).toHaveTextContent(/to fix before saving/);
      expect(screen.getAllByText('Title is required.').length).toBe(2);
      expect(view.briefs).toHaveLength(seed.briefs.length);
    });

    it('offers a B2C brand no trade show, and B2C tones only (SC-09)', () => {
      const brand = db.brands.find((b) => b.id === winnerBrief.brandId) as (typeof db.brands)[number];
      mount('/creative', 'Campaign Manager', brandScope);
      fireEvent.click(screen.getAllByRole('button', { name: 'New brief' })[0]);
      expect(winnerBrief.side).toBe('B2C');
      expect(screen.getByRole('combobox', { name: 'Brand *' })).toHaveTextContent(brand.name);
      expect(screen.queryByRole('checkbox', { name: 'Trade shows' })).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Retail media' })).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Partner marketplace' })).not.toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Tone *' }), { key: 'ArrowDown' });
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([...BRIEF_GUIDES.B2C.tones]);
    });

    it('offers only claims that can be selected', () => {
      const lapsed = market.claims.filter((c) => !isSelectableClaim(c));
      mount(`/creative?open=${seed.briefs.find((b) => b.brandId === lapsed[0].brandId)?.id}`, 'Campaign Manager');
      const dialog = within(screen.getByTestId('brief-dialog'));
      expect(dialog.queryByRole('checkbox', { name: new RegExp(lapsed[0].id) })).not.toBeInTheDocument();
    });

    it('creates a linked brief', () => {
      const campaign = db.campaigns.find((c) => c.id === winnerBrief.campaignId) as (typeof db.campaigns)[number];
      const product = getEnterpriseDB(pack).products.find((p) => p.id === winnerBrief.productId);
      mount('/creative', 'Campaign Manager', brandScope);
      fireEvent.click(screen.getAllByRole('button', { name: 'New brief' })[0]);
      type('Title *', 'A new brief');
      pick('Product *', product?.name as string);
      pick('Campaign *', campaign.name);
      type('Objective *', 'Grow trial');
      type('Audience *', 'New parents');
      type('Message *', 'Easier mornings');
      type('Call to action *', 'Try it today');
      pick('Tone *', 'Emotion-led');
      type('Deadline *', '2026-10-01');
      tick('Retail media');
      click('Save brief');
      const created = view.briefs.find((b) => b.title === 'A new brief') as CreativeBrief;
      expect(created).toMatchObject({
        brandId: winnerBrief.brandId, productId: product?.id, campaignId: campaign.id, businessUnitId: campaign.businessUnitId,
        stage: 'Draft', side: 'B2C',
      });
    });

    it('shows a role with no rights the brief, not the form', () => {
      mount(`/creative?open=${winnerBrief.id}`, 'CMO');
      const dialog = within(screen.getByTestId('brief-dialog'));
      expect(dialog.getByText('View only for your role.')).toBeInTheDocument();
      expect(dialog.queryByRole('button', { name: 'Save brief' })).not.toBeInTheDocument();
    });
  });

  describe('FR-6.1.02 concept board', () => {
    it('refuses a sixth concept until the brief owner removes one', () => {
      mount(board(winnerBrief.id), 'Campaign Manager');
      expect(screen.getAllByTestId('concept-card')).toHaveLength(5);
      click('Add concept');
      expect(screen.getByTestId('blocked-note')).toHaveTextContent(SIXTH_CONCEPT_MESSAGE);
      expect(screen.queryByTestId('concept-dialog')).not.toBeInTheDocument();

      click(`Remove ${untested.id}`);
      click('Remove concept');
      expect(view.concepts.some((c) => c.id === untested.id)).toBe(false);
      expect(screen.getAllByTestId('concept-card')).toHaveLength(4);

      click('Add concept');
      const dialog = within(screen.getByTestId('concept-dialog'));
      click('Save concept');
      expect(dialog.getByRole('alert')).toHaveTextContent(/to fix before saving/);
      type('Image or file name *', 'new-concept.png');
      type('Headline *', 'A fresh idea');
      type('Rationale *', 'It is fresh');
      click('Save concept');
      expect(view.concepts.find((c) => c.headline === 'A fresh idea')).toMatchObject({ briefId: winnerBrief.id, fileName: 'new-concept.png', status: 'Draft' });
      expect(screen.getAllByTestId('concept-card')).toHaveLength(5);
    });

    it('lets an agency add but not remove, so a sixth stays blocked for it', () => {
      mount(board(winnerBrief.id), 'Agency User');
      expect(screen.queryByRole('button', { name: `Remove ${untested.id}` })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Edit ${untested.id}` })).toBeInTheDocument();
      click('Add concept');
      expect(screen.getByTestId('blocked-note')).toHaveTextContent(/brief owner must remove one/);
    });

    it('asks for the headline before removing a concept with test results', () => {
      mount(board(winnerBrief.id), 'Campaign Manager');
      click(`Remove ${testedConcept.id}`);
      const dialog = within(screen.getByTestId('remove-concept'));
      expect(dialog.getByText(new RegExp(`${clearTest.id}:`))).toBeInTheDocument();
      expect(dialog.getByRole('button', { name: 'Remove concept' })).toBeDisabled();
      type('Type the concept headline to confirm', testedConcept.headline);
      expect(dialog.getByRole('button', { name: 'Remove concept' })).toBeEnabled();
    });

    it('refuses to remove a concept in a running test', () => {
      mount(board(closeBrief.id), 'Campaign Manager');
      click(`Remove ${runningTest.conceptIds[0]}`);
      const dialog = within(screen.getByTestId('remove-concept'));
      expect(dialog.getByTestId('blocked-note')).toHaveTextContent(/running test/);
      expect(dialog.getByRole('button', { name: 'Remove concept' })).toBeDisabled();
    });

    it('compares concepts side by side, and any can be left out', () => {
      mount(board(winnerBrief.id), 'CMO');
      const compare = within(screen.getByTestId('concept-compare'));
      for (const c of seed.concepts.filter((x) => x.briefId === winnerBrief.id)) {
        expect(compare.getByRole('columnheader', { name: new RegExp(c.id) })).toBeInTheDocument();
      }
      expect(compare.getByRole('columnheader', { name: `${winnerId} (winner)` })).toBeInTheDocument();
      expect(compare.getByText(/^Purchase intent/)).toBeInTheDocument();
      fireEvent.click(compare.getByRole('checkbox', { name: untested.id }));
      expect(compare.queryByRole('columnheader', { name: untested.id })).not.toBeInTheDocument();
    });

    it('asks a draft brief to reach concept stage first', () => {
      mount(board(draftBrief.id), 'Campaign Manager');
      fireEvent.click(screen.getAllByRole('button', { name: 'Add concept' })[0]);
      expect(screen.getByTestId('blocked-note')).toHaveTextContent(/concept stage/);
    });
  });

  describe('FR-6.1.03 test setup', () => {
    it('estimates the cost and warns below minimum before anything is launched', () => {
      mount(`/creative?tab=tests&brief=${winnerBrief.id}`, 'Brand Manager', { brandId: winnerBrief.brandId });
      click('Set up a test');
      const dialog = within(screen.getByTestId('test-setup'));
      expect(dialog.queryByTestId('sample-warning')).not.toBeInTheDocument();
      expect(dialog.getByTestId('cost-estimate')).toHaveTextContent(/Estimated sample cost: \$1,500/);

      const concepts = seed.concepts.filter((c) => c.briefId === winnerBrief.id).slice(0, 2);
      for (const c of concepts) tick(new RegExp(`^${c.id}:`));
      type('Sample size per concept *', '100');
      expect(dialog.getByTestId('sample-warning')).toHaveTextContent(/below the \d+ needed/);
      const cost = estimateSampleCost('Concept', winnerBrief.side, 100, 2).total;
      expect(dialog.getByTestId('cost-estimate')).toHaveTextContent(`$${cost.toLocaleString('en-US')}`);
      expect(view.tests).toHaveLength(seed.tests.length);
    });

    it('recalculates the minimum when the measures change', () => {
      mount('/creative?tab=tests', 'Brand Manager', { brandId: winnerBrief.brandId });
      click('Set up a test');
      const dialog = within(screen.getByTestId('test-setup'));
      type('Sample size per concept *', String(minimumSample(['comprehension'])));
      expect(dialog.getByTestId('sample-warning')).toBeInTheDocument();
      tick('Purchase intent');
      tick('Distinctiveness');
      expect(dialog.queryByTestId('sample-warning')).not.toBeInTheDocument();
    });

    it('needs a persona for a concept test, and launches a running, simulated test', () => {
      const concepts = seed.concepts.filter((c) => c.briefId === winnerBrief.id).slice(3);
      const persona = market.personas.find((p) => p.id === clearTest.personaId) as (typeof market.personas)[number];
      const segment = market.targetSegments.find((s) => s.id === clearTest.targetSegmentId) as (typeof market.targetSegments)[number];
      const personaName = db.customerPersonas.find((p) => p.id === persona.id)?.name as string;
      mount(`/creative?tab=tests&brief=${winnerBrief.id}`, 'Brand Manager', { brandId: winnerBrief.brandId });
      click('Set up a test');
      const dialog = within(screen.getByTestId('test-setup'));
      for (const c of concepts) tick(new RegExp(`^${c.id}:`));
      click('Launch test');
      expect(dialog.getByText('A concept test needs a target persona.', { selector: 'p' })).toBeInTheDocument();
      pick('Target segment *', segment.name);
      pick('Target persona *', personaName);
      click('Launch test');
      const created = view.tests.find((t) => !seed.tests.some((s) => s.id === t.id)) as CreativeTest;
      expect(created).toMatchObject({ briefId: winnerBrief.id, status: 'Running', simulated: true, personaId: persona.id, cells: [] });
      expect(created.estimatedCost).toBe(estimateSampleCost('Concept', winnerBrief.side, minimumSample(MEASURES), 2).total);
      for (const c of concepts) expect(view.concepts.find((x) => x.id === c.id)?.status).toBe('In test');
    });

    it('hides the persona for a message test', () => {
      mount('/creative?tab=tests', 'Brand Manager', { brandId: winnerBrief.brandId });
      click('Set up a test');
      expect(screen.getByRole('combobox', { name: 'Target persona *' })).toBeInTheDocument();
      pick('Test type *', 'Message');
      expect(screen.queryByRole('combobox', { name: 'Target persona *' })).not.toBeInTheDocument();
    });

    it('shows the warning on a launched test, and only an analyst gets the setup', () => {
      mount('/creative?tab=tests', 'Campaign Manager');
      expect(within(row('creative-tests', runningTest.id)).getByText(/\(below \d+\)/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Set up a test' })).not.toBeInTheDocument();
      expect(screen.queryByTestId('simulate-control')).not.toBeInTheDocument();
      expect(within(row('creative-tests', runningTest.id)).getByText('Simulated')).toBeInTheDocument();
    });
  });

  describe('FR-6.1.04 results view', () => {
    it('marks the winner of a significant test, on one row, with intervals', () => {
      mount(`/creative?tab=results&test=${clearTest.id}`, 'CMO');
      const labels = screen.getAllByTestId('winner-label');
      expect(labels).toHaveLength(1);
      const rows = screen.getAllByTestId('result-row');
      expect(rows).toHaveLength(3);
      const winning = rows.find((r) => r.getAttribute('data-concept-id') === winnerId) as HTMLElement;
      expect(within(winning).getByTestId('winner-label')).toHaveTextContent('Winner');
      const intent = rateOf(clearTest.cells.find((c) => c.conceptId === winnerId) as TestCell, 'purchaseIntent');
      expect(winning).toHaveTextContent(`${intent.ratePct.toFixed(1)}%`);
      expect(winning).toHaveTextContent(`${intent.lowPct.toFixed(1)}% to ${intent.highPct.toFixed(1)}%`);
      expect(screen.getByRole('columnheader', { name: 'Comprehension' })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: 'Distinctiveness' })).toBeInTheDocument();
      expect(screen.getByRole('columnheader', { name: /^Purchase intent/ })).toBeInTheDocument();
      expect(screen.getByTestId('result-verdict')).toHaveTextContent('Simulated');
    });

    it('gives a difference that is not significant no winner label', () => {
      mount(`/creative?tab=results&test=${closeTest.id}`, 'CMO');
      expect(screen.queryByTestId('winner-label')).not.toBeInTheDocument();
      expect(screen.getByTestId('result-verdict')).toHaveTextContent(/No winner/);
      expect(screen.getAllByTestId('result-row')).toHaveLength(3);
    });

    it('returns results only through the labelled control, and judges them by the test', () => {
      mount('/creative?tab=tests', 'Brand Manager', { brandId: closeBrief.brandId });
      const control = within(row('creative-tests', runningTest.id)).getByTestId('simulate-control');
      expect(control).toHaveTextContent('Simulated');
      fireEvent.click(within(control).getByRole('button', { name: 'Simulate a clear result' }));
      const done = view.tests.find((t) => t.id === runningTest.id) as CreativeTest;
      expect(done.status).toBe('Results in');
      expect(done.cells).toHaveLength(runningTest.conceptIds.length);
      /* The seeded sample of 150 is below minimum, so the outcome is whatever the test says. */
      remount(`/creative?tab=results&test=${runningTest.id}`, 'CMO');
      expect(screen.queryAllByTestId('winner-label')).toHaveLength(winnerOf(done) ? 1 : 0);
    });

    it('exports the results with their intervals and the simulated label', () => {
      mount(`/creative?tab=results&test=${clearTest.id}`, 'CMO');
      click('Export CSV');
      const [name, rows] = exportCsv.mock.calls[0];
      expect(name).toBe(`${clearTest.id}-results.csv`);
      expect(rows).toHaveLength(3);
      expect(rows.filter((r: Record<string, unknown>) => r.Winner === 'Yes')).toHaveLength(1);
      expect(rows[0].Source).toBe('Simulated');
      expect(rows[0]['Purchase intent interval']).toMatch(/% to /);
    });

    it('explains an empty results view for a scope with none', () => {
      mount('/creative?tab=results', 'CMO', { brandId: 'BRD-001' });
      expect(screen.getByText('No results in this scope')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open tests' })).toBeInTheDocument();
    });
  });

  describe('FR-6.1.05 decision record', () => {
    const decisionTab = '/creative?tab=decisions';

    it('blocks closing a brief with no decision record', () => {
      mount(decisionTab, 'Campaign Manager', brandScope);
      click(`Close ${winnerBrief.id}`);
      expect(screen.getByTestId('blocked-note')).toHaveTextContent('no decision record exists');
      expect(briefNow(winnerBrief.id).stage).toBe('Concept');
      expect(screen.queryByRole('button', { name: `Record a decision on ${winnerBrief.id}` })).not.toBeInTheDocument();
      expect(within(row('creative-decisions', winnerBrief.id)).getByText('Waiting on the creative director')).toBeInTheDocument();
    });

    it('blocks closing from the brief form too', () => {
      mount(`/creative?open=${winnerBrief.id}`, 'Campaign Manager');
      click('Close brief');
      expect(within(screen.getByTestId('brief-dialog')).getByTestId('blocked-note')).toHaveTextContent('no decision record exists');
      expect(briefNow(winnerBrief.id).stage).toBe('Concept');
    });

    it('saves the decision to the brief and to the named asset, and the brief can then close', () => {
      mount(decisionTab, 'Creative Lead', brandScope);
      click(`Record a decision on ${winnerBrief.id}`);
      const dialog = within(screen.getByTestId('decision-dialog'));
      const me = routablePeople('default').find((s) => s.role === 'Creative Lead');
      /* The winner comes pre-filled with the asset it links to. */
      expect(dialog.getByRole('combobox', { name: 'Chosen concept *' })).toHaveTextContent(winnerId);
      expect(dialog.getByText(/Matches the winner of CTS-001/)).toBeInTheDocument();
      expect(dialog.getByText(new RegExp(`^${me?.name}`))).toBeInTheDocument();
      click('Approve and save');
      expect(dialog.getAllByText('Give the reason.').length).toBeGreaterThan(0);
      expect(briefNow(winnerBrief.id).decision).toBeUndefined();

      type('Reason *', 'Clear lead on purchase intent.');
      click('Approve and save');
      const decision = briefNow(winnerBrief.id).decision;
      const assetId = seed.concepts.find((c) => c.id === winnerId)?.assetId as string;
      expect(decision).toMatchObject({ conceptId: winnerId, reason: 'Clear lead on purchase intent.', approverStakeholderId: me?.id, assetId, testId: clearTest.id });
      expect(view.assets.find((a) => a.id === assetId)?.creativeDecisions).toEqual([
        expect.objectContaining({ briefId: winnerBrief.id, conceptId: winnerId, approverStakeholderId: me?.id, reason: 'Clear lead on purchase intent.' }),
      ]);
      expect(view.concepts.find((c) => c.id === winnerId)?.status).toBe('Chosen');
      expect(view.concepts.find((c) => c.id === testedConcept.id && c.id !== winnerId)?.status).toBe('Not chosen');
      expect(within(row('creative-decisions', winnerBrief.id)).getByTestId('asset-reference')).toHaveTextContent('reference saved');
      expect(screen.queryByRole('button', { name: `Record a decision on ${winnerBrief.id}` })).not.toBeInTheDocument();

      remount(decisionTab, 'Campaign Manager', brandScope);
      click(`Close ${winnerBrief.id}`);
      expect(briefNow(winnerBrief.id).stage).toBe('Closed');
      expect(screen.queryByTestId('blocked-note')).not.toBeInTheDocument();

      remount(`/creative?open=${winnerBrief.id}`, 'Campaign Manager');
      expect(screen.getByTestId('brief-decision')).toHaveTextContent('Clear lead on purchase intent.');
      expect(screen.getByText('This brief is closed.')).toBeInTheDocument();
    });

    it('keeps a decided concept on the board', () => {
      mount(decisionTab, 'Creative Lead', brandScope);
      click(`Record a decision on ${winnerBrief.id}`);
      type('Reason *', 'Clear lead.');
      click('Approve and save');
      remount(board(winnerBrief.id), 'Campaign Manager');
      click(`Remove ${winnerId}`);
      expect(screen.getByTestId('blocked-note')).toHaveTextContent(/recorded decision/);
    });

    it('CRE-009: waits while a test on the brief runs, then decides on no winner, with the reason carrying it', () => {
      const running = seed.tests.find((t) => t.briefId === closeBrief.id && t.status === 'Running');
      if (running) {
        mount(decisionTab, 'Creative Lead', { brandId: closeBrief.brandId });
        expect(screen.getByRole('button', { name: `Record a decision on ${closeBrief.id}` })).toBeDisabled();
        expect(within(row('creative-decisions', closeBrief.id)).getByTestId('decision-wait')).toHaveTextContent(`Wait for ${running.id} results.`);
        cleanup();
        /* Without the running test, the decision opens on CTS-002's result. */
        localStorage.setItem(
          'marcomm-store:default',
          JSON.stringify({ __v: 'v1', data: { [BRIEF_COLLECTIONS.tests]: seed.tests.filter((t) => t.id !== running.id) }, audit: [] }),
        );
      }
      mount(decisionTab, 'Creative Lead', { brandId: closeBrief.brandId });
      click(`Record a decision on ${closeBrief.id}`);
      const dialog = within(screen.getByTestId('decision-dialog'));
      expect(dialog.getByRole('combobox', { name: 'Chosen concept *' })).toHaveTextContent('Choose');
      pick('Chosen concept *', new RegExp(`^${closeTest.conceptIds[0]}:`));
      expect(dialog.getByText(/produced no winner/)).toBeInTheDocument();
    });

    it('does not offer expired or retired assets', () => {
      mount(decisionTab, 'Creative Lead', brandScope);
      click(`Record a decision on ${winnerBrief.id}`);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Asset record *' }), { key: 'ArrowDown' });
      const names = screen.getAllByRole('option').map((o) => o.textContent);
      const offered = decisionAssetOptions(shared.assets, winnerBrief.brandId).map((a) => a.name);
      expect(names).toEqual(offered);
      expect(shared.assets.filter((a) => a.status === 'Expired').every((a) => !names.includes(a.name))).toBe(true);
    });
  });

  describe('claims review', () => {
    it('lets legal clear and send back, with a note, and holds the close until cleared', () => {
      mount('/creative?tab=claims', 'Legal/Compliance Reviewer');
      click(`Send back ${draftBrief.id}`);
      click('Send back');
      expect(screen.getAllByText('Say what must change before the claims can clear.').length).toBeGreaterThan(0);
      expect(briefNow(draftBrief.id).claimReview.state).toBe('Awaiting review');
      type('What must change *', 'Cite the study.');
      click('Send back');
      expect(briefNow(draftBrief.id).claimReview).toMatchObject({ state: 'Sent back', note: 'Cite the study.' });
      click(`Clear claims on ${closeBrief.id}`);
      /* CRE-012: a brand with an active incident asks for a note first. */
      const incident = clearIncident(closeBrief, db.crisisIncidents);
      if (incident) {
        expect(briefNow(closeBrief.id).claimReview.state).not.toBe('Cleared');
        const dialog = within(screen.getByRole('dialog'));
        expect(dialog.getByText(clearIncidentText(incident))).toBeInTheDocument();
        fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'The claim is unrelated to the incident.' } });
        fireEvent.click(dialog.getByRole('button', { name: 'Clear' }));
      }
      expect(briefNow(closeBrief.id).claimReview.state).toBe('Cleared');
    });

    it('offers the review to legal alone', () => {
      mount('/creative?tab=claims', 'Content Manager');
      expect(rowIds('creative-claims').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: `Clear claims on ${closeBrief.id}` })).not.toBeInTheDocument();
    });
  });

  describe('the M3.2 link', () => {
    const scope: Scope = { brandId: record.brandId };
    const openRun = () => {
      click(`Run ${record.id} here`);
      const dialog = within(screen.getByTestId('test-setup'));
      expect(dialog.getByTestId('cost-estimate')).toHaveTextContent(/Estimated sample cost/);
      expect(dialog.getByText(record.statement)).toBeInTheDocument();
      click('Launch test');
    };

    it('shows the stand-in records with their live positioning', () => {
      mount('/creative?tab=positioning', 'CMO');
      expect(rowIds('creative-positioning')).toEqual(stp.conceptTests.map((t) => t.id));
      const positioning = market.positionings.find((p) => p.id === record.positioningId);
      expect(within(row('creative-positioning', record.id)).getByTestId('positioning-status')).toHaveTextContent(positioning?.status as string);
      expect(within(row('creative-positioning', record.id)).getByText('Simulated')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `Run ${record.id} here` })).not.toBeInTheDocument();
    });

    it('returns a passed result to the record and the positioning at once', () => {
      holdEveryBrand('Brand Manager');
      mount('/creative?tab=positioning', 'Brand Manager', scope);
      openRun();
      const run = view.tests.find((t) => t.conceptTestId === record.id) as CreativeTest;
      expect(run).toMatchObject({ briefId: '', type: 'Concept', positioningId: record.positioningId, status: 'Running', simulated: true });
      expect(market.personas.some((p) => p.id === run.personaId)).toBe(true);

      click('Simulate a passed result');
      const returned = view.records.find((t) => t.id === record.id) as ConceptTest;
      expect(returned).toMatchObject({ status: 'Result returned', outcome: 'Passed', simulated: true, respondents: run.sampleSize, returnedOn: TODAY });
      expect(returned.topBoxPct).toBeGreaterThanOrEqual(CONCEPT_TEST_PASS_PCT);
      expect(view.positionings.find((p) => p.id === record.positioningId)?.status).toBe('In review');
      expect(within(row('creative-positioning', record.id)).getByTestId('positioning-status')).toHaveTextContent('In review');
      expect(view.tests.find((t) => t.id === run.id)?.status).toBe('Results in');
    });

    it('sends a failed statement back to draft, and agrees on both records', () => {
      holdEveryBrand('Brand Manager');
      mount('/creative?tab=positioning', 'Brand Manager', scope);
      openRun();
      click('Simulate a failed result');
      const run = view.tests.find((t) => t.conceptTestId === record.id) as CreativeTest;
      const returned = view.records.find((t) => t.id === record.id) as ConceptTest;
      expect(returned.outcome).toBe('Failed');
      expect(returned.topBoxPct).toBeCloseTo(rateOf(run.cells[0], run.decisionMeasure).ratePct, 1);
      expect(view.positionings.find((p) => p.id === record.positioningId)?.status).toBe('Draft');
    });

    it('lists the run with the other tests, and returns from there too', () => {
      holdEveryBrand('Brand Manager');
      mount('/creative?tab=positioning', 'Brand Manager', scope);
      openRun();
      remount('/creative?tab=tests', 'Brand Manager', scope);
      const run = view.tests.find((t) => t.conceptTestId === record.id) as CreativeTest;
      fireEvent.click(within(row('creative-tests', run.id)).getByRole('button', { name: 'Simulate a passed result' }));
      expect(view.records.find((t) => t.id === record.id)?.outcome).toBe('Passed');
    });

    it('does not answer a record twice when M3.2 answers it first', () => {
      holdEveryBrand('Brand Manager');
      mount('/creative?tab=positioning', 'Brand Manager', scope);
      openRun();
      const run = view.tests.find((t) => t.conceptTestId === record.id) as CreativeTest;
      act(() => view.answerRecord(simulatedResult(record, 'Failed')));
      remount('/creative?tab=tests', 'Brand Manager', scope);
      const shownRow = within(row('creative-tests', run.id));
      expect(shownRow.getByText('Already answered from M3.2')).toBeInTheDocument();
      expect(shownRow.queryByRole('button', { name: 'Simulate a passed result' })).not.toBeInTheDocument();
    });

    it('hides the tab from an agency, even by link', () => {
      mount('/creative?tab=positioning', 'Agency User');
      expect(screen.queryByRole('tab', { name: /Positioning tests/ })).not.toBeInTheDocument();
      expect(screen.queryByTestId('creative-positioning-row')).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /^Briefs$/ })).toHaveAttribute('data-state', 'active');
    });
  });

  describe('Agency User', () => {
    const agency = actorOf(pack, 'Agency User');
    const assigned = seed.briefs.filter((b) => agency.agencyCampaignIds?.has(b.campaignId));
    const other = seed.briefs.find((b) => !agency.agencyCampaignIds?.has(b.campaignId)) as CreativeBrief;

    it('sees only briefs for its assigned campaigns, whatever the brand', () => {
      mount('/creative', 'Agency User');
      expect(rowIds('creative-briefs').sort()).toEqual(assigned.map((b) => b.id).sort());
      expect(screen.getByTestId('role-note')).toHaveTextContent(/assigned campaigns/);
      expect(screen.queryByRole('button', { name: 'New brief' })).not.toBeInTheDocument();
    });

    it('cannot open another campaign\'s brief or board by link', () => {
      mount(`/creative?open=${other.id}`, 'Agency User');
      expect(screen.queryByTestId('brief-dialog')).not.toBeInTheDocument();
      remount(board(other.id), 'Agency User');
      expect(screen.queryByText(other.title)).not.toBeInTheDocument();
    });

    it('edits an assigned brief but holds no stage change', () => {
      mount(`/creative?open=${winnerBrief.id}`, 'Agency User');
      const dialog = within(screen.getByTestId('brief-dialog'));
      expect(dialog.getByRole('button', { name: 'Save brief' })).toBeInTheDocument();
      expect(dialog.queryByRole('button', { name: 'Close brief' })).not.toBeInTheDocument();
    });

    it('sees tests on its briefs only, with cost and target masked, and has no export', () => {
      mount('/creative?tab=tests', 'Agency User');
      const ids = rowIds('creative-tests');
      expect(ids).toContain(clearTest.id);
      expect(ids.every((id) => assigned.some((b) => b.id === seed.tests.find((t) => t.id === id)?.briefId))).toBe(true);
      const shownRow = row('creative-tests', clearTest.id);
      expect(within(shownRow).getAllByText('Restricted').length).toBe(2);
      expect(shownRow).not.toHaveTextContent('$');
      expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    });

    it('cannot decide, test or review', () => {
      mount('/creative?tab=decisions', 'Agency User');
      expect(screen.queryByRole('button', { name: `Record a decision on ${winnerBrief.id}` })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `Close ${winnerBrief.id}` })).not.toBeInTheDocument();
      remount('/creative?tab=tests', 'Agency User');
      expect(screen.queryByRole('button', { name: 'Set up a test' })).not.toBeInTheDocument();
    });
  });
});
