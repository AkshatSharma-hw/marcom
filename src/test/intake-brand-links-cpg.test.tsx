/**
 * PLAN-003 on Meridian. An intake request links only to a focus area, goal and personas of
 * its own brand: the seeded requests do, the form offers only the chosen brand's, and
 * submit refuses another brand's with "This goal belongs to Glow Pure. Choose a Hearth Tea goal."
 */

import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { seededHeldScope } from '@/data/enterprise/access';
import {
  focusAreaBrandOf, getPlanningSeed, personasForBrands, validateIntakeSubmission, type IntakeForm,
} from '@/data/enterprise/planning';
import { businessModelOf, channelsForBrand } from '@/data/enterprise';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const seed = getPlanningSeed(PACK);
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const brandName = (id: string) => db.brands.find((b) => b.id === id)?.name ?? id;
const focusNamed = (name: string) => edb.focusAreas.find((f) => f.name === name);
const goalOf = (id: string) => edb.goals.find((g) => g.id === id);
const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name;
const HEARTH = 'Lead Hearth Tea\'s autumn with the zero-added-sugar claim';

const contextFor = () => ({
  goals: edb.goals,
  focusAreas: edb.focusAreas,
  modelOf: (id: string) => businessModelOf(id, edb),
  channelKindsOf: (id: string) => channelsForBrand(id, edb).map((c) => c.kind),
  personas: db.customerPersonas,
  brandName,
});

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PLAN-003: a request links to its own brand only', () => {
  it('names a brand on every Meridian focus area and persona', () => {
    expect(activeDemoPackId()).toBe(PACK);
    /* STRAT-004 adds a company focus area, Brand health, with no strategy and no brand. */
    for (const focus of edb.focusAreas.filter((f) => f.strategyId)) expect(focus.planBrandId, focus.name).toBeTruthy();
    expect(edb.focusAreas.filter((f) => !f.strategyId).map((f) => f.name)).toEqual(['Brand health']);
    for (const persona of db.customerPersonas) expect(persona.servesBrandIds?.length, persona.name).toBeGreaterThan(0);
  });

  it('seeds every request on its own brand\'s focus area, goal and personas', () => {
    for (const request of edb.intakeRequests) {
      expect(focusAreaBrandOf(request.focusAreaId, edb.focusAreas), request.name).toBe(request.brandId);
      expect(goalOf(request.goalId)?.focusAreaId, request.name).toBe(request.focusAreaId);
      for (const id of seed.requestPersonas[request.id]) {
        expect(db.customerPersonas.find((p) => p.id === id)?.servesBrandIds, `${request.name} ${id}`).toContain(request.brandId);
      }
    }
  });

  it('links the Hearth Tea request to the Hearth Tea focus area, its label-honesty goal and its personas', () => {
    const request = edb.intakeRequests.find((r) => r.name === HEARTH);
    expect(request?.focusAreaId).toBe(focusNamed('Hearth Tea club trade discipline in US')?.id);
    /* STRAT-006: the claim reference moved from the title into the goal's source. */
    expect(goalOf(request?.goalId ?? '')?.title).toMatch(/^Lead the club range on label honesty: "Zero added sugar" only/);
    expect(goalOf(request?.goalId ?? '')?.source).toBe('Claim CL-2026-013');
    const names = seed.requestPersonas[request?.id ?? ''].map(personaName);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('Value-seeking laundry shopper');
    expect(names).not.toContain('Salon-quality hair shopper');
    const scalp = edb.intakeRequests.find((r) => r.name === 'Silk Hair scalp-care shampoo');
    expect(scalp?.focusAreaId).toBe(focusNamed('Silk Hair India growth')?.id);
  });

  it('refuses a Hearth Tea request on a Glow Pure focus area, goal or persona', () => {
    const glowFocus = focusNamed('Premiumisation of Glow Pure in India');
    const glowGoal = edb.goals.find((g) => g.focusAreaId === glowFocus?.id && g.status === 'Active');
    const hearth = brandId('Hearth Tea');
    const form: IntakeForm = {
      name: 'Hearth Tea autumn', brandId: hearth, goalId: glowGoal?.id ?? '', focusAreaId: glowFocus?.id ?? '',
      outputType: 'Promotion', channelKind: channelsForBrand(hearth, edb)[0].kind, requestedBudget: 10_000,
      ownerStakeholderId: db.stakeholders[0].id, requiredBy: '2027-03-01', attachments: [], lessonIds: [],
      personaIds: ['PER-006'], scores: { goalFit: 5, reach: 5, cost: 5, risk: 5, dependency: 5 },
    };
    const errors = validateIntakeSubmission(form, contextFor());
    expect(errors.goalId).toBe('This goal belongs to Glow Pure. Choose a Hearth Tea goal.');
    expect(errors.focusAreaId).toBe('This focus area belongs to Glow Pure. Choose a Hearth Tea focus area.');
    expect(errors.personaIds).toBe('Premium skincare enthusiast is not a Hearth Tea persona. Choose a Hearth Tea persona.');

    const own = focusNamed('Hearth Tea club trade discipline in US');
    const ownGoal = edb.goals.find((g) => g.focusAreaId === own?.id && g.status === 'Active');
    const fixed = { ...form, focusAreaId: own?.id ?? '', goalId: ownGoal?.id ?? '', personaIds: personasForBrands(db.customerPersonas, [hearth]).map((p) => p.id).slice(0, 1) };
    const clean = validateIntakeSubmission(fixed, contextFor());
    expect(clean.goalId).toBeUndefined();
    expect(clean.focusAreaId).toBeUndefined();
    expect(clean.personaIds).toBeUndefined();
  });

  it('offers the Brand Manager, Home Care only its own Home Care brands\' focus areas in a new request', () => {
    const person = db.stakeholders.find((s) => s.name === 'Brand Manager, Home Care') ?? { id: 'STK-G09' };
    /* Report R19 (merged) seats Brightwash beside Sparkle Dish on this Brand Manager, so before a
       brand is chosen the form offers both Home Care brands' focus areas, and no other brand's. */
    const held = [brandId('Sparkle Dish'), brandId('Brightwash')];
    expect(seededHeldScope(person.id, PACK).brandIds).toEqual(held);
    localStorage.setItem('marcomm-user', person.id);
    mountPage(PlanningPage, '/planning', 'Brand Manager');
    fireEvent.click(screen.getAllByRole('button', { name: /New request/ })[0]);
    fireEvent.keyDown(document.getElementById('req-focus') as HTMLElement, { key: 'Enter' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('Multi-buy reduction in UK grocery');
    expect(offered).toContain('Brightwash UK margin recovery');
    expect(offered).not.toContain('Premiumisation of Glow Pure in India');
    expect(offered).toEqual(edb.focusAreas.filter((f) => held.includes(f.planBrandId ?? '')).map((f) => f.name));
  });
});
