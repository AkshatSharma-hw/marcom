/**
 * XC-003: one scope line built from what the reader holds, a record outside the
 * reader's scope that says so, and content with no campaign scoped by where its brand runs.
 */
import { describe, expect, it } from 'vitest';
import { getPackDB } from '@/data/seed';
import { scopeDB, type AccessView } from '@/data/enterprise/accessView';
import { rollupLabelOf, scopeLabelOf } from '@/data/enterprise/scopeLabel';
import { outsideScopeOf, outsideScopeSentence, readerScopeOf } from '@/data/useOutsideScope';

const whole = getPackDB('cpg');
const brand = (name: string) => whole.brands.find((b) => b.name === name)!;
const region = (name: string) => whole.regions.find((r) => r.name === name)!;
const unit = (name: string) => whole.businessUnits.find((u) => u.name === name)!;

function view(partial: Partial<AccessView>): AccessView {
  return {
    role: 'Regional Marketing Lead', userId: 'U', restricted: true,
    brandIds: null, businessUnitIds: null, regionIds: null, productIds: null, removed: false,
    ...partial,
  } as AccessView;
}

describe('XC-003 scope line', () => {
  it('names one held brand, its unit and all regions', () => {
    const mine = { brands: [brand('Silk Hair')], businessUnits: [unit('Beauty & Personal Care')], regions: whole.regions };
    expect(scopeLabelOf({}, mine, whole)).toBe('Silk Hair · Beauty & Personal Care · All regions');
  });

  it('names two held brands rather than "All my brands"', () => {
    const mine = { brands: [brand('Sparkle Dish'), brand('Silk Hair')], businessUnits: whole.businessUnits, regions: whole.regions };
    expect(scopeLabelOf({}, mine, whole)).toBe('Sparkle Dish, Silk Hair · All business units · All regions');
    expect(rollupLabelOf(mine, whole)).toBe('Your brands: Sparkle Dish + Silk Hair');
    expect(rollupLabelOf(whole, whole)).toBeNull();
  });

  it('names a held region, and the top-bar filter wins where it is set', () => {
    const mine = { brands: whole.brands, businessUnits: whole.businessUnits, regions: [region('India')] };
    expect(scopeLabelOf({}, mine, whole)).toBe('All brands · All business units · India');
    expect(scopeLabelOf({ brandId: brand('Sparkle Dish').id }, mine, whole)).toBe('Sparkle Dish · All business units · India');
  });

  it('reads "All" for the whole company', () => {
    expect(scopeLabelOf({}, whole, whole)).toBe('All brands · All business units · All regions');
  });
});

describe('XC-003 records outside the reader scope', () => {
  const india = view({ regionIds: [region('India').id] });
  const mine = scopeDB(whole, india, 'cpg');

  it('hides content with no campaign whose brand does not run in a held region', () => {
    const hearth = whole.contents.find((c) => c.id === 'CNT-026')!;
    expect(hearth.campaignId).toBeUndefined();
    expect(mine.contents.some((c) => c.id === 'CNT-026')).toBe(false);
    expect(mine.communications.some((c) => c.id === 'COM-026')).toBe(false);
    /* Campaign-less content of a brand that does run in India stays, unless every version
       of it names another market (U-10: the Brazil daily cream page, CNT-030, is Brazil's). */
    const indiaBrands = new Set(whole.campaigns.filter((c) => c.regionIds.includes(region('India').id)).map((c) => c.brandId));
    const elsewhere = (id: string) => {
      const versions = whole.contentVersions.filter((v) => v.contentId === id);
      return versions.length > 0 && versions.every((v) => v.regionId !== undefined && v.regionId !== region('India').id);
    };
    const kept = whole.contents.filter((c) => !c.campaignId && indiaBrands.has(c.brandId) && !elsewhere(c.id));
    expect(kept.length).toBeGreaterThan(0);
    for (const c of kept) expect(mine.contents.some((m) => m.id === c.id), c.id).toBe(true);
    expect(elsewhere('CNT-030')).toBe(true);
    expect(mine.contents.some((c) => c.id === 'CNT-030')).toBe(false);
    expect(mine.communications.some((c) => c.id === 'COM-031')).toBe(false);
  });

  it('says a record is outside the scope and names its owner, not that it does not exist', () => {
    const outside = outsideScopeOf('communications', 'COM-026', mine, whole)!;
    expect(outside.readerScope).toBe('India');
    expect(outsideScopeSentence('communication', outside)).toMatch(
      /^This communication is outside your brands and regions \(India\)\. Ask the owner, .+, for access\.$/,
    );
    expect(outsideScopeOf('communications', 'COM-999', mine, whole)).toBeNull();
    const visible = mine.communications[0];
    expect(outsideScopeOf('communications', visible.id, mine, whole)).toBeNull();
  });

  it('describes a one-brand reader by brand and region', () => {
    const mineRows = { brands: [brand('Silk Hair')], businessUnits: [unit('Beauty & Personal Care')], regions: [region('India')] };
    expect(readerScopeOf(mineRows, whole)).toBe('Silk Hair, India');
  });
});
