/**
 * XC-009. "Total reach" is the sum of the impressions metric over the person's scope and
 * the weeks shown, stated with its unit and period. Percentages are never summed: at
 * Meridian (cpg) the old rule added the ten weekly consent-coverage rates (KPI-005) and
 * showed "654.6" to everyone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getPackDB } from '@/data/seed';
import {
  IMPRESSIONS_METRIC_KEY,
  kpiSummary,
  metricSeries,
  totalReachText,
} from '@/data/selectors';
import { DEMO_PACKS, type DemoPackId } from '@/lib/demoPack';
import { fmtCountShort } from '@/lib/format';
import { installDomStubs, loadApp, mountRoute } from './sweep/harness';

const cpg = getPackDB('cpg');
const brandId = (name: string): string => {
  const brand = cpg.brands.find((b) => b.name === name);
  if (!brand) throw new Error(`No brand ${name}`);
  return brand.id;
};

describe('fmtCountShort, the short count form', () => {
  it('shows one decimal from a million, none from a thousand, whole below', () => {
    expect(fmtCountShort(17_965_000)).toBe('18.0M');
    expect(fmtCountShort(8_425_000)).toBe('8.4M');
    expect(fmtCountShort(4_625_000)).toBe('4.6M');
    expect(fmtCountShort(486_200)).toBe('486K');
    expect(fmtCountShort(90)).toBe('90');
    expect(fmtCountShort(0)).toBe('0');
  });

  it('moves up a unit when rounding fills the one below', () => {
    expect(fmtCountShort(999_600)).toBe('1.0M');
    expect(fmtCountShort(999_960_000)).toBe('1.0B');
  });
});

describe('XC-009 Total reach at Meridian', () => {
  it('no longer counts consent coverage as reach', () => {
    const consent = cpg.kpis.find((k) => k.metricKey === 'consent_coverage');
    expect(consent?.tier).not.toBe('reach');
  });

  it('sums the impressions for all brands over the last 10 weeks', () => {
    const summary = kpiSummary(cpg, {});
    expect(summary.totalReach).toBe(17_965_000);
    expect(summary.reachWindow).toEqual({ from: '2026-08-24', to: '2026-10-26', weeks: 10 });
    expect(totalReachText(summary)).toEqual({
      value: '18.0M',
      sub: 'impressions, last 10 weeks',
      phrase: '18.0M impressions in the last 10 weeks',
    });
  });

  it.each([
    ['Sparkle Dish', 8_425_000, '8.4M'],
    ['Hearth Tea', 4_915_000, '4.9M'],
    ['Silk Hair', 4_625_000, '4.6M'],
  ])('narrows to %s', (name, total, shown) => {
    const summary = kpiSummary(cpg, { brandId: brandId(name) });
    expect(summary.totalReach).toBe(total);
    expect(totalReachText(summary).value).toBe(shown);
    expect(totalReachText(summary).sub).toBe('impressions, last 10 weeks');
  });

  it.each([['Glow Pure'], ['Brightwash']])('says %s has no impressions recorded', (name) => {
    const summary = kpiSummary(cpg, { brandId: brandId(name) });
    expect(summary.totalReach).toBe(0);
    expect(summary.reachRowCount).toBe(0);
    expect(totalReachText(summary)).toEqual({
      value: '—',
      sub: 'No impressions recorded in your scope',
      phrase: null,
    });
  });
});

describe('XC-009 the same rule in every pack', () => {
  const packs = Object.keys(DEMO_PACKS) as DemoPackId[];

  it.each(packs.map((p) => [p]))('%s: Total reach equals the weekly impressions chart, and no percentage is in it', (pack) => {
    const db = getPackDB(pack);
    const scopes = [{}, ...db.brands.map((b) => ({ brandId: b.id }))];
    for (const scope of scopes) {
      const summary = kpiSummary(db, scope);
      const charted = metricSeries(db, IMPRESSIONS_METRIC_KEY, scope).reduce((sum, p) => sum + p.value, 0);
      expect(summary.totalReach, JSON.stringify(scope)).toBe(charted);
    }
    const rateKeys = new Set(db.kpis.filter((k) => k.unit === '%').map((k) => k.metricKey));
    expect(rateKeys.has(IMPRESSIONS_METRIC_KEY)).toBe(false);
  });
});

describe('XC-009 on the pages, Meridian', () => {
  let app: Awaited<ReturnType<typeof loadApp>>;

  beforeAll(async () => {
    installDomStubs();
    app = await loadApp('cpg');
  }, 60_000);

  afterAll(() => {
    localStorage.clear();
  });

  const tileText = (text: string): string => {
    const at = text.indexOf('Total reach');
    return at === -1 ? '' : text.slice(at, at + 80);
  };

  it('Command center as CMO reads "18.0M impressions, last 10 weeks"', async () => {
    localStorage.clear();
    localStorage.setItem('marcomm-role', 'CMO');
    const { texts, crashed } = await mountRoute(app.App, '/dashboard', false);
    expect(crashed).toBe(false);
    expect(tileText(texts[0].text)).toContain('18.0Mimpressions, last 10 weeks');
    expect(texts[0].text).not.toContain('654.6');
  }, 45_000);

  it('Command center as Brand Manager, Beauty & Personal Care reads "4.6M impressions, last 10 weeks"', async () => {
    localStorage.clear();
    localStorage.setItem('marcomm-role', 'Brand Manager');
    localStorage.setItem('marcomm-user', app.users.overlayIdOf('oneBrand'));
    const { texts, crashed } = await mountRoute(app.App, '/dashboard', false);
    expect(crashed).toBe(false);
    expect(tileText(texts[0].text)).toContain('4.6Mimpressions, last 10 weeks');
  }, 45_000);

  it('Board pack reads the same as the CMO tile, in the tile and the summary', async () => {
    localStorage.clear();
    localStorage.setItem('marcomm-role', 'CMO');
    const { texts, crashed } = await mountRoute(app.App, '/reports', false);
    expect(crashed).toBe(false);
    const text = texts[0].text;
    expect(text).toContain('The portfolio delivered 18.0M impressions in the last 10 weeks.');
    expect(tileText(text.slice(text.indexOf('Executive summary')))).toContain('18.0Mimpressions, last 10 weeks');
    expect(text).not.toContain('654.6');
  }, 45_000);
});
