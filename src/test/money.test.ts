/**
 * XC-006 and FIN-003: one reporting currency and one rate. Meridian (cpg) reports in EUR
 * at 1.0710 USD per EUR; the other companies stay in USD.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PACK_ENV_VAR } from '@/lib/demoPack';
import {
  usdPerUnit, csvMoney, csvMoneyLabel, fmtMoneyIn, heldToShown, isMoneyUnit, reportingCurrency, shownCurrency, shownToHeld,
} from '@/lib/money';
import { fmtCurrency, fmtCurrencyShort, fmtUnitMoney } from '@/lib/format';
import { kpis as cpgKpis } from '@/data/seed/packs/cpg/measure';
import { draftFromRule, fmtAmount, heldAmount, ruleFromDraft } from '@/data/enterprise/finance';
import { approvalsRequired } from '@/data/enterprise/programs';
import { ENTERPRISE_CURRENCY, fmtKpiValue } from '@/data/enterprise/scorecard';

const meridian = () => vi.stubEnv(DEMO_PACK_ENV_VAR, 'cpg');
afterEach(() => vi.unstubAllEnvs());

describe('XC-006 one rate and one reporting currency', () => {
  it('uses the rate Meridian is configured with, the data set’s own', () => {
    meridian();
    expect(usdPerUnit('EUR')).toBe(1.071);
  });

  it('keeps the US companies in dollars', () => {
    vi.stubEnv(DEMO_PACK_ENV_VAR, 'default');
    expect(reportingCurrency()).toBe('USD');
    expect(fmtCurrency(4_152_000)).toBe('$4,152,000');
  });

  it('shows every held figure at Meridian in euros, never in dollars', () => {
    meridian();
    expect(reportingCurrency()).toBe('EUR');
    expect(shownCurrency('USD')).toBe('EUR');
    expect(fmtCurrency(4_152_000)).toBe('€3,876,751');
    expect(fmtMoneyIn(4_152_000, 'USD')).not.toContain('$');
    expect(fmtCurrencyShort(51_900_000 * usdPerUnit('EUR'))).toBe('€51.9M');
    expect(fmtMoneyIn(-12_963 * usdPerUnit('EUR'), 'USD')).toBe('−€12,963');
    expect(fmtKpiValue({ format: 'currency' }, 520_000, ENTERPRISE_CURRENCY)).toBe('€485,528'); // 485,527.5 rounds up; the fix list truncates
  });

  it('reads a typed euro amount back as held, and the reverse', () => {
    meridian();
    expect(shownToHeld(51_000, 'USD')).toBeCloseTo(54_621, 0);
    expect(heldToShown(55_000, 'USD')).toBeCloseTo(51_354, 0);
    expect(heldAmount(100, ENTERPRISE_CURRENCY)).toBeCloseTo(107.1, 6);
  });
});

describe('FIN-003 the approval limit in euros', () => {
  const rule = {
    id: 'RR-1', name: 'Within a brand', from: 'Media', to: 'Media', scope: 'Any', allowed: true,
    openFrom: '2026-01', openTo: '2026-12', maxSharePct: 50, limit: 55_000, active: true, note: 'n',
  } as const;

  it('reads "€51,354" and edits in euros', () => {
    meridian();
    expect(fmtAmount(rule.limit, ENTERPRISE_CURRENCY)).toBe('€51,354');
    const draft = draftFromRule(rule as never);
    expect(draft.limit).toBe('51354');
    expect(ruleFromDraft(draft, 'RR-1').limit).toBeCloseTo(55_000, -1);
  });

  it('applies a €51,000 move inside one brand at once, with no CFO gate', () => {
    meridian();
    const amount = heldAmount(51_000, ENTERPRISE_CURRENCY);
    expect(approvalsRequired({ amount, sourceBrandId: 'BRD-003', targetBrandId: 'BRD-003' }, rule.limit)).toEqual([]);
    /* At the old 1.08 the same move was $55,080, above the limit. */
    expect(51_000 * 1.08).toBeGreaterThan(rule.limit);
  });
});

describe('XC-006 the tiles\' short form is the company\'s', () => {
  const eur = (n: number) => n * usdPerUnit('EUR');

  it('at Meridian: one decimal from €1M, none from €1K, whole euros below', () => {
    meridian();
    expect(fmtCurrencyShort(eur(51_900_000))).toBe('€51.9M');
    expect(fmtCurrencyShort(eur(3_876_751))).toBe('€3.9M');
    expect(fmtCurrencyShort(eur(485_527))).toBe('€486K');
    expect(fmtCurrencyShort(eur(195_000))).toBe('€195K');
    expect(fmtCurrencyShort(eur(90))).toBe('€90');
    /* Rounding that fills the unit moves up one: never "€1000K". */
    expect(fmtCurrencyShort(eur(999_600))).toBe('€1M');
  });

  it('elsewhere the platform\'s form from the UI guidelines stays', () => {
    vi.stubEnv(DEMO_PACK_ENV_VAR, 'default');
    expect(fmtCurrencyShort(4_150_000)).toBe('$4.15M');
    expect(fmtCurrencyShort(260_800)).toBe('$260.8K');
    expect(fmtCurrencyShort(9_500)).toBe('$9,500');
  });
});

describe('XC-006 CSV money is in the shown currency, under a heading that names it', () => {
  it('at Meridian a held figure exports as whole euros under "(EUR)"', () => {
    meridian();
    expect(csvMoneyLabel('Budget')).toBe('Budget (EUR)');
    expect(csvMoney(891_072)).toBe(832_000);
    expect(csvMoney(1_830, 'EUR')).toBe(1_830);
    expect(csvMoney(10.49, 'EUR', 2)).toBe(10.49);
    expect(csvMoney('••••••')).toBe('••••••');
  });

  it('in a company that reports in dollars, a euro brand\'s figure exports in dollars', () => {
    vi.stubEnv(DEMO_PACK_ENV_VAR, 'default');
    expect(csvMoneyLabel('Spend')).toBe('Spend (USD)');
    expect(csvMoney(1_000, 'EUR')).toBe(1_080);
    expect(csvMoney(1_000)).toBe(1_000);
  });
});

describe('XC-006 KPI-004 is stated in euros', () => {
  it('Average basket value is an EUR measure and reads "€9.5", never USD', () => {
    meridian();
    const kpi = cpgKpis.find((k) => k.id === 'KPI-004');
    expect(kpi?.unit).toBe('EUR');
    expect(isMoneyUnit(kpi?.unit)).toBe(true);
    expect(fmtUnitMoney(kpi?.target ?? 0, kpi?.unit ?? '')).toBe('€9.5');
    expect(isMoneyUnit('%')).toBe(false);
    expect(isMoneyUnit('count')).toBe(false);
  });
});
