/**
 * Catalogues every pack shares: the governed KPI dictionary (FR-8.3.01, with a
 * separate definition per business model for SC-10) and the channel register
 * (FR-5.1.01, with applicability for SC-09).
 *
 * Sources are named as simulated on purpose: the convention that a KPI on
 * seeded data shows a source label applies to the dictionary too.
 */

import type { ChannelProfile, KpiDefinition, PackKpiDictionary } from './types';

export const KPI_DEFINITIONS: KpiDefinition[] = [
  {
    id: 'KPD-001',
    name: 'Pipeline created',
    definition: 'Value of new qualified opportunities with a marketing touch in the period.',
    formula: 'SUM(opportunity value) where stage >= qualified',
    ownerRole: 'CMO',
    source: 'CRM opportunities (simulated)',
    refresh: 'weekly',
    version: 3,
    applies: 'B2B',
    units: ['account'],
    format: 'currency',
    direction: 'up',
    sampleTarget: 4_000_000,
  },
  {
    id: 'KPD-002',
    name: 'Average deal value',
    definition: 'Mean value of closed-won opportunities in the period.',
    formula: 'SUM(won value) / COUNT(won deals)',
    ownerRole: 'CMO',
    source: 'CRM opportunities (simulated)',
    refresh: 'weekly',
    version: 2,
    applies: 'B2B',
    units: ['account'],
    format: 'currency',
    direction: 'up',
    sampleTarget: 180_000,
  },
  {
    id: 'KPD-003',
    name: 'Win rate',
    definition: 'Share of closed opportunities that were won.',
    formula: 'COUNT(won) / COUNT(won + lost)',
    ownerRole: 'CMO',
    source: 'CRM opportunities (simulated)',
    refresh: 'weekly',
    version: 2,
    applies: 'B2B',
    units: ['account'],
    format: 'percent',
    direction: 'up',
    sampleTarget: 28,
  },
  {
    id: 'KPD-004',
    name: 'Sales cycle',
    definition: 'Mean days from opportunity creation to close.',
    formula: 'AVG(close date - created date)',
    ownerRole: 'Campaign Manager',
    source: 'CRM opportunities (simulated)',
    refresh: 'weekly',
    version: 1,
    applies: 'B2B',
    units: ['account'],
    format: 'days',
    direction: 'down',
    sampleTarget: 120,
  },
  {
    id: 'KPD-005',
    name: 'Trial rate',
    definition: 'Share of reached individuals who tried the product for the first time.',
    formula: 'COUNT(first purchases) / COUNT(reached individuals)',
    ownerRole: 'Campaign Manager',
    source: 'Commerce events (simulated)',
    refresh: 'daily',
    version: 2,
    applies: 'B2C',
    units: ['individual'],
    format: 'percent',
    direction: 'up',
    sampleTarget: 6,
  },
  {
    id: 'KPD-006',
    name: 'Repeat purchase rate',
    definition: 'Share of buyers who bought again within 90 days.',
    formula: 'COUNT(repeat buyers) / COUNT(buyers)',
    ownerRole: 'Campaign Manager',
    source: 'Commerce events (simulated)',
    refresh: 'daily',
    version: 2,
    applies: 'B2C',
    units: ['individual', 'household'],
    format: 'percent',
    direction: 'up',
    sampleTarget: 34,
  },
  {
    id: 'KPD-007',
    name: 'Subscription churn',
    definition: 'Share of active subscribers who cancelled in the period.',
    formula: 'COUNT(cancellations) / COUNT(opening subscribers)',
    ownerRole: 'Campaign Manager',
    source: 'Subscription billing (simulated)',
    refresh: 'daily',
    version: 1,
    applies: 'B2C',
    units: ['individual'],
    format: 'percent',
    direction: 'down',
    sampleTarget: 3,
  },
  {
    id: 'KPD-008',
    name: 'Basket value',
    definition: 'Mean order value per household in the period.',
    formula: 'SUM(order value) / COUNT(orders)',
    ownerRole: 'Campaign Manager',
    source: 'Commerce events (simulated)',
    refresh: 'daily',
    version: 1,
    applies: 'B2C',
    units: ['household'],
    format: 'currency',
    direction: 'up',
    sampleTarget: 86,
  },
  {
    id: 'KPD-009',
    name: 'Brand consideration',
    definition: 'Share of the target segment who would consider the brand.',
    formula: 'Tracker: top-two-box consideration',
    ownerRole: 'Brand Manager',
    source: 'Brand tracker (simulated)',
    refresh: 'quarterly',
    version: 2,
    applies: 'both',
    units: ['account', 'individual'],
    format: 'percent',
    direction: 'up',
    sampleTarget: 42,
  },
  {
    id: 'KPD-010',
    name: 'Engaged reach',
    definition: 'Unique customers who interacted with a communication in the period.',
    formula: 'COUNT(DISTINCT customers with an engagement event)',
    ownerRole: 'Campaign Manager',
    source: 'Channel delivery logs (simulated)',
    refresh: 'daily',
    version: 2,
    applies: 'both',
    units: ['account', 'individual'],
    format: 'count',
    direction: 'up',
    sampleTarget: 250_000,
  },
];

/**
 * XC-B2B. The CRM pipeline measures: a pack that sells through retailers has no
 * opportunities to count, so it removes them from its dictionary.
 */
export const PIPELINE_KPI_IDS: readonly string[] = ['KPD-001', 'KPD-002', 'KPD-003', 'KPD-004'];

/**
 * STRAT-005. The consumer-goods P&L measures the CPG strategies are set on.
 * Ratios of the brand P&L, so they are not counted per customer. Their results
 * are the Finance tab's monthly figures, rolled up weekly.
 */
export const CPG_KPI_DEFINITIONS: KpiDefinition[] = [
  {
    id: 'KPD-011',
    name: 'Gross margin %',
    shortName: 'Gross margin',
    definition: 'Gross profit as a share of net sales, by brand and market.',
    formula: 'SUM(gross profit) / SUM(net sales)',
    ownerRole: 'Brand Manager',
    source: 'Finance P&L by brand and market (simulated)',
    refresh: 'weekly',
    version: 1,
    applies: 'both',
    units: [],
    format: 'percent',
    direction: 'up',
    sampleTarget: 50,
  },
  {
    id: 'KPD-012',
    name: 'Trade spend % of gross sales',
    shortName: 'Trade spend',
    basis: 'of gross sales',
    definition: 'Trade promotion spend with retailers as a share of gross sales, by brand and market.',
    formula: 'SUM(trade spend) / SUM(gross sales)',
    ownerRole: 'Brand Manager',
    source: 'Finance P&L by brand and market (simulated)',
    refresh: 'weekly',
    version: 1,
    applies: 'both',
    units: [],
    format: 'percent',
    direction: 'down',
    sampleTarget: 22,
  },
  /* SCORE-001 (decided 1 Dec): the two CPG leadership measures the data set holds, Finance's
     net sales against budget and the Strategy tab's value share. Distribution gain, promo
     ROI and sell-in value stay out. */
  {
    id: 'KPD-013',
    name: 'Net sales vs budget',
    shortName: 'Net sales',
    definition: 'Net sales in the period against the net sales budget, by brand and market.',
    formula: 'SUM(net sales) against SUM(net sales budget)',
    ownerRole: 'Brand Manager',
    source: 'Finance P&L by brand and market (simulated)',
    refresh: 'weekly',
    version: 1,
    applies: 'both',
    units: [],
    format: 'currency',
    direction: 'up',
    sampleTarget: 4_000_000,
  },
  {
    id: 'KPD-014',
    name: 'Value share %',
    shortName: 'Value share',
    basis: 'of category sales',
    definition: "The brand's share of its category's retail sales value, by market.",
    formula: 'SUM(brand sales value) / SUM(category sales value)',
    ownerRole: 'Brand Manager',
    source: 'Retail sell-out panel (simulated)',
    refresh: 'weekly',
    version: 1,
    applies: 'both',
    units: [],
    format: 'percent',
    direction: 'up',
    sampleTarget: 12,
  },
  /* STRAT-004 (decided 1 Dec): the brand health index, the VP of Brand's goal measure. The
     seed KPI-006 is the same measure (target 46.0). */
  {
    id: 'KPD-015',
    name: 'Brand health index',
    definition: 'One index combining awareness, consideration and preference, with weights set by the CMO.',
    formula: 'Weighted index of awareness, consideration and preference survey results',
    ownerRole: 'VP of Brand',
    source: 'Brand tracker (simulated)',
    refresh: 'quarterly',
    version: 1,
    applies: 'both',
    units: ['individual'],
    format: 'index',
    direction: 'up',
    sampleTarget: 46,
  },
];

/** A pack's KPI dictionary: the shared one, less what the pack removes, plus its own. */
export function kpiDictionaryOf(own: PackKpiDictionary | undefined): KpiDefinition[] {
  if (!own) return KPI_DEFINITIONS;
  return [...KPI_DEFINITIONS.filter((k) => !own.remove.includes(k.id)), ...own.add].map((k) =>
    own.onlyFor?.[k.id] ? { ...k, brandIds: own.onlyFor[k.id] } : k,
  );
}

const SEED_CHANNELS: ChannelProfile[] = [
  { id: 'CHP-001', name: 'Lifecycle email', kind: 'email', peso: 'Owned', applies: 'both', status: 'Active', channelId: 'CHN-001' },
  { id: 'CHP-002', name: 'Paid and organic social', kind: 'social', peso: 'Paid', applies: 'both', status: 'Active', channelId: 'CHN-002' },
  { id: 'CHP-003', name: 'Corporate web', kind: 'web', peso: 'Owned', applies: 'both', status: 'Active', channelId: 'CHN-003' },
  { id: 'CHP-004', name: 'PR portal distribution', kind: 'press', peso: 'Earned', applies: 'both', status: 'Active', channelId: 'CHN-004' },
  { id: 'CHP-005', name: 'Employee intranet', kind: 'intranet', peso: 'Owned', applies: 'both', status: 'Active', channelId: 'CHN-005' },
  { id: 'CHP-006', name: 'Events', kind: 'event', peso: 'Owned', applies: 'both', status: 'Active', channelId: 'CHN-006' },
];

const B2B_CHANNELS: ChannelProfile[] = [
  { id: 'CHP-007', name: 'Account-based marketing', kind: 'abm', peso: 'Paid', applies: 'B2B', status: 'Planned' },
  { id: 'CHP-008', name: 'Webinars', kind: 'webinar', peso: 'Owned', applies: 'B2B', status: 'Planned' },
  { id: 'CHP-009', name: 'Trade shows', kind: 'trade-show', peso: 'Paid', applies: 'B2B', status: 'Planned' },
  { id: 'CHP-010', name: 'Analyst relations', kind: 'analyst-relations', peso: 'Earned', applies: 'B2B', status: 'Planned' },
];

const B2C_CHANNELS: ChannelProfile[] = [
  { id: 'CHP-011', name: 'Retail media', kind: 'retail-media', peso: 'Paid', applies: 'B2C', status: 'Planned' },
  { id: 'CHP-012', name: 'Sampling', kind: 'sampling', peso: 'Paid', applies: 'B2C', status: 'Planned' },
  { id: 'CHP-013', name: 'Loyalty programme', kind: 'loyalty', peso: 'Owned', applies: 'B2C', status: 'Planned' },
  { id: 'CHP-014', name: 'Subscriptions', kind: 'subscription', peso: 'Owned', applies: 'B2C', status: 'Planned' },
];

const SHARED_NEW_CHANNELS: ChannelProfile[] = [
  { id: 'CHP-015', name: 'Podcast', kind: 'podcast', peso: 'Paid', applies: 'both', status: 'Planned' },
  { id: 'CHP-016', name: 'Affiliate', kind: 'affiliate', peso: 'Paid', applies: 'both', status: 'Planned' },
  { id: 'CHP-017', name: 'Out-of-home', kind: 'out-of-home', peso: 'Paid', applies: 'both', status: 'Planned' },
  { id: 'CHP-018', name: 'Direct mail', kind: 'direct-mail', peso: 'Paid', applies: 'both', status: 'Planned' },
  { id: 'CHP-019', name: 'Influencer', kind: 'influencer', peso: 'Shared', applies: 'both', status: 'Planned' },
];

export const CHANNEL_PROFILES: ChannelProfile[] = [
  ...SEED_CHANNELS,
  ...B2B_CHANNELS,
  ...B2C_CHANNELS,
  ...SHARED_NEW_CHANNELS,
];
