/**
 * CPG pack, part 6: KPIs and metric results, PR, market intelligence, benchmarks and the
 * playbook.
 *
 * KPI-001 to KPI-008 are the Marketing Tool Demo tab's KPI dictionary. KPI-009 to KPI-012
 * are the Strategy tab's initiatives, with the data set's targets and its Finance rows as
 * the measurements. Four KPIs have no rows at all, and that is the honest state: the
 * subscription platform is not connected (KPI-003), the data set's sell-out is by retailer
 * and holds no household baskets (KPI-004), it holds no brand health survey results
 * (KPI-006). KPI-007 (PERF-005) reads "New listings secured (% of target SKUs listed)" and
 * carries invented weekly results for the India trade brands, owned by the Trade Marketer.
 * Decided 1 Dec: KPI-015 (media ROAS) and KPI-016 to KPI-020 (the store measures) are
 * illustrative and marked so; KPI-021 is STR-006's trade spend, read from the Finance tab.
 */

import type {
  AppRole,
  Benchmark,
  Competitor,
  CoverageItem,
  KPI,
  MarketTrend,
  MediaContact,
  MetricResult,
  PlaybookPattern,
  ShareOfVoice,
} from '../../../types';
import { BR, BW, GB, GP, HT, IN, SD, SH, US, at, d } from './base';

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

function kpi(
  id: string,
  name: string,
  metricKey: string,
  tier: KPI['tier'],
  unit: string,
  direction: KPI['direction'],
  target: number,
  period: string,
  attachedTo: KPI['attachedTo'],
  created: number,
  updated: number,
): KPI {
  return { id, name, metricKey, tier, unit, direction, target, period, attachedTo, createdAt: at(created, '10:00'), updatedAt: at(updated, '15:30') };
}

/**
 * Targets for KPI-001, 002, 005, 008, 013 and 014 are invented: the dictionary defines the
 * measures but sets no targets. KPI-009 to KPI-012 carry the Strategy tab's targets.
 * KPI-005 is a business-tier percentage, not reach: "Total reach" sums impressions only
 * (XC-009), and a consent rate is never added up.
 */
/**
 * PERF-003. Each role opens Performance on its own measures. Digital: page views, consent
 * coverage, share of voice, trial rate and media ROAS. Trade: listings, trade intensity and
 * multi-buy uplift. Store roles: store sales against target, promotion compliance,
 * out-of-stock rate, sampling contacts and display compliance.
 *
 * Decided 1 Dec: the data set holds no media ROAS KPI and no store measures, so KPI-015
 * to KPI-020 are illustrative (`illustrative`, shown as such): their targets and weekly
 * results are invented. The store measures are kept for Bazaar Square
 * (RT-IN-001), the store the Store Manager and Store Marketing Manager answer for, so the
 * store scope (PLAN-008) reads them.
 */
const DIGITAL: AppRole[] = ['VP of Digital Marketing', 'Performance Marketing Analyst'];
const TRADE: AppRole[] = ['Trade Marketer', 'Trade Marketing Specialist', 'VP of Retail'];
const STORE: AppRole[] = ['Store Manager', 'Store Marketing Manager'];
const FOCUS: Readonly<Record<string, AppRole[]>> = {
  'KPI-001': DIGITAL, 'KPI-005': DIGITAL, 'KPI-008': DIGITAL, 'KPI-013': DIGITAL, 'KPI-015': DIGITAL,
  'KPI-007': TRADE, 'KPI-010': TRADE, 'KPI-011': TRADE, 'KPI-014': TRADE, 'KPI-021': TRADE,
  'KPI-016': STORE, 'KPI-017': STORE, 'KPI-018': STORE, 'KPI-019': STORE, 'KPI-020': STORE,
};
const ILLUSTRATIVE = new Set(['KPI-015', 'KPI-016', 'KPI-017', 'KPI-018', 'KPI-019', 'KPI-020']);
/** PLAN-008: the store the store measures are kept for. */
const CHAIN_A = 'RT-IN-001';
const STORE_KPIS = new Set(['KPI-016', 'KPI-017', 'KPI-018', 'KPI-019', 'KPI-020']);

const kpiList: KPI[] = [
  kpi('KPI-001', 'Trial rate', 'trial_rate', 'conversion', '%', 'up', 4, 'FY2026', { campaignId: 'CMP-006' }, -150, -1),
  kpi('KPI-002', 'Repeat purchase rate', 'repeat_purchase_rate', 'conversion', '%', 'up', 30, 'FY2026', { strategyId: 'STR-004' }, -290, -1),
  kpi('KPI-003', 'Subscription churn rate', 'subscription_churn_rate', 'business', '%', 'down', 5, 'FY2027', { campaignId: 'CMP-009' }, -70, -10),
  kpi('KPI-004', 'Average basket value', 'avg_basket_value', 'business', 'EUR', 'up', 9.5, 'FY2026', { campaignId: 'CMP-014' }, -75, -2),
  kpi('KPI-005', 'Consent coverage', 'consent_coverage', 'business', '%', 'up', 75, 'FY2026', {}, -290, -1),
  /* SCORE-006 (assumption in the fix list): the index target is 46.0, the level the VP of Brand's
     goal lifts it to; the earlier 60 was invented and sat far above the tracker's 43.0. */
  kpi('KPI-006', 'Brand health index', 'brand_health_index', 'brand', 'index', 'up', 46, 'FY2026', {}, -290, -30),
  /* PERF-005: the trade roles' own measure, with an owner (the Trade Marketer, India, overlay STK-G04). */
  { ...kpi('KPI-007', 'New listings secured (% of target SKUs listed)', 'new_listings_secured', 'business', '%', 'up', 40, 'FY2026', {}, -290, -1), ownerStakeholderId: 'STK-G04' },
  kpi('KPI-008', 'Share of voice', 'share_of_voice', 'brand', '%', 'up', 20, 'FY2026', {}, -290, -1),
  kpi('KPI-009', 'Glow Pure India gross margin', 'gross_margin_gp_in', 'business', '%', 'up', 72, 'Aug-Oct 2026', { strategyId: 'STR-001' }, -292, -1),
  kpi('KPI-010', 'Sparkle Dish UK trade intensity', 'trade_intensity_sd_gb', 'business', '%', 'down', 20, 'Aug-Oct 2026', { strategyId: 'STR-002' }, -292, -1),
  kpi('KPI-011', 'Hearth Tea US trade intensity', 'trade_intensity_ht_us', 'business', '%', 'down', 25, 'Aug-Oct 2026', { strategyId: 'STR-003' }, -292, -1),
  kpi('KPI-012', 'Brightwash UK gross margin', 'gross_margin_bw_gb', 'business', '%', 'up', 43, 'Aug-Oct 2026', { strategyId: 'STR-005' }, -292, -1),
  kpi('KPI-013', 'Zero added sugar page views', 'zero_sugar_page_views', 'engagement', 'count', 'up', 450000, 'Q4-2026', { campaignId: 'CMP-005' }, -50, -1),
  kpi('KPI-014', 'Multi-buy uplift, India', 'multibuy_uplift', 'conversion', '%', 'up', 15, 'FY2026', { campaignId: 'CMP-001' }, -120, -6),
  /* PERF-003 (illustrative): paid media's return, sales value per unit of media spend. */
  kpi('KPI-015', 'Media ROAS', 'media_roas', 'business', 'x', 'up', 3, 'FY2026', {}, -60, -1),
  /* PERF-003 and PLAN-008 (illustrative): the Store Manager's five measures. Store sales
     are held in USD and read in the company's currency. */
  kpi('KPI-016', 'Store sales vs target', 'store_sales', 'business', 'USD', 'up', 1_150_000, 'Aug-Oct 2026', {}, -60, -1),
  kpi('KPI-017', 'Promotion compliance', 'promotion_compliance', 'business', '%', 'up', 95, 'Aug-Oct 2026', {}, -60, -1),
  kpi('KPI-018', 'Out-of-stock rate', 'out_of_stock_rate', 'business', '%', 'down', 3, 'Aug-Oct 2026', {}, -60, -1),
  kpi('KPI-019', 'Sampling contacts', 'sampling_contacts', 'engagement', 'count', 'up', 12_000, 'Aug-Oct 2026', {}, -60, -1),
  kpi('KPI-020', 'Display compliance', 'display_compliance', 'business', '%', 'up', 90, 'Aug-Oct 2026', {}, -60, -1),
  /* CAMP-007 (decided 1 Dec): Sparkle Dish India trade spend, STR-006's measure. The results
     are the Finance tab's; the 20.0% target is illustrative (the data set sets none). */
  kpi('KPI-021', 'Sparkle Dish India trade intensity', 'trade_intensity_sd_in', 'business', '%', 'down', 20, 'Aug-Oct 2026', { strategyId: 'STR-006' }, -60, -1),
];

export const kpis: KPI[] = kpiList.map((k) => ({
  ...k,
  ...(FOCUS[k.id] ? { focusRoles: FOCUS[k.id] } : {}),
  ...(ILLUSTRATIVE.has(k.id) ? { illustrative: true } : {}),
  ...(STORE_KPIS.has(k.id) ? { storeId: CHAIN_A } : {}),
}));

/* ------------------------------------------------------------------ */
/* Metric results                                                      */
/* ------------------------------------------------------------------ */

/** The ten Mondays the grid reports on, 24 August to 26 October 2026. */
const WEEK_OFFSETS = [-68, -61, -54, -47, -40, -33, -26, -19, -12, -5];
/** Each week's rollup lands the next Monday; the last, partial week rolls up on the clock's eve. */
const ROLLUP_OFFSETS = [-61, -54, -47, -40, -33, -26, -19, -12, -5, -1];
const WEEKS = WEEK_OFFSETS.map((o) => d(o));
const ROLLUP_AT = ROLLUP_OFFSETS.map((o) => at(o, '06:00'));

/**
 * Two August weeks, four September weeks and four October weeks. A strategy KPI measured
 * monthly in the Finance tab carries that month's figure on each of its weeks, so the
 * mean over the ten weeks is the Aug-Oct figure the Strategy tab reports.
 */
const monthly = (aug: number, sep: number, oct: number): number[] => [aug, aug, sep, sep, sep, sep, oct, oct, oct, oct];

let nextId = 1;
function block(kpiId: string | undefined, metricKey: string, dimensions: MetricResult['dimensions'], values: number[]): MetricResult[] {
  return values.map((value, i) => ({
    id: `MR-${String(nextId++).padStart(3, '0')}`,
    ...(kpiId ? { kpiId } : {}),
    metricKey,
    value,
    period: WEEKS[i],
    dimensions,
    createdAt: ROLLUP_AT[i],
    updatedAt: ROLLUP_AT[i],
  }));
}

export const metricResults: MetricResult[] = [
  // Trial rate, Silk Hair India repair ritual. Mean 4.23% against 4%: on track. Invented.
  ...block('KPI-001', 'trial_rate', { campaignId: 'CMP-006', brandId: SH, businessUnitId: 'BU-BPC', regionId: IN }, [3.8, 3.9, 4.0, 4.1, 4.2, 4.3, 4.4, 4.4, 4.5, 4.7]),
  // Repeat purchase rate, Silk Hair India. Mean 31.2% against 30%. Invented.
  ...block('KPI-002', 'repeat_purchase_rate', { brandId: SH, businessUnitId: 'BU-BPC', regionId: IN }, [29.6, 30.0, 30.4, 30.8, 31.0, 31.3, 31.7, 32.0, 32.4, 32.8]),
  // Consent coverage across the personas. The last week is the data set's 2026-10-31 refresh:
  // the mean of the twelve persona-brand consent rates, 66.0%. Earlier weeks are invented.
  // Mean 65.46% against 75%: at risk.
  ...block('KPI-005', 'consent_coverage', {}, [64.8, 65.0, 65.1, 65.3, 65.4, 65.6, 65.7, 65.8, 65.9, 66.0]),
  // PERF-005. New listings secured, % of each India trade brand's target SKUs listed at its
  // retailers. Invented: the data set holds no listing results. All three brands together
  // average 38.6% against 40%.
  ...block('KPI-007', 'new_listings_secured', { brandId: SH, businessUnitId: 'BU-BPC', regionId: IN }, [30, 32, 33, 35, 36, 38, 40, 41, 43, 44]),
  ...block('KPI-007', 'new_listings_secured', { brandId: SD, businessUnitId: 'BU-HC', regionId: IN }, [34, 35, 36, 37, 38, 39, 40, 41, 42, 42]),
  ...block('KPI-007', 'new_listings_secured', { brandId: GP, businessUnitId: 'BU-BPC', regionId: IN }, [33, 34, 35, 36, 37, 38, 39, 40, 41, 43]),
  // Share of voice. Mean 19.2% against 20%. Invented.
  ...block('KPI-008', 'share_of_voice', {}, [18.6, 18.8, 19.0, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.5]),
  // Finance tab gross margin, Glow Pure India: 72.2 / 72.1 / 72.0 (Aug / Sep / Oct).
  ...block('KPI-009', 'gross_margin_gp_in', { brandId: GP, businessUnitId: 'BU-BPC', regionId: IN }, monthly(72.2, 72.1, 72.0)),
  // Finance tab trade intensity, Sparkle Dish UK: 22.7 / 22.8 / 22.4. Mean 22.6% against
  // 20% (lower is better): at risk. The data set rates it Red.
  ...block('KPI-010', 'trade_intensity_sd_gb', { brandId: SD, businessUnitId: 'BU-HC', regionId: GB }, monthly(22.7, 22.8, 22.4)),
  // Finance tab trade intensity, Hearth Tea US: 27.1 / 27.0 / 26.6. Mean 26.9% against 25%.
  ...block('KPI-011', 'trade_intensity_ht_us', { brandId: HT, businessUnitId: 'BU-FR', regionId: US }, monthly(27.1, 27.0, 26.6)),
  // Finance tab gross margin, Brightwash UK: 41.1 / 41.1 / 41.3. Mean 41.2% against 43%.
  ...block('KPI-012', 'gross_margin_bw_gb', { brandId: BW, businessUnitId: 'BU-HC', regionId: GB }, monthly(41.1, 41.1, 41.3)),
  // Zero added sugar page views. Nothing before the 14 September launch; the last week
  // collapses because CRI-002 froze the campaign. Sum 241,000 against 450,000: off track.
  ...block('KPI-013', 'zero_sugar_page_views', { campaignId: 'CMP-005', channelId: 'CHN-003', brandId: HT, businessUnitId: 'BU-FR', regionId: US }, [0, 0, 0, 28000, 34000, 39000, 41000, 46000, 44000, 9000]),
  // Social reach for the live campaigns, for the channel comparison. Invented.
  ...block(undefined, 'impressions', { campaignId: 'CMP-001', channelId: 'CHN-002', brandId: SD, businessUnitId: 'BU-HC', regionId: IN }, [610000, 640000, 655000, 670000, 700000, 760000, 980000, 1150000, 1240000, 1020000]),
  ...block(undefined, 'impressions', { campaignId: 'CMP-006', channelId: 'CHN-002', brandId: SH, businessUnitId: 'BU-BPC', regionId: IN }, [410000, 420000, 430000, 445000, 450000, 470000, 480000, 495000, 505000, 520000]),
  ...block(undefined, 'impressions', { campaignId: 'CMP-003', channelId: 'CHN-002', brandId: HT, businessUnitId: 'BU-FR', regionId: US }, [520000, 540000, 500000, 495000, 505000, 510000, 515000, 520000, 430000, 380000]),
  ...block(undefined, 'email_opens', { campaignId: 'CMP-003', channelId: 'CHN-001', brandId: HT, businessUnitId: 'BU-FR', regionId: US }, [41000, 40500, 39800, 39500, 40100, 40400, 40800, 41200, 38900, 36500]),
];

/**
 * Multi-buy uplift, India: the Sales tab's two Sparkle Dish multi-buys at Bazaar Square,
 * each on the Monday of the week it started. 17.2% (PR-IN-2026-021, from
 * 4 August) and 21.4% (PR-IN-2026-023, from 1 October). Mean 19.3% against 15%.
 */
metricResults.push(
  {
    id: `MR-${String(nextId++).padStart(3, '0')}`,
    kpiId: 'KPI-014',
    metricKey: 'multibuy_uplift',
    value: 17.2,
    period: '2026-08-03',
    dimensions: { campaignId: 'CMP-001', channelId: 'CHN-006', brandId: SD, businessUnitId: 'BU-HC', regionId: IN },
    createdAt: at(-72, '06:00'),
    updatedAt: at(-72, '06:00'),
  },
  {
    id: `MR-${String(nextId++).padStart(3, '0')}`,
    kpiId: 'KPI-014',
    metricKey: 'multibuy_uplift',
    value: 21.4,
    period: '2026-09-28',
    dimensions: { campaignId: 'CMP-001', channelId: 'CHN-006', brandId: SD, businessUnitId: 'BU-HC', regionId: IN },
    createdAt: at(-6, '06:00'),
    updatedAt: at(-6, '06:00'),
  },
);

/** Decided 1 Dec, after every earlier row so their ids hold: STR-006's measure and the illustrative PERF-003 measures. */
metricResults.push(
  // Finance tab trade intensity, Sparkle Dish India: 20.6 / 20.6 / 20.3. Mean 20.5% against
  // the illustrative 20%.
  ...block('KPI-021', 'trade_intensity_sd_in', { brandId: SD, businessUnitId: 'BU-HC', regionId: IN }, monthly(20.6, 20.6, 20.3)),
  // PERF-003, illustrative. Media ROAS across paid media; mean 3.2x against 3.0x.
  ...block('KPI-015', 'media_roas', {}, [2.9, 3.0, 3.1, 3.0, 3.2, 3.3, 3.2, 3.4, 3.3, 3.4]),
  // PERF-003, illustrative. The store measures at Bazaar Square (India).
  // Store sales, held in USD: sum 1,118,000 against 1,150,000 (at risk).
  ...block('KPI-016', 'store_sales', { regionId: IN }, [104000, 106000, 108000, 110000, 111000, 112000, 114000, 116000, 118000, 119000]),
  // Promotion compliance: mean 92.4% against 95%.
  ...block('KPI-017', 'promotion_compliance', { regionId: IN }, [90, 91, 91, 92, 92, 93, 93, 94, 94, 94]),
  // Out-of-stock rate, lower is better: mean 3.4% against 3%.
  ...block('KPI-018', 'out_of_stock_rate', { regionId: IN }, [3.9, 3.8, 3.6, 3.5, 3.4, 3.3, 3.2, 3.2, 3.1, 3.0]),
  // Sampling contacts: sum 12,450 against 12,000 (the in-store sampling days).
  ...block('KPI-019', 'sampling_contacts', { regionId: IN }, [900, 1000, 1100, 1150, 1200, 1250, 1300, 1400, 1500, 1650]),
  // Display compliance: mean 87.1% against 90%.
  ...block('KPI-020', 'display_compliance', { regionId: IN }, [84, 85, 86, 86, 87, 87, 88, 89, 89, 90]),
);

/* ------------------------------------------------------------------ */
/* PR                                                                  */
/* ------------------------------------------------------------------ */

function contact(id: string, name: string, outlet: string, beat: string, regionId: string, relationship: MediaContact['relationship'], email: string, last: number, created: number): MediaContact {
  return { id, name, outlet, beat, regionId, relationship, email, lastInteractionAt: at(last, '14:00'), createdAt: at(created, '09:00'), updatedAt: at(last, '14:00') };
}

/** Outlets are invented. Journalists carry role-based names, as the data set names no one. */
export const mediaContacts: MediaContact[] = [
  contact('MCT-001', 'Grocery Editor, Aisle Weekly', 'Aisle Weekly', 'UK grocery and retail', GB, 'Strong', 'grocery.desk@aisleweekly.example', -20, -700),
  contact('MCT-002', 'Packaged Food Reporter, The Pantry Ledger', 'The Pantry Ledger', 'Packaged food and labelling', US, 'Warm', 'food.desk@pantryledger.example', -3, -600),
  contact('MCT-003', 'Beauty Editor, Glow Report India', 'Glow Report India', 'Beauty and personal care', IN, 'Strong', 'beauty.desk@glowreport.example', -10, -500),
  contact('MCT-004', 'Retail Correspondent, Mercado Hoje', 'Mercado Hoje', 'Varejo e bens de consumo', BR, 'New', 'varejo@mercadohoje.example', -30, -60),
  contact('MCT-005', 'Business Desk, Mumbai Market Daily', 'Mumbai Market Daily', 'FMCG and retail', IN, 'Warm', 'business.desk@mumbaimarket.example', -6, -400),
  contact('MCT-006', 'Consumer Affairs Reporter, Shelf Check', 'Shelf Check', 'Consumer rights and labelling', US, 'New', 'tips@shelfcheck.example', -5, -40),
  contact('MCT-007', 'Sustainability Writer, Green Basket', 'Green Basket', 'Packaging and refills', GB, 'Warm', 'editor@greenbasket.example', -22, -300),
  contact('MCT-008', 'Editora de Beleza, Revista Salão', 'Revista Salão', 'Cabelo e salões', BR, 'Strong', 'redacao@revistasalao.example', -2, -200),
];

function coverage(id: string, headline: string, outlet: string, mediaContactId: string, published: number, sentiment: CoverageItem['sentiment'], reach: number, slug: string, links: { campaignId?: string; communicationId?: string } = {}): CoverageItem {
  const when = at(published, '06:00');
  return { id, headline, outlet, mediaContactId, ...links, publishedAt: when, sentiment, reach, url: `https://${slug}`, createdAt: when, updatedAt: when };
}

export const coverageItems: CoverageItem[] = [
  coverage('COV-001', 'Sparkle Dish swaps UK multi-buys for a shallower price-off', 'Aisle Weekly', 'MCT-001', -20, 'Neutral', 180000, 'aisleweekly.example/news/sparkle-dish-price-off', { campaignId: 'CMP-015' }),
  coverage('COV-002', 'Shoppers question the "zero added sugar" line on Hearth Tea boxes', 'Shelf Check', 'MCT-006', -5, 'Negative', 420000, 'shelfcheck.example/labels/hearth-tea-zero-added-sugar', { campaignId: 'CMP-005' }),
  coverage('COV-003', 'Hearth Tea pauses label-led ads while it reviews complaints', 'The Pantry Ledger', 'MCT-002', -3, 'Neutral', 260000, 'pantryledger.example/brands/hearth-tea-pauses-ads', { communicationId: 'COM-026' }),
  coverage('COV-004', 'Sparkle Dish backs its plant-based claim with a certificate', 'Green Basket', 'MCT-007', -22, 'Positive', 95000, 'greenbasket.example/claims/sparkle-dish-plant-based', { campaignId: 'CMP-015', communicationId: 'COM-028' }),
  coverage('COV-005', 'Festive multi-buys lift dishwash at modern trade', 'Mumbai Market Daily', 'MCT-005', -6, 'Positive', 210000, 'mumbaimarket.example/fmcg/festive-multi-buys', { campaignId: 'CMP-001' }),
  coverage('COV-006', 'Glow Pure serum slips to 2027 after stability retest', 'Glow Report India', 'MCT-003', -10, 'Neutral', 140000, 'glowreport.example/launches/glow-pure-serum-2027', { campaignId: 'CMP-002' }),
  coverage('COV-007', 'Silk Hair anuncia parceria com salões de São Paulo', 'Revista Salão', 'MCT-008', -2, 'Positive', 70000, 'revistasalao.example/marcas/silk-hair-saloes', { campaignId: 'CMP-008' }),
  coverage('COV-008', 'Sparkle Dish replaces leaking pump closures', 'Aisle Weekly', 'MCT-001', -245, 'Neutral', 120000, 'aisleweekly.example/news/sparkle-dish-closures', { communicationId: 'COM-027' }),
];

/* ------------------------------------------------------------------ */
/* Market intelligence                                                 */
/* ------------------------------------------------------------------ */

/**
 * Competitors are invented. The data set names no competitor; its upside scenario
 * ("UK private label growth slows") is the one pressure it does name, so the first
 * tracked rival is UK grocery own-label.
 */
export const competitors: Competitor[] = [
  {
    id: 'CPT-001',
    name: 'UK grocery own-label',
    focusBrandIds: [SD, BW],
    summary: 'Retailer own-label dishwash and laundry in UK grocery and discount. The pressure behind the Strategy tab\'s upside case: if its growth slows, Sparkle Dish and Brightwash keep share without deeper promotions.',
    moves: [
      { date: d(-40), moveType: 'pricing', title: 'Discount chain cuts own-label dishwash shelf price', note: 'Lands as Sparkle Dish UK value share falls 0.4 points in October.' },
      { date: d(-12), moveType: 'launch', title: 'Own-label colour care liquid in 1 L', note: 'Same pack size as Brightwash Colour Care.' },
    ],
    alertTriggers: ['Own-label shelf price moves above five percent', 'Own-label colour care or refill launches', 'Sparkle Dish or Brightwash UK value share down more than 0.3 points'],
    createdAt: at(-500, '09:00'),
    updatedAt: at(-12, '09:00'),
  },
  {
    id: 'CPT-002',
    name: 'Verdant Leaf Tea Co.',
    focusBrandIds: [HT],
    summary: 'A US tea brand selling through club and grocery, leading on clean-label claims. Benefits most from doubt about the Hearth Tea label.',
    moves: [
      { date: d(-25), moveType: 'launch', title: 'Cold-brew bags with no added sugar', note: 'Arrives ahead of the Hearth Tea cold-brew sachet, due 2027-Q1.' },
      { date: d(-3), moveType: 'campaign', title: '"Nothing on our label we can\'t prove" social campaign', note: 'Started the week the Hearth Tea complaints were reported.' },
    ],
    alertTriggers: ['Any comparative label claim naming Hearth Tea', 'Club channel pricing changes', 'Cold-brew launches'],
    createdAt: at(-400, '09:00'),
    updatedAt: at(-3, '09:00'),
  },
  {
    id: 'CPT-003',
    name: 'Lumina Skin Labs',
    focusBrandIds: [GP, SH],
    summary: 'A premium beauty challenger in India and Brazil, quick to launch serums and to partner with salons.',
    moves: [
      { date: d(-50), moveType: 'launch', title: 'Lightweight serum launched in India', note: 'In the slot the Glow Pure serum missed when it slipped to 2027-Q1.' },
      { date: d(-15), moveType: 'partnership', title: 'Salon partnership programme in São Paulo', note: 'Weeks before the Silk Hair salon partner launch.' },
    ],
    alertTriggers: ['Serum or SPF launches in India or Brazil', 'Salon partnerships in Brazil', '"Dermatologist tested" claims in competing copy'],
    createdAt: at(-300, '09:00'),
    updatedAt: at(-15, '09:00'),
  },
];

/** Net sales and complaint rates by month, from the Finance and Customer Engagement tabs. */
export const marketTrends: MarketTrend[] = [
  {
    id: 'TRD-001',
    label: 'Home Care net sales by month',
    businessUnitId: 'BU-HC',
    series: [{ period: '2026-08', value: 11130 }, { period: '2026-09', value: 10880 }, { period: '2026-10', value: 11695 }],
    unit: 'EUR K',
    insight: 'October is up 7.5% on September, led by the festive multi-buy in India and the UK price-off; Sparkle Dish UK trade intensity is still the unit\'s highest at 22.4%.',
    sourceLabel: 'Finance tab, P&L by brand and market (Sparkle Dish and Brightwash, India and UK)',
    confidence: 0.9,
    createdAt: at(-60, '09:00'),
    updatedAt: at(-1, '09:00'),
  },
  {
    id: 'TRD-002',
    label: 'Beauty & Personal Care net sales by month',
    businessUnitId: 'BU-BPC',
    series: [{ period: '2026-08', value: 6410 }, { period: '2026-09', value: 6355 }, { period: '2026-10', value: 6770 }],
    unit: 'EUR K',
    insight: 'October is up 6.5% on September; Silk Hair India finished 6.8% above budget and Glow Pure Brazil holds the portfolio\'s highest gross margin at 74.8%.',
    sourceLabel: 'Finance tab, P&L by brand and market (Glow Pure and Silk Hair, all markets)',
    confidence: 0.9,
    createdAt: at(-60, '09:05'),
    updatedAt: at(-1, '09:05'),
  },
  {
    id: 'TRD-003',
    label: 'Hearth Tea US net sales by month',
    businessUnitId: 'BU-FR',
    series: [{ period: '2026-08', value: 2830 }, { period: '2026-09', value: 2710 }, { period: '2026-10', value: 2930 }],
    unit: 'EUR K',
    insight: 'October recovered to 2,930, but 20 below budget, and trade intensity at 26.6% is still the portfolio\'s highest.',
    sourceLabel: 'Finance tab, P&L by brand and market, and budget against actual',
    confidence: 0.9,
    createdAt: at(-60, '09:10'),
    updatedAt: at(-1, '09:10'),
  },
  {
    id: 'TRD-004',
    label: 'Hearth Tea US complaints per 100,000 units',
    businessUnitId: 'BU-FR',
    series: [{ period: '2026-08', value: 45.1 }, { period: '2026-09', value: 44.6 }, { period: '2026-10', value: 48.6 }],
    unit: 'per 100k units',
    insight: 'October\'s 48.6 is the highest US rate; label claim accuracy was 36 of the 88 October complaints, and Q3 NPS fell to 17.',
    sourceLabel: 'Customer Engagement tab, contacts and complaints, and complaint categories',
    confidence: 0.9,
    createdAt: at(-60, '09:15'),
    updatedAt: at(0, '08:00'),
  },
];

function sov(id: string, brandId: string, period: string, pct: number, offset: number): ShareOfVoice {
  return { id, brandId, period, pct, createdAt: at(offset, '09:00'), updatedAt: at(offset, '09:00') };
}

/** Invented: the data set holds no share-of-voice figures. */
export const shareOfVoice: ShareOfVoice[] = [
  sov('SOV-001', SD, '2026-Q1', 19, -205), sov('SOV-002', GP, '2026-Q1', 5, -205), sov('SOV-003', HT, '2026-Q1', 8, -205), sov('SOV-004', BW, '2026-Q1', 9, -205), sov('SOV-005', SH, '2026-Q1', 7, -205),
  sov('SOV-006', SD, '2026-Q2', 20, -114), sov('SOV-007', GP, '2026-Q2', 6, -114), sov('SOV-008', HT, '2026-Q2', 8, -114), sov('SOV-009', BW, '2026-Q2', 9, -114), sov('SOV-010', SH, '2026-Q2', 8, -114),
  sov('SOV-011', SD, '2026-Q3', 21, -22), sov('SOV-012', GP, '2026-Q3', 6, -22), sov('SOV-013', HT, '2026-Q3', 11, -22), sov('SOV-014', BW, '2026-Q3', 8, -22), sov('SOV-015', SH, '2026-Q3', 9, -22),
];

/* ------------------------------------------------------------------ */
/* Benchmarks & playbook                                               */
/* ------------------------------------------------------------------ */

function benchmark(id: string, metricKey: string, industryMedian: number, topQuartile: number, unit: string, channelKind?: Benchmark['channelKind']): Benchmark {
  return {
    id, metricKey, ...(channelKind ? { channelKind } : {}), industryMedian, topQuartile, unit,
    sourceLabel: 'Illustrative consumer goods benchmark: no source in the data set',
    createdAt: at(-380, '09:00'), updatedAt: at(-170, '09:00'),
  };
}

export const benchmarks: Benchmark[] = [
  benchmark('BMK-001', 'trial_rate', 3.2, 5.1, '%'),
  benchmark('BMK-002', 'repeat_purchase_rate', 26, 34, '%'),
  benchmark('BMK-003', 'consent_coverage', 62, 74, '%'),
  benchmark('BMK-004', 'share_of_voice', 15, 24, '%', 'social'),
  benchmark('BMK-005', 'multibuy_uplift', 12, 20, '%'),
  benchmark('BMK-006', 'subscription_churn_rate', 6.5, 3.8, '%'),
];

function pattern(id: string, title: string, situation: string, actions: string[], evidenceCampaignIds: string[], liftPct: number, created: number, updated: number): PlaybookPattern {
  return { id, title, situation, actions, evidenceCampaignIds, liftPct, createdAt: at(created, '09:00'), updatedAt: at(updated, '09:00') };
}

/** Lifts are the Sales tab's promotion uplifts. */
export const playbookPatterns: PlaybookPattern[] = [
  pattern('PBP-001', 'A shallower price-off instead of a deep multi-buy',
    'Trade intensity is over target in UK grocery and the brand still needs a seasonal moment.',
    ['Run a single 10% price-off at one chain', 'Support it with social, not a second promotion', 'Measure uplift against the planned spend', 'Compare with the last multi-buy before repeating'],
    ['CMP-015', 'CMP-004'], 12.6, -20, -5),
  pattern('PBP-002', 'Festive multi-buy at modern trade, India',
    'A festive season in India with modern trade carrying most of the listed volume.',
    ['Book the multi-buy at the lead modern trade chain for the whole festive window', 'Line up an earlier, shorter multi-buy in August as a test', 'Pair it with recipe content for the household purchaser'],
    ['CMP-001'], 21.4, -60, -6),
  pattern('PBP-003', 'Gift with purchase for premium beauty and hair',
    'A premium or salon-led brand needs trial without cutting its shelf price.',
    ['Keep the shelf price, add a gift', 'Disclose the gift as a relationship in creator posts', 'Cap spend at the plan: Brazil ran 18% over'],
    ['CMP-010', 'CMP-007'], 9.4, -30, -1),
];
