/**
 * Halvern pack: KPIs, metric results, PR, market intelligence, benchmarks and playbook.
 *
 * KPIs KPI-001 to KPI-005 are the data set's five strategy initiatives with their exact
 * targets and actuals. The data set gives one year-to-date or October actual per
 * initiative, so each carries one fact row in the week of 26 October; where it gives
 * August and September too (consumer churn), those months are rows of the same metric
 * with no KPI link, so the trend shows without changing the attainment:
 *   KPI-001 recurring revenue growth   6.1 of 8.0%      -> at risk
 *   KPI-002 cloud migration pipeline   96,400k of 120,000k -> at risk
 *   KPI-003 security attach rate       37.2 of 35.0%    -> on track
 *   KPI-004 composite SLA attainment   97.6 of 98.5%    -> on track in the app's bands
 *                                       (amber under the data set's 5 percent rule)
 *   KPI-005 consumer churn (down)      2.9 against 2.5% -> at risk
 * KPI-006 to KPI-013 are invented campaign KPIs. KPI-007, KPI-008 and KPI-009 belong to
 * campaigns that have not started (CMP-001, CMP-002, CMP-004) and have no data. KPI-006,
 * the winter offer, is off track because CRI-002 froze it.
 *
 * Further fact rows with no KPI carry the data set's monthly and October figures: gross
 * sales by brand (August to October), complaint rate per 100,000 sell-out units, NPS,
 * the brand comparison on KPI version KV-2026.10 and consent rate per brand. Weekly
 * impressions and open rates for live campaigns are invented.
 *
 * Media contacts are named by role, as the data set names people. Every outlet,
 * competitor, share-of-voice figure, benchmark and playbook pattern is invented: the
 * data set holds none of them.
 */

import type {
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
import { BRAND, METRIC_ROLLUP_OFFSETS, METRIC_WEEK_OFFSETS, REGION, at, d, on } from './clock';

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

const kpi = (
  id: string,
  name: string,
  metricKey: string,
  tier: KPI['tier'],
  unit: string,
  direction: KPI['direction'],
  target: number,
  period: string,
  attachedTo: KPI['attachedTo'],
  createdAt: string,
  updatedAt: string,
): KPI => ({ id, name, metricKey, tier, unit, direction, target, period, attachedTo, createdAt, updatedAt });

export const kpis: KPI[] = [
  kpi('KPI-001', 'Managed Services recurring revenue growth (INI-01)', 'managed_revenue_growth', 'business', '%', 'up', 8.0, 'FY2026', { strategyId: 'STR-001' }, on('2026-01-12', '09:00'), at(-5, '10:00')),
  kpi('KPI-002', 'Cloud migration pipeline (INI-02)', 'cloud_migration_pipeline', 'business', 'EUR', 'up', 120_000_000, 'FY2026', { strategyId: 'STR-002' }, on('2026-01-12', '09:00'), at(-5, '10:00')),
  kpi('KPI-003', 'Security attach rate on managed contracts (INI-03)', 'security_attach_rate', 'business', '%', 'up', 35.0, 'FY2026', { strategyId: 'STR-003' }, on('2026-01-12', '09:00'), at(-5, '10:00')),
  kpi('KPI-004', 'Composite SLA attainment (INI-04)', 'sla_attainment', 'business', '%', 'up', 98.5, 'FY2026', { strategyId: 'STR-004' }, on('2026-01-12', '09:00'), at(-5, '10:00')),
  kpi('KPI-005', 'Consumer subscriber churn per month (INI-05)', 'subscription_churn', 'business', '%', 'down', 2.5, 'FY2026', { strategyId: 'STR-005' }, on('2026-01-12', '09:00'), at(-5, '10:00')),
  kpi('KPI-006', 'Winter offer upgrades', 'winter_offer_upgrades', 'conversion', 'count', 'up', 3_000, 'Q4-2026', { campaignId: 'CMP-005' }, on('2026-09-21', '10:00'), at(-2, '10:00')),
  kpi('KPI-007', 'Pilot sites converted to contract', 'pilot_sites_contracted', 'conversion', 'count', 'up', 2, 'Q1-2027', { campaignId: 'CMP-001' }, at(-38, '10:00'), at(-30, '10:00')),
  kpi('KPI-008', 'MDR qualified opportunities, DE and NL', 'mdr_qualified_opportunities', 'conversion', 'count', 'up', 40, 'Q1-2027', { campaignId: 'CMP-002' }, at(-27, '10:00'), at(-20, '10:00')),
  kpi('KPI-009', 'Cloud Platform Operations pipeline, France', 'cpo_pipeline_fr', 'business', 'EUR', 'up', 3_000_000, 'Q2-2027', { campaignId: 'CMP-004' }, at(-18, '10:00'), at(-14, '10:00')),
  kpi('KPI-010', 'Cloud Migration Assessments booked', 'migration_assessments_booked', 'conversion', 'count', 'up', 24, 'Q4-2026', { campaignId: 'CMP-009' }, on('2026-03-02', '10:00'), at(-3, '10:00')),
  kpi('KPI-011', 'Trial-to-subscription conversion', 'trial_conversion_rate', 'conversion', '%', 'up', 35, 'Q4-2026', { campaignId: 'CMP-003' }, on('2026-06-29', '10:00'), at(-3, '10:00')),
  kpi('KPI-012', 'ISO 27001 compliance sheet downloads', 'compliance_sheet_downloads', 'engagement', 'count', 'up', 2_400, 'Q4-2026', { campaignId: 'CMP-006' }, on('2026-05-25', '10:00'), at(-3, '10:00')),
  kpi('KPI-013', 'Renewal email open rate, France', 'email_open_rate', 'engagement', '%', 'up', 30, 'FY2026', { campaignId: 'CMP-008' }, on('2026-01-26', '10:00'), at(-3, '10:00')),
];

/* ------------------------------------------------------------------ */
/* Metric results                                                      */
/* ------------------------------------------------------------------ */

const WEEKS = METRIC_WEEK_OFFSETS.map((offset) => d(offset));
const ROLLUPS = METRIC_ROLLUP_OFFSETS.map((offset) => at(offset, '06:00'));

/** Monday weeks the data set's months are reported in: August, September, October 2026. */
const MONTH_WEEK = { aug: d(-66), sep: d(-38), oct: d(-10) } as const;
const MONTH_ROLLUP = { aug: at(-59, '06:00'), sep: at(-31, '06:00'), oct: at(-3, '06:00') } as const;

type Dimensions = MetricResult['dimensions'];
type Draft = Omit<MetricResult, 'id'>;

const weekly = (kpiId: string | undefined, metricKey: string, dimensions: Dimensions, values: number[]): Draft[] =>
  values.map((value, i) => ({
    ...(kpiId ? { kpiId } : {}),
    metricKey,
    value,
    period: WEEKS[i],
    dimensions,
    createdAt: ROLLUPS[i],
    updatedAt: ROLLUPS[i],
  }));

const monthly = (kpiId: string | undefined, metricKey: string, dimensions: Dimensions, month: keyof typeof MONTH_WEEK, value: number): Draft => ({
  ...(kpiId ? { kpiId } : {}),
  metricKey,
  value,
  period: MONTH_WEEK[month],
  dimensions,
  createdAt: MONTH_ROLLUP[month],
  updatedAt: MONTH_ROLLUP[month],
});

const managed = { brandId: BRAND.managed, businessUnitId: 'BU-001' };
const cloud = { brandId: BRAND.cloud, businessUnitId: 'BU-002' };
const secure = { brandId: BRAND.secure, businessUnitId: 'BU-003' };
const tidemark = { brandId: BRAND.tidemark, businessUnitId: 'BU-004', regionId: REGION.uk };

const drafts: Draft[] = [
  // Strategy initiatives (data set): one actual each, October.
  monthly('KPI-001', 'managed_revenue_growth', managed, 'oct', 6.1),
  monthly('KPI-002', 'cloud_migration_pipeline', cloud, 'oct', 96_400_000),
  monthly('KPI-003', 'security_attach_rate', secure, 'oct', 37.2),
  monthly('KPI-004', 'sla_attainment', managed, 'oct', 97.6),
  monthly(undefined, 'subscription_churn', tidemark, 'aug', 2.6),
  monthly(undefined, 'subscription_churn', tidemark, 'sep', 2.7),
  monthly('KPI-005', 'subscription_churn', tidemark, 'oct', 2.9),

  // Campaign KPIs (invented).
  ...weekly('KPI-006', 'winter_offer_upgrades', { campaignId: 'CMP-005', channelId: 'CHN-001', ...tidemark }, [0, 0, 0, 0, 60, 180, 260, 300, 190, 40]),
  ...weekly('KPI-010', 'migration_assessments_booked', { campaignId: 'CMP-009', channelId: 'CHN-003', ...cloud }, [2, 1, 3, 2, 2, 3, 2, 3, 2, 2]),
  ...weekly('KPI-011', 'trial_conversion_rate', { campaignId: 'CMP-003', channelId: 'CHN-001', ...tidemark }, [31.0, 31.4, 31.9, 32.3, 32.8, 33.1, 33.4, 33.0, 32.6, 32.5]),
  ...weekly('KPI-012', 'compliance_sheet_downloads', { campaignId: 'CMP-006', channelId: 'CHN-003', ...secure }, [190, 205, 220, 240, 230, 260, 250, 245, 230, 210]),
  ...weekly('KPI-013', 'email_open_rate', { campaignId: 'CMP-008', channelId: 'CHN-001', ...managed, regionId: REGION.fr }, [27.2, 27.8, 28.1, 28.6, 28.9, 29.3, 29.0, 28.8, 29.4, 29.7]),

  // Gross sales by brand, EUR (data set, Sales & Commercial).
  monthly(undefined, 'gross_sales', managed, 'aug', 14_200_000),
  monthly(undefined, 'gross_sales', managed, 'sep', 14_600_000),
  monthly(undefined, 'gross_sales', managed, 'oct', 15_100_000),
  monthly(undefined, 'gross_sales', cloud, 'aug', 9_100_000),
  monthly(undefined, 'gross_sales', cloud, 'sep', 9_500_000),
  monthly(undefined, 'gross_sales', cloud, 'oct', 9_900_000),
  monthly(undefined, 'gross_sales', secure, 'aug', 6_300_000),
  monthly(undefined, 'gross_sales', secure, 'sep', 6_400_000),
  monthly(undefined, 'gross_sales', secure, 'oct', 6_650_000),
  monthly(undefined, 'gross_sales', tidemark, 'aug', 3_900_000),
  monthly(undefined, 'gross_sales', tidemark, 'sep', 3_700_000),
  monthly(undefined, 'gross_sales', tidemark, 'oct', 3_850_000),

  // Complaint rate per 100,000 sell-out units and NPS (data set, Customer Engagement).
  monthly(undefined, 'complaint_rate_per_100k', {}, 'aug', 611.9),
  monthly(undefined, 'complaint_rate_per_100k', {}, 'sep', 578.9),
  monthly(undefined, 'complaint_rate_per_100k', {}, 'oct', 600.0),
  monthly(undefined, 'nps', {}, 'aug', 24),
  monthly(undefined, 'nps', {}, 'sep', 25),
  monthly(undefined, 'nps', {}, 'oct', 27),
  monthly(undefined, 'nps', managed, 'oct', 28),
  monthly(undefined, 'nps', cloud, 'oct', 34),
  monthly(undefined, 'nps', secure, 'oct', 41),
  monthly(undefined, 'nps', tidemark, 'oct', 12),

  // Brand comparison, October 2026, KPI version KV-2026.10 (data set, Marketing Tool Demo).
  monthly(undefined, 'pipeline_value', managed, 'oct', 4_820_000),
  monthly(undefined, 'pipeline_value', cloud, 'oct', 3_410_000),
  monthly(undefined, 'pipeline_value', secure, 'oct', 2_160_000),
  monthly(undefined, 'win_rate', managed, 'oct', 27.4),
  monthly(undefined, 'win_rate', cloud, 'oct', 24.1),
  monthly(undefined, 'win_rate', secure, 'oct', 31.8),
  monthly(undefined, 'sales_cycle_days', managed, 'oct', 118),
  monthly(undefined, 'sales_cycle_days', cloud, 'oct', 136),
  monthly(undefined, 'sales_cycle_days', secure, 'oct', 102),
  monthly(undefined, 'mql_rate', managed, 'oct', 9.6),
  monthly(undefined, 'mql_rate', cloud, 'oct', 8.9),
  monthly(undefined, 'mql_rate', secure, 'oct', 11.2),
  monthly(undefined, 'trial_rate', tidemark, 'oct', 9.8),
  monthly(undefined, 'repeat_purchase_rate', tidemark, 'oct', 31.2),
  monthly(undefined, 'basket_value', tidemark, 'oct', 41.8),

  // Consent rate per brand, October 2026 (data set, Marketing Tool Demo).
  monthly(undefined, 'consent_rate', managed, 'oct', 72.3),
  monthly(undefined, 'consent_rate', cloud, 'oct', 70.5),
  monthly(undefined, 'consent_rate', secure, 'oct', 62.5),
  monthly(undefined, 'consent_rate', tidemark, 'oct', 62.6),

  // Channel results for live campaigns (invented).
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-003', channelId: 'CHN-002', ...tidemark }, [410_000, 430_000, 455_000, 470_000, 480_000, 510_000, 520_000, 530_000, 515_000, 500_000]),
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-006', channelId: 'CHN-002', ...secure }, [96_000, 104_000, 112_000, 118_000, 121_000, 140_000, 133_000, 127_000, 122_000, 119_000]),
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-009', channelId: 'CHN-002', ...cloud }, [0, 0, 0, 0, 0, 88_000, 96_000, 101_000, 104_000, 108_000]),
  ...weekly(undefined, 'email_open_rate', { campaignId: 'CMP-003', channelId: 'CHN-001', ...tidemark }, [33.8, 34.1, 34.6, 34.2, 34.9, 35.3, 35.0, 34.7]),
];

export const metricResults: MetricResult[] = drafts.map((row, i) => ({
  id: `MR-${String(i + 1).padStart(3, '0')}`,
  ...row,
}));

/* ------------------------------------------------------------------ */
/* PR: media contacts and coverage                                     */
/* ------------------------------------------------------------------ */

const contact = (
  id: string,
  name: string,
  outlet: string,
  beat: string,
  regionId: string,
  relationship: MediaContact['relationship'],
  email: string,
  lastInteractionAt: string,
): MediaContact => ({
  id,
  name,
  outlet,
  beat,
  regionId,
  relationship,
  email,
  lastInteractionAt,
  createdAt: at(-600, '09:00'),
  updatedAt: lastInteractionAt,
});

export const mediaContacts: MediaContact[] = [
  contact('MCT-001', 'Security correspondent', 'Hanse Wirtschaftsblatt', 'Enterprise security', REGION.de, 'Strong', 'security.desk@hanse-wirtschaftsblatt.example', on('2026-10-02', '10:00')),
  contact('MCT-002', 'IT services editor', 'Rhein Digital Review', 'IT services and outsourcing', REGION.de, 'Warm', 'it-services@rhein-digital.example', on('2026-10-08', '14:00')),
  contact('MCT-003', 'Cloud and data reporter', 'Revue Numérique des Entreprises', 'Cloud and data', REGION.fr, 'Warm', 'cloud@revue-numerique.example', on('2026-04-15', '11:00')),
  contact('MCT-004', 'Technology editor', 'Lyon Éco Hebdo', 'Regional business and technology', REGION.fr, 'New', 'tech@lyon-eco.example', at(-40, '09:30')),
  contact('MCT-005', 'Technology reporter', 'Randstad Tech Courant', 'Security and healthcare IT', REGION.nl, 'Warm', 'tech@randstad-courant.example', on('2026-09-18', '10:00')),
  contact('MCT-006', 'Telecoms and broadband correspondent', 'Northern Consumer Post', 'Telecoms and broadband', REGION.uk, 'Strong', 'telecoms@northern-consumer.example', at(-8, '12:00')),
  contact('MCT-007', 'Consumer rights reporter', 'Thames Money Weekly', 'Consumer rights and data protection', REGION.uk, 'New', 'rights@thames-money.example', at(-6, '15:00')),
  contact('MCT-008', 'Lead analyst, managed services', 'Altmark Analyst Group', 'Managed services and security markets', REGION.de, 'Strong', 'managed-services@altmark-analysts.example', on('2026-09-10', '09:00')),
];

const coverage = (
  id: string,
  headline: string,
  outlet: string,
  publishedAt: string,
  sentiment: CoverageItem['sentiment'],
  reach: number,
  extra: Partial<Pick<CoverageItem, 'mediaContactId' | 'campaignId' | 'communicationId' | 'url'>> = {},
): CoverageItem => ({
  id,
  headline,
  outlet,
  ...extra,
  publishedAt,
  sentiment,
  reach,
  createdAt: publishedAt,
  updatedAt: publishedAt,
});

export const coverageItems: CoverageItem[] = [
  coverage('COV-001', 'Halvern confirms ISO 27001 scope for managed security operations', 'Hanse Wirtschaftsblatt', on('2026-06-03', '07:00'), 'Positive', 180_000, { mediaContactId: 'MCT-001', campaignId: 'CMP-006', communicationId: 'COM-016' }),
  coverage('COV-002', 'Halvern Secure withdraws "99% of threats" claim after it expired', 'Rhein Digital Review', on('2026-10-02', '09:00'), 'Neutral', 95_000, { mediaContactId: 'MCT-002', communicationId: 'COM-025' }),
  coverage('COV-003', 'Tidemark faces regulator questions over marketing email consent', 'Northern Consumer Post', at(-8, '07:30'), 'Negative', 410_000, { mediaContactId: 'MCT-006' }),
  coverage('COV-004', 'What the email consent query means for Tidemark customers', 'Thames Money Weekly', at(-6, '08:00'), 'Neutral', 260_000, { mediaContactId: 'MCT-007', communicationId: 'COM-024' }),
  coverage('COV-005', 'Cloud migration: measure first, with a fixed-fee assessment', 'Revue Numérique des Entreprises', on('2026-04-15', '08:00'), 'Positive', 120_000, { mediaContactId: 'MCT-003', campaignId: 'CMP-009' }),
  coverage('COV-006', 'Managed services market guide lists Halvern in Germany and the Netherlands', 'Altmark Analyst Group', on('2026-09-10', '09:00'), 'Positive', 40_000, { mediaContactId: 'MCT-008' }),
  coverage('COV-007', 'Brightpath and Halvern run an October cloud migration credit', 'Rhein Digital Review', on('2026-10-08', '10:00'), 'Neutral', 60_000, { mediaContactId: 'MCT-002', campaignId: 'CMP-007' }),
  coverage('COV-008', 'Dutch security buyers ask for audited operations', 'Randstad Tech Courant', on('2026-09-18', '07:00'), 'Positive', 70_000, { mediaContactId: 'MCT-005', campaignId: 'CMP-006' }),
];

/* ------------------------------------------------------------------ */
/* Market intelligence                                                 */
/* ------------------------------------------------------------------ */

export const competitors: Competitor[] = [
  {
    id: 'CPT-001',
    name: 'Kordex IT Services',
    focusBrandIds: [BRAND.managed, BRAND.secure],
    summary: 'German managed services provider bundling a security operations service into managed contracts; strongest in manufacturing accounts like Halvern\'s own.',
    moves: [
      { date: '2026-09-07', moveType: 'pricing', title: 'Per-endpoint managed price cut in Germany', note: 'Below Halvern\'s EUR 18.50 list for new contracts only.' },
      { date: '2026-10-19', moveType: 'campaign', title: '"Every incident answered in minutes" campaign', note: 'The kind of promise POL-004 keeps Halvern from making.' },
    ],
    alertTriggers: ['Response-time promise in a campaign', 'Price change on managed endpoints in DE'],
    createdAt: at(-400, '09:00'),
    updatedAt: at(-17, '09:00'),
  },
  {
    id: 'CPT-002',
    name: 'Nimbara Cloud Partners',
    focusBrandIds: [BRAND.cloud],
    summary: 'Cloud migration specialist in France and the Benelux, selling on guaranteed run-cost savings.',
    moves: [
      { date: '2026-06-22', moveType: 'campaign', title: 'Guaranteed cloud savings offer', note: 'A percentage saving of the kind Halvern withdrew with CLM-004.' },
      { date: '2026-09-29', moveType: 'partnership', title: 'Reseller programme launched with a French distributor' },
    ],
    alertTriggers: ['Savings guarantee in FR or NL', 'New distributor agreement in FR'],
    createdAt: at(-300, '09:00'),
    updatedAt: at(-37, '09:00'),
  },
  {
    id: 'CPT-003',
    name: 'Linkhaven Broadband',
    focusBrandIds: [BRAND.tidemark],
    summary: 'UK home broadband provider competing for the same households, with an aggressive winter offer.',
    moves: [
      { date: '2026-10-05', moveType: 'pricing', title: 'Winter price lock for new customers' },
      { date: '2026-10-26', moveType: 'campaign', title: 'Gigabit speed campaign on retail media', note: 'The claim GRD-04 keeps Tidemark from matching until TST-004 passes.' },
    ],
    alertTriggers: ['Gigabit or uptime claims in UK retail media', 'Winter pricing changes'],
    createdAt: at(-500, '09:00'),
    updatedAt: at(-10, '09:00'),
  },
];

const trend = (
  id: string,
  label: string,
  businessUnitId: string,
  series: { period: string; value: number }[],
  unit: string,
  insight: string,
): MarketTrend => ({
  id,
  label,
  businessUnitId,
  series,
  unit,
  insight,
  sourceLabel: 'Halvern Technologies Group data set, as of 2026-11-05 (synthetic)',
  confidence: 0.9,
  createdAt: on('2026-09-01', '06:00'),
  updatedAt: at(-3, '06:00'),
});

export const marketTrends: MarketTrend[] = [
  trend('TRD-001', 'Halvern Managed gross sales', 'BU-001', [{ period: '2026-08', value: 14_200 }, { period: '2026-09', value: 14_600 }, { period: '2026-10', value: 15_100 }], 'EUR k', 'Up 6.3% from August to October; recurring revenue growth is +6.1% year to date against an +8.0% target (INI-01, amber).'),
  trend('TRD-002', 'Halvern Cloud gross sales', 'BU-002', [{ period: '2026-08', value: 9_100 }, { period: '2026-09', value: 9_500 }, { period: '2026-10', value: 9_900 }], 'EUR k', 'Growing every month; the pipeline is EUR 96,400k against EUR 120,000k (INI-02, amber).'),
  trend('TRD-003', 'Halvern Secure gross sales', 'BU-003', [{ period: '2026-08', value: 6_300 }, { period: '2026-09', value: 6_400 }, { period: '2026-10', value: 6_650 }], 'EUR k', 'Security attach is 37.2% against 35.0% (INI-03, green).'),
  trend('TRD-004', 'Tidemark Home Connect consumer churn', 'BU-004', [{ period: '2026-08', value: 2.6 }, { period: '2026-09', value: 2.7 }, { period: '2026-10', value: 2.9 }], '% per month', 'Above the 2.5% target three months running (INI-05, red).'),
  trend('TRD-005', 'Halvern share of addressable IT services spend, Germany', 'BU-005', [{ period: 'FY2025', value: 1.9 }, { period: 'YTD 2026', value: 2.0 }], '%', 'Germany is the largest market at EUR 16,500k of October gross sales. Market size is a synthetic estimate.'),
  trend('TRD-006', 'Halvern share of addressable IT services spend, France', 'BU-005', [{ period: 'FY2025', value: 1.1 }, { period: 'YTD 2026', value: 1.1 }], '%', 'Flat. Public sector entry (MKT-01) waits on LR-005.'),
  trend('TRD-007', 'Halvern share of addressable IT services spend, Netherlands', 'BU-005', [{ period: 'FY2025', value: 1.4 }, { period: 'YTD 2026', value: 1.5 }], '%', 'Rising; Project Ridge (TGT-02) is in screening.'),
  trend('TRD-008', 'Halvern share of addressable IT services spend, United Kingdom', 'BU-005', [{ period: 'FY2025', value: 0.8 }, { period: 'YTD 2026', value: 0.8 }], '%', 'Flat; investment in Tidemark is on hold until churn meets target.'),
];

/** Invented: the data set holds no share-of-voice measurement. Periods sum below 100. */
export const shareOfVoice: ShareOfVoice[] = [
  ['SOV-001', BRAND.managed, '2026-Q1', 11.0], ['SOV-002', BRAND.cloud, '2026-Q1', 7.8], ['SOV-003', BRAND.secure, '2026-Q1', 6.1], ['SOV-004', BRAND.tidemark, '2026-Q1', 4.2],
  ['SOV-005', BRAND.managed, '2026-Q2', 11.4], ['SOV-006', BRAND.cloud, '2026-Q2', 8.3], ['SOV-007', BRAND.secure, '2026-Q2', 7.0], ['SOV-008', BRAND.tidemark, '2026-Q2', 4.1],
  ['SOV-009', BRAND.managed, '2026-Q3', 11.9], ['SOV-010', BRAND.cloud, '2026-Q3', 8.8], ['SOV-011', BRAND.secure, '2026-Q3', 7.6], ['SOV-012', BRAND.tidemark, '2026-Q3', 3.7],
].map(([id, brandId, period, pct]) => ({
  id: id as string,
  brandId: brandId as string,
  period: period as string,
  pct: pct as number,
  createdAt: on('2026-10-05', '06:00'),
  updatedAt: on('2026-10-05', '06:00'),
}));

/* ------------------------------------------------------------------ */
/* Benchmarks and playbook                                             */
/* ------------------------------------------------------------------ */

const BENCHMARK_SOURCE = 'Synthetic benchmark written for the Halvern demo; not drawn from any external report';

export const benchmarks: Benchmark[] = [
  { id: 'BMK-001', metricKey: 'email_open_rate', channelKind: 'email', industryMedian: 24.0, topQuartile: 31.0, unit: '%', sourceLabel: BENCHMARK_SOURCE, createdAt: on('2026-04-01', '09:00'), updatedAt: on('2026-10-01', '09:00') },
  { id: 'BMK-002', metricKey: 'trial_conversion_rate', industryMedian: 30.0, topQuartile: 38.0, unit: '%', sourceLabel: BENCHMARK_SOURCE, createdAt: on('2026-04-01', '09:00'), updatedAt: on('2026-10-01', '09:00') },
  { id: 'BMK-003', metricKey: 'subscription_churn', industryMedian: 2.4, topQuartile: 1.6, unit: '%', sourceLabel: `${BENCHMARK_SOURCE}. Lower is better.`, createdAt: on('2026-04-01', '09:00'), updatedAt: on('2026-10-01', '09:00') },
  { id: 'BMK-004', metricKey: 'mql_rate', industryMedian: 8.0, topQuartile: 11.5, unit: '%', sourceLabel: BENCHMARK_SOURCE, createdAt: on('2026-04-01', '09:00'), updatedAt: on('2026-10-01', '09:00') },
  { id: 'BMK-005', metricKey: 'win_rate', industryMedian: 22.0, topQuartile: 30.0, unit: '%', sourceLabel: BENCHMARK_SOURCE, createdAt: on('2026-04-01', '09:00'), updatedAt: on('2026-10-01', '09:00') },
  { id: 'BMK-006', metricKey: 'impressions', channelKind: 'social', industryMedian: 250_000, topQuartile: 480_000, unit: 'count', sourceLabel: `${BENCHMARK_SOURCE}. Weekly impressions per live campaign.`, createdAt: on('2026-04-01', '09:00'), updatedAt: on('2026-10-01', '09:00') },
];

export const playbookPatterns: PlaybookPattern[] = [
  {
    id: 'PBP-001',
    title: 'Quote the test, not the promise',
    situation: 'A security or cloud campaign needs a performance figure.',
    actions: ['Find the test record (TST-) and its date and target', 'Quote the result for the tested scenarios only', 'Link the claim record (CLM-) and check it covers the market'],
    evidenceCampaignIds: ['CMP-006', 'CMP-002'],
    liftPct: 12,
    createdAt: on('2026-10-05', '09:00'),
    updatedAt: at(-4, '09:00'),
  },
  {
    id: 'PBP-002',
    title: 'Freeze the list, keep the service',
    situation: 'A consent record is in doubt for one brand in one market.',
    actions: ['Pause marketing sends for that brand and market only', 'Publish a holding statement the same morning', 'Verify every consent record before any send resumes'],
    evidenceCampaignIds: ['CMP-005', 'CMP-003'],
    liftPct: 0,
    createdAt: at(-8, '09:00'),
    updatedAt: at(-2, '09:00'),
  },
  {
    id: 'PBP-003',
    title: 'Partner offers with a fixed window',
    situation: 'A distributor or retail partner promotion needs a push.',
    actions: ['Tie the offer to the trade promotion and its window', 'Brief the partner\'s resellers before the window opens', 'Confirm the final uplift with Finance after the window closes'],
    evidenceCampaignIds: ['CMP-007', 'CMP-008'],
    liftPct: 8,
    createdAt: on('2026-11-02', '09:00'),
    updatedAt: on('2026-11-02', '09:00'),
  },
];
