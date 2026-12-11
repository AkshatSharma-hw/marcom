/**
 * M9.1 Real-Time Decisioning and Personalization: each FR's acceptance check,
 * proved on every pack, then again through the mounted page where the check is a block.
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ContentEntry } from '@/data/enterprise/channelCreative';
import {
  CONSENT_CHANNELS, DATA_COLLECTIONS, canSeePii, getCustomerDataSeed, maskEmail, type ConsentRecord,
} from '@/data/enterprise/customerData';
import { getCustomersSeed, graphConsent, type MergeRecord } from '@/data/enterprise/customers';
import type { RuleRecord } from '@/data/enterprise/guardrails';
import { testResult } from '@/data/enterprise/loop';
import {
  B2B_SURFACES, B2C_SURFACES, CONTENT_OWNER_ROLE, DATA_SCIENTIST_ROLE, DEFAULT_MINIMUM_SHARE_PCT, LIFT_MEASURE,
  MINIMUM_EXPOSURES, PERSONALIZATION_COLLECTIONS, PERSONALIZATION_MANAGER_ROLE, WEB_DEVELOPER_ROLE,
  activationBlockers, assertPersonalizationLinks, banditAllocation, brandLiftComparison, canEditDecisionRules,
  canIntegrate, canSimulateBandit, canSupplyVariants, canTuneBandit, decideProfile, decisionPayload, deleteBlock,
  draftFromRule, fallbackProblem, floorHeld, floorProblem, getPersonalizationSeed, isServable, liftAgainstControl,
  liftRows, liveArms, liveRulesOf, nextBestActions, offerOptions, pauseBlock, performanceWeights, personEligibility,
  personalizationTiles, personasForBrand, previewContext, ruleCovers, rulePublishBlockers, samplePeople, servableVariants,
  showcaseBrandId, simulate, stepBandit, stepBlock, surfacesFor, validateBanditDraft, validateMinimumShare, validatePlacement, validateRuleDraft,
  validateVariantDraft, variantHits, variantsOfRule,
  type BanditArm, type BanditTest, type DecisionRule, type SampleContext, type Variant, type VariantContext,
} from '@/data/enterprise/personalization';
import { getPackDB } from '@/data/seed';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import PersonalizationPage from '@/pages/PersonalizationPage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

/* jsdom has no layout, so ResponsiveContainer would measure zero. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
type Pack = (typeof PACKS)[number];

function ctxOf(pack: Pack): VariantContext {
  const seed = getPersonalizationSeed(pack);
  return {
    rules: seed.rules,
    variants: seed.variants,
    tests: seed.tests,
    entries: getChannelCreativeSeed(pack).entries,
    guardrails: getBrandMarketSeed(pack).rules,
    offers: getEnterpriseDB(pack).offers,
  };
}

function sampleOf(pack: Pack, merges: readonly MergeRecord[] = getCustomersSeed(pack).merges, extra: ConsentRecord[] = []): SampleContext {
  const customer = getCustomerDataSeed(pack);
  return {
    individuals: customer.individuals,
    relationships: customer.relationships,
    consent: graphConsent([...customer.consent, ...extra], merges),
    notices: customer.notices,
    accounts: getAccountsSeed(pack).accounts,
    db: getPackDB(pack),
  };
}

const withdrawal = (individualId: string, brandId: string, market: string): ConsentRecord[] =>
  CONSENT_CHANNELS.map((channel, index) => ({
    id: `CNS-T-${individualId}-${index}`,
    individualId,
    brandId,
    channel,
    market,
    status: 'Withdrawn',
    purpose: 'Marketing',
    date: '2026-08-01',
    source: 'Preference centre',
    noticeId: '',
    noticeVersion: 1,
  }));

/* The seeded states the acceptance checks lean on, found by shape, never by name. */
const noFallbackRule = (ctx: VariantContext) => ctx.rules.find((r) => r.status === 'Draft' && !r.fallbackVariantId) as DecisionRule;
const breakingVariant = (ctx: VariantContext) => ctx.variants.find((v) => variantHits(v, ctx).length > 0) as Variant;
const singleActiveRule = (ctx: VariantContext) =>
  ctx.rules.find((r) => r.status === 'Published' && variantsOfRule(r.id, ctx.variants).filter((v) => v.status === 'Active').length === 1) as DecisionRule;
const thinTest = (ctx: VariantContext) =>
  ctx.tests.find((t) => t.arms.some((a) => a.exposures < MINIMUM_EXPOSURES)) as BanditTest;

const setVariant = (ctx: VariantContext, id: string, patch: Partial<Variant>): VariantContext => ({
  ...ctx,
  variants: ctx.variants.map((v) => (v.id === id ? { ...v, ...patch } : v)),
});

describe.each(PACKS)('M9.1 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const ctx = ctxOf(pack);
  const sample = sampleOf(pack);
  const seed = getPersonalizationSeed(pack);

  it('holds together, in this pack\'s own language', () => {
    expect(assertPersonalizationLinks(seed, db, edb, ctx.entries)).toEqual([]);
    expect(seed.rules.length).toBeGreaterThan(0);
    seed.rules.forEach((rule) => {
      expect(rule.name).toContain(db.brands.find((b) => b.id === rule.brandId)?.name);
    });
  });

  it('gives every brand its own rules, on the surfaces its business model reads', () => {
    db.brands.forEach((brand) => {
      const own = seed.rules.filter((r) => r.brandId === brand.id);
      expect(own.length).toBeGreaterThan(0);
      const allowed = surfacesFor(businessModelOf(brand.id, edb));
      own.forEach((rule) => expect(allowed).toContain(rule.surface));
      const priorities = own.map((r) => r.priority);
      expect(new Set(priorities).size).toBe(priorities.length);
    });
  });

  it('keeps B2B on account pages and gated content, and B2C on recommendations and offers', () => {
    expect(surfacesFor('B2B')).toEqual(B2B_SURFACES);
    expect(surfacesFor('B2C')).toEqual(B2C_SURFACES);
    seed.rules.filter((r) => businessModelOf(r.brandId, edb) === 'B2B').forEach((r) => expect(B2B_SURFACES).toContain(r.surface));
    seed.rules.filter((r) => businessModelOf(r.brandId, edb) === 'B2C').forEach((r) => expect(B2C_SURFACES).toContain(r.surface));
  });

  it('links variants only to entries of the rule\'s brand', () => {
    seed.variants.forEach((variant) => {
      const rule = seed.rules.find((r) => r.id === variant.ruleId) as DecisionRule;
      expect(ctx.entries.find((e) => e.id === variant.entryId)?.brandId).toBe(rule.brandId);
    });
  });

  it('offers every rule something from its own brand, even with no product catalogue', () => {
    seed.rules.forEach((rule) => {
      const allowed = offerOptions(rule.brandId, edb, ctx.entries).map((o) => o.value);
      expect(rule.offerIds.length).toBeGreaterThan(0);
      rule.offerIds.forEach((id) => expect(allowed).toContain(id));
    });
  });

  it('puts the acceptance cases on a brand the personalization manager holds', () => {
    const held = db.stakeholders.find((s) => s.role === PERSONALIZATION_MANAGER_ROLE)?.brandIds ?? [];
    const brandOfRule = (id: string) => ctx.rules.find((r) => r.id === id)?.brandId as string;
    expect(held).toContain(noFallbackRule(ctx).brandId);
    expect(held).toContain(singleActiveRule(ctx).brandId);
    expect(held).toContain(brandOfRule(breakingVariant(ctx).ruleId));
    expect(held).toContain(thinTest(ctx).brandId);
  });

  it('has published rules that pass their own check and reach real people', () => {
    const published = seed.rules.filter((r) => r.status === 'Published');
    expect(published.length).toBeGreaterThan(0);
    published.forEach((rule) => {
      expect(rulePublishBlockers(rule, ctx)).toEqual([]);
      expect(samplePeople(rule.brandId, sample).some((p) => ruleCovers(rule, p, sample))).toBe(true);
    });
  });

  describe('FR-9.1.01 decision rules', () => {
    it('cannot publish a rule with no fallback', () => {
      const rule = noFallbackRule(ctx);
      expect(rulePublishBlockers(rule, ctx)).toEqual(['This rule has no fallback variant.']);
    });

    it('publishes the same rule once it has a fallback', () => {
      const rule = noFallbackRule(ctx);
      const [first] = variantsOfRule(rule.id, ctx.variants);
      expect(rulePublishBlockers({ ...rule, fallbackVariantId: first.id }, ctx)).toEqual([]);
    });

    it('treats a fallback that cannot be served as no fallback', () => {
      const rule = seed.rules.find((r) => r.status === 'Published') as DecisionRule;
      const other = seed.rules.find((r) => r.id !== rule.id && r.fallbackVariantId) as DecisionRule;
      expect(fallbackProblem({ id: rule.id, fallbackVariantId: other.fallbackVariantId }, ctx)).toMatch(/not on this rule/);
      const paused = setVariant(ctx, rule.fallbackVariantId, { status: 'Paused' });
      expect(rulePublishBlockers(rule, paused).join(' ')).toMatch(/paused, so it cannot be served/);
    });

    it('will not save an edit that takes a published rule\'s fallback away', () => {
      const rule = seed.rules.find((r) => r.status === 'Published') as DecisionRule;
      const allowed = offerOptions(rule.brandId, edb, ctx.entries).map((o) => o.value);
      const model = businessModelOf(rule.brandId, edb);
      const errors = validateRuleDraft({ ...draftFromRule(rule), fallbackVariantId: '' }, ctx, model, allowed, rule);
      expect(errors.fallbackVariantId).toBe('This rule has no fallback variant.');
      expect(validateRuleDraft(draftFromRule(rule), ctx, model, allowed, rule)).toEqual(
        expect.not.objectContaining({ fallbackVariantId: expect.any(String) }),
      );
    });

    it('refuses an unreadable condition, a taken priority and a surface of the wrong model', () => {
      const rule = seed.rules[0];
      const peer = seed.rules.find((r) => r.brandId === rule.brandId && r.id !== rule.id) as DecisionRule;
      const allowed = offerOptions(rule.brandId, edb, ctx.entries).map((o) => o.value);
      const errors = validateRuleDraft(
        { ...draftFromRule(rule), condition: 'nonsense ~ 1', priority: String(peer.priority), surface: 'Offer' },
        ctx, 'B2B', allowed, rule,
      );
      expect(errors.condition).toBeTruthy();
      expect(errors.priority).toContain(peer.name);
      expect(errors.surface).toBeTruthy();
    });

    it('simulates over real seeded people, and the same person always gets the same answer', () => {
      const brand = seed.rules.find((r) => r.status === 'Published')?.brandId as string;
      const rules = liveRulesOf(brand, seed.rules);
      const first = simulate(brand, rules, ctx, sample);
      const ids = new Set(getCustomerDataSeed(pack).individuals.map((p) => p.id));
      expect(first.length).toBeGreaterThan(0);
      first.forEach((d) => expect(ids.has(d.personId)).toBe(true));
      expect(simulate(brand, rules, ctx, sample)).toEqual(first);
      first.filter((d) => d.outcome === 'Personalised').forEach((d) => {
        expect(variantsOfRule(d.ruleId, ctx.variants).map((v) => v.id)).toContain(d.variantId);
      });
    });

    it('takes the higher priority rule when two would match', () => {
      const brand = seed.rules.find((r) => r.status === 'Published')?.brandId as string;
      const person = samplePeople(brand, sample).find((p) => personEligibility(p, brand, sample).eligible) as (typeof sample.individuals)[number];
      const [top, next] = liveRulesOf(brand, seed.rules);
      const everyone = 'first_seen >= 2000-01-01';
      const swapped = [{ ...next, condition: everyone, personaId: '', priority: 1 }, { ...top, condition: everyone, personaId: '', priority: 2 }];
      expect(decideProfile(person, brand, swapped, ctx, sample).ruleId).toBe(next.id);
      const original = [{ ...next, condition: everyone, personaId: '', priority: 2 }, { ...top, condition: everyone, personaId: '', priority: 1 }];
      expect(decideProfile(person, brand, original, ctx, sample).ruleId).toBe(top.id);
    });

    it('previews a draft rule, and the preview still honours guardrails', () => {
      const rule = noFallbackRule(ctx);
      const preview = previewContext({ ...rule, fallbackVariantId: variantsOfRule(rule.id, ctx.variants)[0].id }, ctx);
      expect(preview.rules.find((r) => r.id === rule.id)?.status).toBe('Published');
      const broken = breakingVariant(ctx);
      const owner = ctx.rules.find((r) => r.id === broken.ruleId) as DecisionRule;
      expect(isServable(broken, previewContext(owner, ctx))).toBe(false);
    });

    it('names a next best action per persona on every brand with a published rule', () => {
      const profiles = getBrandMarketSeed(pack).personas;
      db.brands.filter((b) => liveRulesOf(b.id, seed.rules).length > 0).forEach((brand) => {
        const rules = liveRulesOf(brand.id, seed.rules);
        const model = businessModelOf(brand.id, edb);
        const personaIds = personasForBrand(brand.id, model, profiles);
        const decisions = simulate(brand.id, rules, ctx, sample);
        const actions = nextBestActions(brand.id, decisions, sample.relationships, personaIds, rules, ctx);
        expect(actions.length).toBeGreaterThan(0);
        actions.forEach((a) => expect(db.customerPersonas.some((p) => p.id === a.id)).toBe(true));
        expect(actions.some((a) => a.variantId !== '')).toBe(true);
      });
    });

    it('says when a persona has no sample person, rather than implying people were read', () => {
      const profiles = getBrandMarketSeed(pack).personas;
      const brand = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C' && liveRulesOf(b.id, seed.rules).length > 0);
      if (!brand) return;
      const rules = liveRulesOf(brand.id, seed.rules);
      const personaIds = [...personasForBrand(brand.id, 'B2C', profiles), 'PER-NOBODY'];
      const actions = nextBestActions(brand.id, simulate(brand.id, rules, ctx, sample), sample.relationships, personaIds, rules, ctx);
      expect(actions.length).toBeGreaterThan(0);
      const unheld = actions.filter((a) => a.people === 0);
      expect(unheld.length).toBeGreaterThan(0);
      unheld.forEach((a) => {
        expect(a.basis).toBe('Rule only');
        expect(variantsOfRule(a.ruleId, ctx.variants).map((v) => v.id)).toContain(a.variantId);
      });
    });

    it('keeps a B2C brand to B2C personas', () => {
      const profiles = getBrandMarketSeed(pack).personas;
      db.brands.filter((b) => businessModelOf(b.id, edb) === 'B2C').forEach((brand) => {
        personasForBrand(brand.id, 'B2C', profiles).forEach((id) => {
          expect(profiles.find((p) => p.id === id)?.businessModel).toBe('B2C');
        });
      });
    });
  });

  describe('consent', () => {
    it('gives the fallback to anyone with no valid consent on any channel', () => {
      db.brands.forEach((brand) => {
        const rules = seed.rules.filter((r) => r.brandId === brand.id);
        const draft = rules.find((r) => r.status === 'Draft' && r.fallbackVariantId);
        const live = liveRulesOf(brand.id, rules);
        const run = live.length > 0 ? ctx : draft ? previewContext(draft, ctx) : ctx;
        const set = live.length > 0 ? live : run.rules.filter((r) => r.id === draft?.id);
        simulate(brand.id, set, run, sample)
          .filter((d) => !d.eligible)
          .forEach((d) => {
            expect(d.outcome).toBe('Fallback');
            expect(d.variantId).toBe(set.find((r) => r.id === d.ruleId)?.fallbackVariantId);
          });
      });
    });

    it('finds at least one person without consent in the seed', () => {
      const none = db.brands.flatMap((b) =>
        samplePeople(b.id, sample).filter((p) => !personEligibility(p, b.id, sample).eligible),
      );
      expect(none.length).toBeGreaterThan(0);
    });

    it('counts a withdrawal left on a merged profile', () => {
      const rule = seed.rules.find((r) => r.status === 'Published') as DecisionRule;
      const person = samplePeople(rule.brandId, sample).find(
        (p) => personEligibility(p, rule.brandId, sample).eligible && !sample.relationships.some((r) => r.individualId === p.id && r.kind === 'account-contact'),
      ) ?? samplePeople(rule.brandId, sample)[0];
      const twin = 'IND-TWIN';
      const merge = { id: 'MRG-T', survivorId: person.id, mergedId: twin, status: 'Active' } as MergeRecord;
      const merged = sampleOf(pack, [...getCustomersSeed(pack).merges, merge], withdrawal(twin, rule.brandId, person.regionId));
      expect(personEligibility(person, rule.brandId, merged).eligible).toBe(false);
      const decision = decideProfile(person, rule.brandId, liveRulesOf(rule.brandId, seed.rules), ctx, merged);
      expect(decision.outcome).toBe('Fallback');
      expect(decision.reason).toMatch(/No valid consent/);
    });

    it('leaves an erased person out of the sample', () => {
      const brand = db.brands[0].id;
      const [person] = samplePeople(brand, sample);
      const erased = { ...sample, individuals: sample.individuals.map((p) => (p.id === person.id ? { ...p, anonymised: true } : p)) };
      expect(samplePeople(brand, erased).map((p) => p.id)).not.toContain(person.id);
    });

    it('reads only this brand\'s relationships to match a rule', () => {
      const rule = seed.rules.find((r) => r.personaId) as DecisionRule;
      const person = samplePeople(rule.brandId, sample)[0];
      const stripped = { ...sample, relationships: sample.relationships.filter((r) => r.brandId !== rule.brandId) };
      expect(ruleCovers(rule, person, stripped)).toBe(false);
    });
  });

  describe('FR-9.1.02 variant manager', () => {
    it('blocks pausing the last active variant of a rule', () => {
      const rule = singleActiveRule(ctx);
      const last = variantsOfRule(rule.id, ctx.variants).find((v) => v.status === 'Active') as Variant;
      expect(pauseBlock(last, ctx)).toMatch(/last active variant/);
    });

    it('also blocks it on a draft rule', () => {
      const rule = noFallbackRule(ctx);
      const [first, second] = variantsOfRule(rule.id, ctx.variants);
      const left = setVariant(ctx, second.id, { status: 'Paused' });
      expect(pauseBlock(first, left)).toMatch(/last active variant/);
    });

    it('does not count an active variant that breaks a rule as the one left standing', () => {
      const rule = noFallbackRule(ctx);
      const [first, second] = variantsOfRule(rule.id, ctx.variants);
      const broken = setVariant(ctx, second.id, { overrides: { summary: 'We promise guaranteed results.' } });
      expect(pauseBlock(first, broken)).toMatch(/last active variant/);
    });

    it('lets any other active variant pause', () => {
      const test = ctx.tests[0];
      const rule = ctx.rules.find((r) => r.id === test.ruleId) as DecisionRule;
      const other = variantsOfRule(rule.id, ctx.variants).find((v) => v.status === 'Active' && v.id !== rule.fallbackVariantId) as Variant;
      expect(pauseBlock(other, ctx)).toBeNull();
    });

    it('will not pause or delete the fallback of a published rule', () => {
      const test = ctx.tests[0];
      const rule = ctx.rules.find((r) => r.id === test.ruleId) as DecisionRule;
      const fallback = ctx.variants.find((v) => v.id === rule.fallbackVariantId) as Variant;
      expect(pauseBlock(fallback, ctx)).toMatch(/is the fallback/);
      expect(deleteBlock(fallback, ctx)).toMatch(/is the fallback/);
    });

    it('holds a variant back until its entry is approved', () => {
      const variant = ctx.variants[0];
      const held = { ...ctx, entries: ctx.entries.map((e) => (e.id === variant.entryId ? { ...e, state: 'In review' as const } : e)) };
      const draft = { ...variant, status: 'Draft' as const };
      expect(activationBlockers(draft, held).join(' ')).toMatch(/in review/i);
      expect(isServable(variant, held)).toBe(false);
    });

    it('refuses an entry of another brand', () => {
      const rule = seed.rules[0];
      const foreign = ctx.entries.find((e) => e.brandId !== rule.brandId) as ContentEntry;
      const errors = validateVariantDraft({ name: 'New', ruleId: rule.id, entryId: foreign.id, headline: '', summary: '' }, ctx);
      expect(errors.entryId).toMatch(/brand/);
    });
  });

  describe('FR-9.1.03 bandit test', () => {
    it('seeds a running test whose history came from the same function', () => {
      expect(seed.tests.length).toBeGreaterThan(0);
      seed.tests.forEach((test) => {
        expect(test.history.length).toBeGreaterThan(0);
        test.history.forEach((step) => expect(floorHeld(step.allocations, step.minimumSharePct, test.trafficPerStep)).toBe(true));
      });
    });

    it('holds the floor at every step, per step and in total, across a long run', () => {
      seed.tests.forEach((seeded) => {
        const live = servableVariants(seeded.ruleId, ctx);
        let test = seeded;
        for (let step = 0; step < 60; step += 1) {
          expect(stepBlock(test, ctx)).toBeNull();
          test = { ...test, ...stepBandit(test, live) };
          const latest = test.history[test.history.length - 1];
          expect(latest.allocations.reduce((sum, a) => sum + a.visitors, 0)).toBe(test.trafficPerStep);
          latest.allocations.forEach((a) => {
            expect(a.visitors * 100).toBeGreaterThanOrEqual(test.minimumSharePct * test.trafficPerStep);
            expect(a.sharePct).toBeGreaterThanOrEqual(test.minimumSharePct);
          });
          const total = test.arms.reduce((sum, a) => sum + a.exposures, 0);
          test.arms.forEach((a) => expect((a.exposures / total) * 100).toBeGreaterThanOrEqual(test.minimumSharePct));
        }
      });
    });

    it('holds the floor when one arm is far ahead, and still favours it', () => {
      const test = seed.tests[0];
      const [control, ...rest] = test.arms;
      const lopsided: BanditArm[] = [
        { ...control, exposures: 100_000, conversions: 30_000 },
        ...rest.map((a) => ({ ...a, exposures: 100_000, conversions: 10 })),
      ];
      const allocation = banditAllocation(lopsided, test.minimumSharePct, test.trafficPerStep);
      expect(floorHeld(allocation, test.minimumSharePct, test.trafficPerStep)).toBe(true);
      expect(allocation[0].visitors).toBeGreaterThan(allocation[1].visitors);
    });

    it('moves traffic towards performance, deterministically', () => {
      seed.tests.forEach((test) => {
        const live = servableVariants(test.ruleId, ctx);
        const arms = liveArms(test, live);
        const first = banditAllocation(arms, test.minimumSharePct, test.trafficPerStep);
        expect(banditAllocation(arms, test.minimumSharePct, test.trafficPerStep)).toEqual(first);
        const rates = arms.map((a) => a.conversions / a.exposures);
        const bestIndex = rates.indexOf(Math.max(...rates));
        expect(first[bestIndex].visitors).toBe(Math.max(...first.map((a) => a.visitors)));
      });
    });

    it('splits evenly when nothing has been seen', () => {
      const arms = ['a', 'b', 'c', 'd'].map((variantId) => ({ variantId, exposures: 0, conversions: 0 }));
      expect(performanceWeights(arms)).toEqual([1, 1, 1, 1]);
      expect(banditAllocation(arms, 10, 1000).map((a) => a.visitors)).toEqual([250, 250, 250, 250]);
    });

    it('rounds up in whole visitors, so an awkward floor is never short', () => {
      const arms = ['a', 'b', 'c'].map((variantId, i) => ({ variantId, exposures: 1000 * (i + 1), conversions: 30 * (i + 1) }));
      for (const share of [0.1, 3.3, 7.7, 12.5, 33.3]) {
        for (const traffic of [101, 333, 997, 1000]) {
          if (floorProblem(share, arms.length, traffic)) continue;
          const allocation = banditAllocation(arms, share, traffic);
          expect(floorHeld(allocation, share, traffic)).toBe(true);
          expect(allocation.reduce((sum, a) => sum + a.visitors, 0)).toBe(traffic);
        }
      }
    });

    it('refuses a floor the variants cannot all hold', () => {
      expect(validateMinimumShare('40', 3, 1000)).toMatch(/cannot each keep/);
      expect(validateMinimumShare('33.4', 3, 1000)).toMatch(/cannot each keep/);
      expect(validateMinimumShare('0', 3, 1000)).toMatch(/above 0.0%/);
      expect(validateMinimumShare('abc', 3, 1000)).toBe('Enter a percentage.');
      expect(validateMinimumShare('10', 3, 1000)).toBeUndefined();
    });

    it('takes a paused variant out of the allocation and holds the floor for the rest', () => {
      const test = seed.tests[0];
      const rule = ctx.rules.find((r) => r.id === test.ruleId) as DecisionRule;
      const other = variantsOfRule(rule.id, ctx.variants).find((v) => v.status === 'Active' && v.id !== rule.fallbackVariantId) as Variant;
      const paused = setVariant(ctx, other.id, { status: 'Paused' });
      const live = servableVariants(test.ruleId, paused);
      const moved = stepBandit(test, live);
      const latest = moved.history[moved.history.length - 1];
      expect(latest.allocations.map((a) => a.variantId)).not.toContain(other.id);
      expect(floorHeld(latest.allocations, test.minimumSharePct, test.trafficPerStep)).toBe(true);
      expect(moved.arms.find((a) => a.variantId === other.id)).toEqual(test.arms.find((a) => a.variantId === other.id));
    });

    it('will not resume a paused arm once the floor it would need is out of reach', () => {
      const test = seed.tests[0];
      const rule = ctx.rules.find((r) => r.id === test.ruleId) as DecisionRule;
      const other = variantsOfRule(rule.id, ctx.variants).find((v) => v.status === 'Active' && v.id !== rule.fallbackVariantId) as Variant;
      const paused = setVariant(ctx, other.id, { status: 'Paused' });
      const live = servableVariants(rule.id, paused).length;
      /* Valid for the arms still running, and impossible once the third comes back. */
      const raised = 45;
      expect(validateMinimumShare(String(raised), live, test.trafficPerStep)).toBeUndefined();
      const tuned = { ...paused, tests: paused.tests.map((t) => (t.id === test.id ? { ...t, minimumSharePct: raised } : t)) };
      const variant = tuned.variants.find((v) => v.id === other.id) as Variant;
      expect(activationBlockers(variant, tuned).join(' ')).toMatch(/cannot take another variant/);
    });

    it('will not step without two live variants or a published rule', () => {
      const test = seed.tests[0];
      const unpublished = { ...ctx, rules: ctx.rules.map((r) => (r.id === test.ruleId ? { ...r, status: 'Draft' as const } : r)) };
      expect(stepBlock(test, unpublished)).toMatch(/not published/);
      const single = { ...ctx, variants: ctx.variants.map((v) => (v.ruleId === test.ruleId && v.id !== test.arms[0].variantId ? { ...v, status: 'Paused' as const } : v)) };
      expect(stepBlock(test, single)).toMatch(/two active variants/);
      expect(stepBlock({ ...test, status: 'Complete' }, ctx)).toMatch(/ended/);
    });

    it('will not start a second test on a rule, or a test on a draft', () => {
      const test = seed.tests[0];
      const draft = { ruleId: test.ruleId, minimumSharePct: '10', trafficPerStep: '1000' };
      expect(validateBanditDraft(draft, ctx).ruleId).toMatch(/already has a running test/);
      expect(validateBanditDraft({ ...draft, ruleId: noFallbackRule(ctx).id }, ctx).ruleId).toMatch(/published/);
    });

    it('uses the seeded default share and the right unit', () => {
      seed.tests.forEach((test) => {
        expect(test.minimumSharePct).toBe(DEFAULT_MINIMUM_SHARE_PCT);
        expect(test.unit).toBe(businessModelOf(test.brandId, edb) === 'B2B' ? 'account' : 'individual');
      });
    });
  });

  describe('FR-9.1.04 lift report', () => {
    it('shows no lift below the minimum exposures', () => {
      const test = thinTest(ctx);
      const rule = ctx.rules.find((r) => r.id === test.ruleId);
      const thin = liftRows(test, rule).find((row) => row.exposures < MINIMUM_EXPOSURES && !row.isControl);
      expect(thin?.result).toBeNull();
      expect(thin?.note).toContain(String(MINIMUM_EXPOSURES));
    });

    it('never shows a lift below the minimum, on either side, in any test', () => {
      seed.tests.forEach((test) => {
        const rows = liftRows(test, ctx.rules.find((r) => r.id === test.ruleId));
        const control = rows.find((r) => r.isControl);
        rows.filter((r) => r.result).forEach((r) => {
          expect(r.exposures).toBeGreaterThanOrEqual(MINIMUM_EXPOSURES);
          expect(control?.exposures).toBeGreaterThanOrEqual(MINIMUM_EXPOSURES);
        });
      });
      const thinControl = { exposures: 100, conversions: 5 };
      expect(liftAgainstControl({ exposures: 5000, conversions: 200 }, thinControl).result).toBeNull();
    });

    it('reveals the lift once enough exposures arrive', () => {
      const test = thinTest(ctx);
      const rule = ctx.rules.find((r) => r.id === test.ruleId);
      const moved = { ...test, ...stepBandit(test, servableVariants(test.ruleId, ctx)) };
      const thinId = test.arms.find((a) => a.exposures < MINIMUM_EXPOSURES)?.variantId;
      expect(liftRows(moved, rule).find((r) => r.id === thinId)?.result).not.toBeNull();
    });

    it('is exactly testResult against the rule\'s control', () => {
      seed.tests.forEach((test) => {
        const rule = ctx.rules.find((r) => r.id === test.ruleId) as DecisionRule;
        const control = test.arms.find((a) => a.variantId === rule.controlVariantId) as BanditArm;
        liftRows(test, rule).filter((r) => r.result).forEach((row) => {
          expect(row.result).toEqual(testResult({
            control: { exposed: control.exposures, conversions: control.conversions },
            treatment: { exposed: row.exposures, conversions: row.conversions },
          }));
        });
      });
    });

    it('never gives the control a lift over itself', () => {
      seed.tests.forEach((test) => {
        const control = liftRows(test, ctx.rules.find((r) => r.id === test.ruleId)).find((r) => r.isControl);
        expect(control?.result).toBeNull();
      });
    });

    it('compares brands on one measure version', () => {
      const rows = brandLiftComparison(db.brands.map((b) => b.id), seed.tests, seed.rules, (id) => businessModelOf(id, edb));
      expect(rows.length).toBeGreaterThan(0);
      expect(new Set(rows.map((r) => r.version))).toEqual(new Set([LIFT_MEASURE.version]));
    });
  });

  describe('FR-9.1.05 guardrails', () => {
    it('seeds exactly one breaking variant, in draft', () => {
      const breaking = seed.variants.filter((v) => variantHits(v, ctx).length > 0);
      expect(breaking).toHaveLength(1);
      expect(breaking[0].status).toBe('Draft');
    });

    it('cannot activate a variant with a prohibited claim', () => {
      const variant = breakingVariant(ctx);
      const reasons = activationBlockers(variant, ctx);
      expect(reasons.join(' ')).toMatch(/prohibits/);
      expect(isServable({ ...variant, status: 'Active' }, ctx)).toBe(false);
    });

    it('cannot resume one either', () => {
      const variant = { ...breakingVariant(ctx), status: 'Paused' as const };
      expect(activationBlockers(variant, ctx).join(' ')).toMatch(/prohibits/);
    });

    it('cannot publish a rule while an active variant breaks a rule', () => {
      const variant = breakingVariant(ctx);
      const rule = ctx.rules.find((r) => r.id === variant.ruleId) as DecisionRule;
      const live = setVariant(ctx, variant.id, { status: 'Active' });
      expect(rulePublishBlockers(rule, live).join(' ')).toMatch(/prohibits/);
    });

    it('stops serving a live variant the moment its entry picks up a banned phrase', () => {
      const test = ctx.tests[0];
      const variant = ctx.variants.find((v) => v.id === test.arms[1].variantId) as Variant;
      const banned = ctx.guardrails.find((g) => g.type === 'Prohibited claim' && g.brandId === '')?.wording as string;
      const edited = {
        ...ctx,
        entries: ctx.entries.map((e) => (e.id === variant.entryId ? { ...e, fields: { ...e.fields, body: `We offer ${banned}.` } } : e)),
      };
      expect(variantHits(variant, edited).map((h) => h.fieldKey)).toContain('body');
      expect(isServable(variant, edited)).toBe(false);
      expect(servableVariants(variant.ruleId, edited).map((v) => v.id)).not.toContain(variant.id);
    });

    it('applies a rule added live, and only to its own brand', () => {
      const variant = ctx.variants[0];
      const rule = ctx.rules.find((r) => r.id === variant.ruleId) as DecisionRule;
      const entry = ctx.entries.find((e) => e.id === variant.entryId) as ContentEntry;
      const phrase = entry.fields.title;
      const own = { id: 'GRD-T', brandId: rule.brandId, type: 'Prohibited claim' as const, wording: phrase, condition: 'Never.' };
      const foreignBrand = db.brands.find((b) => b.id !== rule.brandId)?.id as string;
      expect(variantHits(variant, { ...ctx, guardrails: [...ctx.guardrails, own] }).length).toBeGreaterThan(0);
      expect(variantHits(variant, { ...ctx, guardrails: [...ctx.guardrails, { ...own, brandId: foreignBrand }] })).toEqual([]);
    });

    it('sees through case, spacing and hyphens', () => {
      const variant = { ...ctx.variants[0], overrides: { summary: 'GUARANTEED-results   for all.' } };
      expect(variantHits(variant, ctx).map((h) => h.ruleId)).toContain('GRD-001');
    });

    it('binds a product rule only when the rule offers that product', () => {
      const rule = seed.rules.find((r) => r.offerIds.some((id) => edb.offers.some((o) => o.id === id)));
      if (!rule) return;
      const productId = edb.offers.find((o) => rule.offerIds.includes(o.id))?.productId as string;
      const variant = { ...variantsOfRule(rule.id, ctx.variants)[0], overrides: { summary: 'Now clinically perfect.' } };
      const guard = { id: 'GRD-P', brandId: rule.brandId, type: 'Prohibited claim' as const, wording: 'clinically perfect', condition: 'Never.' };
      expect(variantHits(variant, { ...ctx, guardrails: [{ ...guard, productId }] })).toHaveLength(1);
      expect(variantHits(variant, { ...ctx, guardrails: [{ ...guard, productId: 'PRD-OTHER' }] })).toEqual([]);
    });
  });

  it('labels every tile with a unit, a source and a period', () => {
    personalizationTiles({ rules: seed.rules, variants: seed.variants, tests: seed.tests, ctx, people: 10, eligible: 9, units: ['account'] })
      .forEach((tile) => {
        expect(tile.unitLabel).not.toBe('');
        expect(tile.sourceLabel).toMatch(/simulated/i);
        expect(tile.periodLabel).not.toBe('');
        expect(tile.lastRefreshAt).toBeTruthy();
      });
  });

  it('sends nothing about the person in the decision payload', () => {
    const rule = seed.rules.find((r) => r.status === 'Published') as DecisionRule;
    const payload = decisionPayload(rule, ctx);
    samplePeople(rule.brandId, sample).forEach((p) => {
      expect(payload).not.toContain(p.email);
      expect(payload).not.toContain(p.name);
    });
  });
});

describe('M9.1 roles', () => {
  const all = ['BRD-001'];

  it('picks the showcase brand both operators hold, then the manager\'s', () => {
    expect(showcaseBrandId(['A', 'B', 'C'], ['B', 'C'], ['C'])).toBe('C');
    expect(showcaseBrandId(['A', 'B'], ['B'], ['A'])).toBe('B');
    expect(showcaseBrandId(['A', 'B'], [], ['B'])).toBe('B');
    expect(showcaseBrandId(['A', 'B'], [], [])).toBe('A');
    expect(showcaseBrandId([], ['A'], ['A'])).toBeUndefined();
  });

  it('maps the spec roles to app roles', () => {
    expect(PERSONALIZATION_MANAGER_ROLE).toBe('Campaign Manager');
    expect(WEB_DEVELOPER_ROLE).toBe('Platform Admin');
    /* XC-020: tuning a live test is business work, so the personalization manager holds it. */
    expect(DATA_SCIENTIST_ROLE).toBe('Campaign Manager');
    expect(CONTENT_OWNER_ROLE).toBe('Content Manager');
  });

  it('keeps each right with its role and its brands', () => {
    expect(canEditDecisionRules('Campaign Manager', 'BRD-001', all)).toBe(true);
    expect(canEditDecisionRules('Campaign Manager', 'BRD-002', all)).toBe(false);
    expect(canEditDecisionRules('Content Manager', 'BRD-001', all)).toBe(false);
    expect(canSupplyVariants('Content Manager', 'BRD-001', all)).toBe(true);
    expect(canSupplyVariants('Campaign Manager', 'BRD-001', all)).toBe(false);
    expect(canTuneBandit('Campaign Manager')).toBe(true);
    expect(canTuneBandit('Platform Admin')).toBe(false);
    expect(canTuneBandit('CMO')).toBe(false);
    expect(canSimulateBandit('Brand Manager')).toBe(false);
    expect(canIntegrate('Platform Admin')).toBe(true);
    expect(canIntegrate('Campaign Manager')).toBe(false);
  });

  it('checks a placement', () => {
    const rule = { id: 'A', brandId: 'B', name: 'One', placementId: 'hero' };
    const other = { id: 'C', brandId: 'B', name: 'Two', placementId: 'taken' };
    expect(validatePlacement('', rule, [rule, other])).toBeTruthy();
    expect(validatePlacement('Not Valid', rule, [rule, other])).toMatch(/lower case/);
    expect(validatePlacement('taken', rule, [rule, other])).toContain('Two');
    expect(validatePlacement('free-slot', rule, [rule, other])).toBeUndefined();
  });
});

describe('M9.1 through the mounted page', () => {
  const pack: Pack = 'default';
  const db = getPackDB(pack);
  const seed = getPersonalizationSeed(pack);
  const ctx = ctxOf(pack);
  const customer = getCustomerDataSeed(pack);
  const market = getBrandMarketSeed(pack);
  const creative = getChannelCreativeSeed(pack);
  /* SC-04. A mounted role only reaches its own brands, so its cases come from them. */
  const managerBrands = db.stakeholders.find((s) => s.role === 'Campaign Manager')?.brandIds ?? [];
  const managerRules = seed.rules.filter((r) => managerBrands.includes(r.brandId));
  const managerTest = seed.tests.find((t) => managerBrands.includes(t.brandId)) as BanditTest;

  const view = {} as {
    rules: DecisionRule[];
    variants: Variant[];
    tests: BanditTest[];
    guardrails: Collection<RuleRecord>;
    entries: Collection<ContentEntry>;
    consent: Collection<ConsentRecord>;
  };

  function Probe() {
    view.rules = useCollection<DecisionRule>(PERSONALIZATION_COLLECTIONS.rules, seed.rules).records;
    view.variants = useCollection<Variant>(PERSONALIZATION_COLLECTIONS.variants, seed.variants).records;
    view.tests = useCollection<BanditTest>(PERSONALIZATION_COLLECTIONS.tests, seed.tests).records;
    view.guardrails = useCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
    view.entries = useCollection<ContentEntry>(CREATIVE_COLLECTIONS.entries, creative.entries);
    view.consent = useCollection<ConsentRecord>(DATA_COLLECTIONS.consent, customer.consent);
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (tab: string, role: AppRole = 'Campaign Manager', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [`/personalization?tab=${tab}`] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(PersonalizationPage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const inRow = (list: string, id: string, name: string | RegExp) =>
    within(row(list, id)).getByRole('button', { name });

  const ruleById = (id: string) => view.rules.find((r) => r.id === id) as DecisionRule;
  const variantById = (id: string) => view.variants.find((v) => v.id === id) as Variant;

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

  describe('FR-9.1.01', () => {
    const rule = noFallbackRule(ctx);

    it('refuses to publish a rule with no fallback, then publishes once it has one', () => {
      mount('rules');
      fireEvent.click(inRow('personalization-rules', rule.id, `Publish ${rule.name}`));
      expect(screen.getByTestId('publish-block')).toHaveTextContent('This rule has no fallback variant.');
      expect(ruleById(rule.id).status).toBe('Draft');

      fireEvent.click(inRow('personalization-rules', rule.id, `Edit ${rule.name}`));
      const first = variantsOfRule(rule.id, seed.variants)[0];
      pick('Fallback variant', first.name);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save rule' }));
      expect(ruleById(rule.id).fallbackVariantId).toBe(first.id);

      fireEvent.click(inRow('personalization-rules', rule.id, `Publish ${rule.name}`));
      expect(ruleById(rule.id).status).toBe('Published');
      expect(screen.queryByTestId('publish-block')).not.toBeInTheDocument();
    });

    it('keeps what was typed when a save fails', () => {
      mount('rules');
      fireEvent.click(screen.getByRole('button', { name: 'New rule' }));
      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Unfinished rule' } });
      fireEvent.change(within(dialog).getByLabelText('Audience condition'), { target: { value: 'nonsense ~ 1' } });
      const before = view.rules.length;
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create rule' }));
      expect(view.rules).toHaveLength(before);
      expect(within(dialog).getByRole('alert')).toHaveTextContent(/to fix before saving/);
      expect(within(dialog).getByLabelText('Name')).toHaveValue('Unfinished rule');
      expect(within(dialog).getByLabelText('Audience condition')).toHaveValue('nonsense ~ 1');
    });

    it('will not let an edit clear the fallback of a published rule', () => {
      const published = managerRules.find((r) => r.status === 'Published') as DecisionRule;
      mount('rules');
      fireEvent.click(inRow('personalization-rules', published.id, `Edit ${published.name}`));
      pick('Fallback variant', 'None yet');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save rule' }));
      expect(ruleById(published.id).fallbackVariantId).toBe(published.fallbackVariantId);
      expect(screen.getByRole('dialog')).toHaveTextContent('This rule has no fallback variant.');
    });

    it('shows the rule list as read only to a role that cannot edit', () => {
      mount('rules', 'Brand Manager');
      expect(screen.queryByRole('button', { name: 'New rule' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Publish / })).not.toBeInTheDocument();
    });

    it('filters to the active brand and names the scope in the header', () => {
      const brand = db.brands[1];
      mount('rules', 'CMO', { brandId: brand.id });
      expect(screen.getByText(new RegExp(`Scope: ${brand.name}`))).toBeInTheDocument();
      const ids = screen.getAllByTestId('personalization-rules-row').map((r) => r.getAttribute('data-row-id'));
      expect(ids.sort()).toEqual(seed.rules.filter((r) => r.brandId === brand.id).map((r) => r.id).sort());
    });

    it('shows only the brands a user holds', () => {
      const held = db.stakeholders.find((s) => s.role === 'Content Manager')?.brandIds ?? [];
      mount('rules', 'Content Manager');
      screen.getAllByTestId('personalization-rules-row').forEach((r) => {
        const brandId = seed.rules.find((rule) => rule.id === r.getAttribute('data-row-id'))?.brandId as string;
        expect(held).toContain(brandId);
      });
    });
  });

  describe('simulation', () => {
    const brandId = managerRules.find((r) => r.status === 'Published')?.brandId as string;
    const person = samplePeople(brandId, sampleOf(pack))[0];

    it('masks email and phone for a role without PII, in the page and in the CSV', () => {
      expect(canSeePii('CMO')).toBe(false);
      mount('simulation', 'CMO', { brandId });
      const line = row('personalization-simulation', person.id);
      expect(line).toHaveTextContent(maskEmail(person.email));
      expect(line).not.toHaveTextContent(person.email);
      expect(line.querySelector('[data-masked="true"]')).not.toBeNull();
      expect(document.body.textContent).not.toContain(person.phone);

      fireEvent.click(screen.getAllByRole('button', { name: /csv|export/i })[0]);
      const exported = JSON.stringify(exportCsv.mock.calls[0][1]);
      expect(exported).toContain(maskEmail(person.email));
      expect(exported).not.toContain(person.email);
      expect(exported).not.toContain(person.phone);
    });

    it('does not let a search find a masked value', () => {
      mount('simulation', 'CMO', { brandId });
      fireEvent.change(screen.getByLabelText('Search personalization-simulation'), { target: { value: person.email } });
      expect(screen.queryAllByTestId('personalization-simulation-row')).toHaveLength(0);
    });

    it('shows the real values to a role with PII', () => {
      mount('simulation', 'Campaign Manager', { brandId });
      expect(row('personalization-simulation', person.id)).toHaveTextContent(person.email);
    });

    it('moves a person to the fallback as soon as consent is withdrawn', () => {
      const eligible = samplePeople(brandId, sampleOf(pack)).find(
        (p) => personEligibility(p, brandId, sampleOf(pack)).eligible,
      ) as (typeof customer.individuals)[number];
      mount('simulation', 'Campaign Manager', { brandId });
      act(() => {
        withdrawal(eligible.id, brandId, eligible.regionId).forEach((record) => view.consent.createIn(record));
      });
      const line = row('personalization-simulation', eligible.id);
      expect(line).toHaveTextContent('No valid consent');
      expect(line).toHaveTextContent('Fallback');
    });

    it('lists a next best action per persona', () => {
      mount('simulation', 'Campaign Manager', { brandId });
      expect(screen.getAllByTestId('personalization-next-best-row').length).toBeGreaterThan(0);
    });
  });

  describe('FR-9.1.02', () => {
    const rule = singleActiveRule(ctx);
    const last = variantsOfRule(rule.id, seed.variants).find((v) => v.status === 'Active') as Variant;

    it('blocks pausing the last active variant with a warning, and writes nothing', () => {
      mount('variants');
      const before = JSON.stringify(view.variants);
      fireEvent.click(inRow('personalization-variants', last.id, `Pause ${last.name}`));
      expect(screen.getByTestId('variant-block')).toHaveTextContent(/last active variant/);
      expect(JSON.stringify(view.variants)).toBe(before);
    });

    it('pauses another variant without changing the rule', () => {
      const owner = seed.rules.find((r) => r.id === managerTest.ruleId) as DecisionRule;
      const other = variantsOfRule(owner.id, seed.variants).find((v) => v.status === 'Active' && v.id !== owner.fallbackVariantId) as Variant;
      mount('variants');
      const before = JSON.stringify(ruleById(owner.id));
      fireEvent.click(inRow('personalization-variants', other.id, `Pause ${other.name}`));
      expect(variantById(other.id).status).toBe('Paused');
      expect(JSON.stringify(ruleById(owner.id))).toBe(before);
    });

    it('offers no variant actions to a read only role', () => {
      mount('variants', 'Brand Manager');
      expect(screen.queryByRole('button', { name: /^Pause / })).not.toBeInTheDocument();
    });
  });

  describe('FR-9.1.03', () => {
    const test = managerTest;

    it('steps on the labelled control, and the floor holds at every click', () => {
      mount('bandit');
      const detail = screen.getByTestId('bandit-detail');
      expect(detail).toHaveTextContent('Simulated traffic');
      for (let click = 1; click <= 5; click += 1) {
        fireEvent.click(within(detail).getByRole('button', { name: 'Simulate next step' }));
        const live = view.tests.find((t) => t.id === test.id) as BanditTest;
        expect(live.history).toHaveLength(test.history.length + click);
        const latest = live.history[live.history.length - 1];
        expect(floorHeld(latest.allocations, live.minimumSharePct, live.trafficPerStep)).toBe(true);
        expect(screen.getByTestId('floor-status')).toHaveTextContent('Floor held');
      }
    });

    it('keeps the simulate control from a role that cannot run the test', () => {
      mount('bandit', 'Brand Manager');
      expect(screen.queryByRole('button', { name: 'Simulate next step' })).not.toBeInTheDocument();
    });

    it('refuses a minimum share the variants cannot hold', () => {
      const first = seed.tests[0];
      mount('bandit', 'Campaign Manager');
      fireEvent.change(screen.getByLabelText('Minimum share, percent'), { target: { value: '60' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save minimum share' }));
      expect(screen.getByTestId('bandit-detail')).toHaveTextContent(/cannot each keep/);
      expect(view.tests.find((t) => t.id === first.id)?.minimumSharePct).toBe(first.minimumSharePct);
      expect(screen.getByLabelText('Minimum share, percent')).toHaveValue('60');
    });
  });

  describe('FR-9.1.04', () => {
    const test = thinTest(ctx);
    const thin = test.arms.find((a) => a.exposures < MINIMUM_EXPOSURES) as BanditArm;
    const rowId = `${test.id}-${thin.variantId}`;

    it('shows exposures and conversions but no lift below the minimum, on screen and in the CSV', () => {
      mount('lift');
      const line = row('personalization-lift', rowId);
      expect(line).toHaveTextContent(String(thin.exposures));
      expect(line).toHaveTextContent(`Needs ${MINIMUM_EXPOSURES} exposures`);
      expect(within(line).queryByTestId('lift-value')).not.toBeInTheDocument();

      fireEvent.click(screen.getAllByRole('button', { name: /csv|export/i })[0]);
      const rows = exportCsv.mock.calls[0][1] as Record<string, unknown>[];
      const name = seed.variants.find((v) => v.id === thin.variantId)?.name;
      const exported = rows.find((r) => r.Variant === name && r.Exposures === thin.exposures);
      expect(exported?.['Lift vs control']).toBe('');
    });

    it('shows a lift value on a variant above the minimum', () => {
      const rule = seed.rules.find((r) => r.id === test.ruleId);
      const shown = liftRows(test, rule).find((r) => r.result) as { id: string };
      mount('lift');
      expect(within(row('personalization-lift', `${test.id}-${shown.id}`)).getByTestId('lift-value')).toBeInTheDocument();
    });
  });

  describe('FR-9.1.05', () => {
    const broken = breakingVariant(ctx);

    it('refuses to activate a variant with a prohibited claim, and says why', () => {
      mount('variants');
      fireEvent.click(inRow('personalization-variants', broken.id, `Activate ${broken.name}`));
      expect(screen.getByTestId('variant-block')).toHaveTextContent(/prohibits/);
      expect(variantById(broken.id).status).toBe('Draft');
    });

    it('activates it once the copy is clean', () => {
      mount('variants', 'CMO');
      fireEvent.click(inRow('personalization-variants', broken.id, `Edit ${broken.name}`));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByTestId('variant-hits')).toBeInTheDocument();
      fireEvent.change(within(dialog).getByLabelText('Summary for this variant'), { target: { value: 'A plain promise.' } });
      expect(within(dialog).queryByTestId('variant-hits')).not.toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save variant' }));
      fireEvent.click(inRow('personalization-variants', broken.id, `Activate ${broken.name}`));
      expect(variantById(broken.id).status).toBe('Active');
    });

    it('lists every variant on the guardrails tab and marks the breaking one blocked', () => {
      mount('guardrails', 'CMO');
      expect(screen.getAllByTestId('personalization-guardrails-row')).toHaveLength(seed.variants.length);
      expect(row('personalization-guardrails', broken.id)).toHaveTextContent('Blocked');
      expect(screen.getByRole('tab', { name: /Guardrails \(1 blocked\)/ })).toBeInTheDocument();
    });

    it('picks up a rule added live in M4.2', () => {
      const clean = seed.variants.find((v) => v.status === 'Active') as Variant;
      const title = creative.entries.find((e) => e.id === clean.entryId)?.fields.title as string;
      const owner = seed.rules.find((r) => r.id === clean.ruleId) as DecisionRule;
      mount('guardrails', 'CMO');
      expect(row('personalization-guardrails', clean.id)).toHaveTextContent('Clear');
      act(() => {
        view.guardrails.createIn({ brandId: owner.brandId, type: 'Prohibited claim', wording: title, condition: 'Never.' } as RuleRecord, 'GRD');
      });
      expect(row('personalization-guardrails', clean.id)).toHaveTextContent('Blocked');
    });

    it('picks up an entry edited live in M6.2', () => {
      const clean = seed.variants.find((v) => v.status === 'Active') as Variant;
      const entry = creative.entries.find((e) => e.id === clean.entryId) as ContentEntry;
      mount('guardrails', 'CMO');
      act(() => {
        view.entries.updateIn(entry.id, { fields: { ...entry.fields, body: 'We deliver guaranteed results.' } });
      });
      expect(row('personalization-guardrails', clean.id)).toHaveTextContent('Blocked');
    });
  });

  it('shows governed tiles with a unit and the role mapping on screen', () => {
    mount('rules', 'CMO');
    expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
    expect(screen.getByTestId('role-note')).toHaveTextContent(/Personalization manager is held by Campaign Manager/);
  });

  it('labels the integration payload as simulated, and lets only the web developer set a placement', () => {
    mount('integration', 'Campaign Manager');
    expect(screen.getByText(/no decision service exists/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Set placement/ })).not.toBeInTheDocument();
    cleanup();
    mount('integration', 'Platform Admin');
    expect(screen.getAllByRole('button', { name: /^Set placement/ }).length).toBeGreaterThan(0);
  });
});
