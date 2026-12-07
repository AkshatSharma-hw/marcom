/**
 * MKT-003 on Meridian. A Silk Hair reader's market page opens on Beauty & Personal Care
 * and on Silk Hair's own segment, shows only that category's sizing and tiles, cuts
 * other brands out of the methodology by the one XC-019 rule, and edits nothing that
 * reads against another category.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import {
  analysisWriteRefusal,
  categoriesInScope,
  defaultSegment,
  figureInScope,
  figureWriteRefusal,
  getMarketSeed,
  segmentInScope,
  type MarketScope,
} from '@/data/enterprise/market';
import { activeDemoPackId } from '@/lib/demoPack';
import type { AppRole } from '@/lib/rbac';
import MarketIntelligencePage from '@/pages/MarketIntelligencePage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const seed = getMarketSeed(PACK);
const segments = getBrandMarketSeed(PACK).targetSegments;
const SILK_HAIR = 'BRD-005';
const SILK: MarketScope = { heldBrandIds: [SILK_HAIR] };
const segment = (name: string) => segments.find((s) => s.name.startsWith(name)) as (typeof segments)[number];
const figure = (name: string) => seed.figures.find((f) => f.name === name) as (typeof seed.figures)[number];

describe('MKT-003: a Silk Hair reader\'s market scope', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('ties Salon-quality hair shoppers to Silk Hair, through the audience named for it', () => {
    expect(segment('Salon-quality hair shoppers').brandIds).toEqual([SILK_HAIR]);
    /* Silk Hair is not handed a second segment by position. */
    expect(segments.filter((s) => s.brandIds.includes(SILK_HAIR)).map((s) => s.name)).toEqual([
      'Salon-quality hair shoppers, India, Brazil and US',
    ]);
  });

  it('holds only Beauty & Personal Care, and opens on Silk Hair\'s segment', () => {
    expect(categoriesInScope(seed.categories, SILK).map((c) => c.name)).toEqual(['Beauty & Personal Care']);
    const inScope = segments.filter((s) => segmentInScope(s, SILK, seed.categories));
    expect(inScope.some((s) => s.brandIds.length > 0 && !s.brandIds.includes(SILK_HAIR))).toBe(false);
    expect(defaultSegment(inScope, SILK)?.name).toBe('Salon-quality hair shoppers, India, Brazil and US');
    /* With no held list (the CMO) the first segment still leads. */
    expect(defaultSegment(segments, {})?.id).toBe(segments[0].id);
  });

  it('leaves other categories\' figures out', () => {
    expect(figureInScope(figure('Home Care market size'), SILK, seed.categories)).toBe(false);
    expect(figureInScope(figure('Foods & Refreshment market size'), SILK, seed.categories)).toBe(false);
    expect(figureInScope(figure('Beauty & Personal Care market size'), SILK, seed.categories)).toBe(true);
    expect(figureInScope(figure('Glow Pure share of voice'), SILK, seed.categories)).toBe(false);
    expect(figureWriteRefusal(figure('Home Care penetration estimate'), SILK, seed.categories)).toBe(
      'This figure is on a category outside your brands, so you cannot propose a change to it.',
    );
    expect(figureWriteRefusal(figure('Home Care penetration estimate'), {}, seed.categories)).toBeNull();
  });

  it('keeps the analysts off entries that read against Home Care', () => {
    const homeCare = segment('Time-pressed household cooks');
    for (const role of ['Market Research Analyst', 'Junior Analyst'] as AppRole[]) {
      expect(analysisWriteRefusal(role, homeCare, SILK, seed.categories), role).toBe(
        'Entries here read against Home Care, outside your brands.',
      );
      expect(analysisWriteRefusal(role, segment('Salon-quality hair shoppers'), SILK, seed.categories), role).toBeNull();
      /* An analyst who holds every brand keeps the Home Care entries. */
      expect(analysisWriteRefusal(role, homeCare, {}, seed.categories), role).toBeNull();
    }
  });
});

describe('MKT-003 on the Meridian market page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const mountAs = (tab: string, role: AppRole, userId: string) => {
    localStorage.setItem('marcomm-user', userId);
    return mountPage(MarketIntelligencePage, `/market?tab=${tab}`, role);
  };

  it('opens PESTEL and SWOT on Salon-quality hair shoppers for the Product Marketing Associate', () => {
    mountAs('analysis', 'Product Marketing Associate', 'STK-O15');
    expect(screen.getByRole('combobox', { name: 'Segment' })).toHaveTextContent('Salon-quality hair shoppers, India, Brazil and US');
    expect(document.body.textContent).toContain('Reads against Beauty & Personal Care.');
    expect(document.body.textContent).not.toContain('Reads against Home Care');
  });

  it('shows the Product Marketing Associate only Beauty & Personal Care sizing, with other brands cut by the one rule', () => {
    mountAs('sizing', 'Product Marketing Associate', 'STK-O15');
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Beauty & Personal Care');
    const text = document.body.textContent ?? '';
    expect(text).toContain('€14.0bn');
    expect(text).not.toContain('€6.0bn');
    expect(text).not.toMatch(/Home Care|Foods & Refreshment|Sparkle Dish|Brightwash|Hearth Tea|Glow Pure/);
    expect(text).not.toMatch(/another brand/i);
    expect(text).toContain('Silk Hair (+1 brand outside your scope)');
  });

  it('shows only the Beauty & Personal Care tiles on the Executive view', () => {
    mountAs('executive', 'Product Marketing Associate', 'STK-O15');
    const view = screen.getByTestId('executive-view');
    expect(within(view).getByRole('region', { name: 'Beauty & Personal Care' })).toBeTruthy();
    expect(within(view).queryByRole('region', { name: 'Home Care' })).toBeNull();
    expect(within(view).queryByRole('region', { name: 'Foods & Refreshment' })).toBeNull();
    expect(view.textContent).not.toMatch(/Home Care|another brand/i);
  });

  it('keeps the Market Research Analyst\'s Edit and Delete to the Silk Hair segment', () => {
    mountAs('analysis', 'Market Research Analyst', 'STK-O21');
    expect(screen.getAllByRole('button', { name: /^Delete entry / }).length).toBeGreaterThan(0);

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Segment' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Time-pressed household cooks, UK and US' }));
    expect(screen.queryAllByRole('button', { name: /^Delete entry / })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Edit entry / })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Add .* entry$/ })).toHaveLength(0);
    expect(document.body.textContent).toContain('Entries here read against Home Care, outside your brands.');
  });

  it('offers the Market Research Analyst no Home Care figure to propose on Refinement', () => {
    mountAs('refinement', 'Market Research Analyst', 'STK-O21');
    expect(document.body.textContent).not.toContain('Home Care penetration estimate');
  });
});
