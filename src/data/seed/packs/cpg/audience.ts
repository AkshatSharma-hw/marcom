/**
 * CPG pack, part 2: segments, audiences, the data set's eight personas, consent and
 * suppression.
 */

import type { Audience, ConsentSummary, CustomerPersona, Segment, SuppressionEntry } from '../../../types';
import { ALL_MARKETS, BR, BW, GB, GP, HT, IN, SD, SH, US, at, on } from './base';

function segment(id: string, name: string, criteria: string, population: number, created: number, updated: number): Segment {
  return { id, name, criteria, population, createdAt: at(created, '09:00'), updatedAt: at(updated, '07:30') };
}

/**
 * One segment per data-set persona, plus press and employees. Populations are invented
 * except the employee segment, which is the HR tab's closing headcount for October 2026
 * across its four org units (3,751).
 */
export const segments: Segment[] = [
  segment('SEG-001', 'Time-pressed household cooks, UK and US', 'persona = PS-001 AND market IN (GB, US) AND marketing.consent = true', 1240000, -540, -1),
  segment('SEG-002', 'Ingredient-conscious shoppers, UK and US', 'persona = PS-002 AND market IN (GB, US) AND reads.claims_panel = true', 680000, -540, -1),
  segment('SEG-003', 'Daily skincare routine builders, India and Brazil', 'persona = PS-003 AND market IN (IN, BR)', 420000, -480, -1),
  segment('SEG-004', 'Household purchasers, India, UK and US', 'persona = PS-004 AND account.shared = true', 2150000, -540, -1),
  segment('SEG-005', 'Refill pouch pre-pilot list, UK', 'persona = PS-005 AND market = GB AND refill.interest = true', 18400, -300, -1),
  segment('SEG-006', 'Premium skincare enthusiasts, India', 'persona = PS-006 AND market = IN AND tier.affinity = premium', 96000, -480, -1),
  segment('SEG-007', 'Value-seeking laundry shoppers, India and UK', 'persona = PS-007 AND market IN (IN, GB)', 1560000, -540, -1),
  segment('SEG-008', 'Salon-quality hair shoppers, India, Brazil and US', 'persona = PS-008 AND market IN (IN, BR, US)', 610000, -540, -1),
  segment('SEG-009', 'Retail trade press and analysts', 'contact.type = media AND beat IN (grocery, retail, consumer goods)', 1450, -600, -30),
  segment('SEG-010', 'Meridian employees, four market org units', 'employee = true AND org_unit IN (OU-IN-001, OU-GB-001, OU-US-001, OU-BR-001)', 3751, -600, 0),
];

function audience(id: string, name: string, audienceKind: Audience['audienceKind'], segmentIds: string[], regionIds: string[], created: number, updated: number): Audience {
  return { id, name, audienceKind, segmentIds, regionIds, createdAt: at(created, '10:00'), updatedAt: at(updated, '07:30') };
}

export const audiences: Audience[] = [
  audience('AUD-001', 'Everyday kitchen shoppers, UK and US', 'customer', ['SEG-001', 'SEG-002'], [GB, US], -540, -1),
  audience('AUD-002', 'Skincare shoppers, India and Brazil', 'customer', ['SEG-003', 'SEG-006'], [IN, BR], -480, -1),
  audience('AUD-003', 'Household purchasers, India, UK and US', 'customer', ['SEG-004'], [IN, GB, US], -540, -1),
  audience('AUD-004', 'Refill pouch pre-pilot, UK', 'customer', ['SEG-005'], [GB], -300, -1),
  audience('AUD-005', 'Laundry shoppers, India and UK', 'customer', ['SEG-007'], [IN, GB], -540, -1),
  audience('AUD-006', 'Silk Hair shoppers, India, Brazil and US', 'customer', ['SEG-008'], [IN, BR, US], -540, -1),
  audience('AUD-007', 'Retail trade press and analysts', 'press', ['SEG-009'], [...ALL_MARKETS], -600, -30),
  audience('AUD-008', 'Meridian employees', 'employee', ['SEG-010'], [...ALL_MARKETS], -600, 0),
];

/** The data set's persona confidence labels, as the 0 to 1 scale the app reads. */
const CONFIDENCE = { Low: 0.4, Medium: 0.6 } as const;
const REFRESHED = on('2026-10-31', '06:00');

/**
 * The Marketing Tool Demo tab's eight personas (PS-001 to PS-008 are PER-001 to PER-008).
 * Name, markets, behaviour, consent rate, data readiness, confidence, version and last
 * refresh are the data set's. The data set keeps behaviour separately per brand; a persona
 * here has one consent rate and one readiness, so those are the mean of its brand rows
 * (each brand row is on the Company data page). Demographics, needs, cohort sizes and
 * channel preferences are invented. `servesBrandIds` is the data set's persona brand rows
 * (and each brand's default personas), so intake offers a brand only its own (PLAN-003).
 */
export const customerPersonas: CustomerPersona[] = [
  {
    id: 'PER-001',
    servesBrandIds: [SD, HT],
    name: 'Time-pressed household cook',
    audienceId: 'AUD-001',
    demographics: '30-50, working household of three or more, UK and US',
    behavioral: 'Sparkle Dish: buys in weekly top-up trips and responds to multi-buy offers. Hearth Tea: buys club packs in bulk; October complaints and purchase cadence rose, flagged for review.',
    transactional: 'Weekly grocery trip plus a monthly club run; switches pack size on promotion rather than brand.',
    needs: ['Offers that are easy to read in the aisle', 'Pack sizes that last a fortnight', 'Labels that say exactly what is in the box'],
    preferredChannelKinds: ['email', 'social', 'web'],
    cohortSize: 1240000,
    consentedPct: 64.75,
    dataReadiness: 68,
    confidence: CONFIDENCE.Medium,
    version: 1.2,
    lastRefreshedAt: REFRESHED,
    driftSignal: 'Hearth Tea behaviour flagged for drift: October complaints and purchase cadence rose (data set drift flag, 2026-10-31).',
    journeyStages: ['understand', 'activate', 'measure'],
    createdAt: at(-540, '11:00'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-002',
    servesBrandIds: [SD, HT],
    name: 'Ingredient-conscious shopper',
    audienceId: 'AUD-001',
    demographics: '25-45, reads the back of pack, UK and US',
    behavioral: 'Sparkle Dish: reads labels and responds to plant-based claims. Hearth Tea: chooses zero-added-sugar variants and compares sugar content.',
    transactional: 'Pays a small premium for a claim it can check; leaves a brand quickly when a claim is questioned.',
    needs: ['Claims with the evidence named', 'Full ingredient lists online', 'No surprises between the ad and the label'],
    preferredChannelKinds: ['web', 'email'],
    cohortSize: 680000,
    consentedPct: 69.25,
    dataReadiness: 69.5,
    confidence: CONFIDENCE.Medium,
    version: 1.1,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['understand', 'create', 'comply'],
    createdAt: at(-540, '11:05'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-003',
    servesBrandIds: [GP],
    name: 'Daily skincare routine builder',
    audienceId: 'AUD-002',
    demographics: '22-38, urban, India and Brazil',
    behavioral: 'Glow Pure: buys one moisturiser every two months and follows routine content.',
    transactional: 'Replenishes on a two-month cycle; trades up within the brand rather than switching.',
    needs: ['Routine content in the local language', 'Clear replenishment reminders', 'Honest results language'],
    preferredChannelKinds: ['social', 'email'],
    cohortSize: 420000,
    consentedPct: 58,
    dataReadiness: 61,
    confidence: CONFIDENCE.Low,
    version: 1,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['understand', 'activate'],
    createdAt: at(-480, '11:10'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-004',
    servesBrandIds: [SD, HT, BW],
    name: 'Household purchaser',
    audienceId: 'AUD-003',
    demographics: '30-60, buys for the whole household, India, UK and US',
    behavioral: 'Sparkle Dish: buys for the household on a shared account. Hearth Tea: shares club packs across the household. Brightwash: buys laundry liquid in larger sizes for the household.',
    transactional: 'Large baskets, few trips; responds to pack-size value more than to discounts.',
    needs: ['Value per use made plain', 'Bigger packs in stock', 'One account for the household'],
    preferredChannelKinds: ['email', 'SMS', 'web'],
    cohortSize: 2150000,
    consentedPct: 63.17,
    dataReadiness: 65.33,
    confidence: CONFIDENCE.Medium,
    version: 1.2,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['activate', 'measure'],
    createdAt: at(-540, '11:15'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-005',
    servesBrandIds: [SD],
    name: 'Refill subscriber',
    audienceId: 'AUD-004',
    demographics: '28-45, UK, has asked to hear about refills',
    behavioral: 'Sparkle Dish: pre-pilot persona for the refill pouch, now due in 2027-Q1; no subscription data yet.',
    transactional: 'No transactions yet: the subscription platform is not connected and the pouch has not launched.',
    needs: ['A firm launch date', 'A refill that fits the existing bottle', 'Packaging claims it can trust'],
    preferredChannelKinds: ['email', 'web'],
    cohortSize: 18400,
    consentedPct: 81,
    dataReadiness: 78,
    confidence: CONFIDENCE.Medium,
    version: 1,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['plan', 'activate'],
    createdAt: at(-300, '11:20'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-006',
    servesBrandIds: [GP],
    name: 'Premium skincare enthusiast',
    audienceId: 'AUD-002',
    demographics: '25-40, India, premium skincare buyer',
    behavioral: 'Glow Pure: trials new serums early and reads ingredient lists; serum launch now due in 2027-Q1.',
    transactional: 'Early trial of new launches; high basket value, low frequency.',
    needs: ['Ingredient lists in full', 'Evidence before claims', 'Early access to launches'],
    preferredChannelKinds: ['social', 'web'],
    cohortSize: 96000,
    consentedPct: 63,
    dataReadiness: 67,
    confidence: CONFIDENCE.Medium,
    version: 1,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['understand', 'create'],
    createdAt: at(-480, '11:25'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-007',
    servesBrandIds: [BW],
    name: 'Value-seeking laundry shopper',
    audienceId: 'AUD-005',
    demographics: '25-55, India and UK, budget-led household',
    behavioral: 'Brightwash: compares price per litre and switches to the largest pack on promotion.',
    transactional: 'Buys on promotion; pack size follows the deal.',
    needs: ['Price per wash on the shelf', 'Promotions that are easy to find', 'Colour kept wash after wash'],
    preferredChannelKinds: ['SMS', 'social'],
    cohortSize: 1560000,
    consentedPct: 70,
    dataReadiness: 66,
    confidence: CONFIDENCE.Medium,
    version: 1,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['activate', 'measure'],
    createdAt: at(-540, '11:30'),
    updatedAt: REFRESHED,
  },
  {
    id: 'PER-008',
    servesBrandIds: [SH],
    name: 'Salon-quality hair shopper',
    audienceId: 'AUD-006',
    demographics: '22-45, India, Brazil and US, regular salon visitor',
    behavioral: 'Silk Hair: buys repair products after salon visits and responds to review content.',
    transactional: 'Buys shampoo and conditioner together after a salon visit; reads reviews first.',
    needs: ['A routine that matches the salon', 'Reviews from real users', 'Content in Portuguese in Brazil'],
    preferredChannelKinds: ['social', 'web', 'email'],
    cohortSize: 610000,
    consentedPct: 62.5,
    dataReadiness: 60,
    confidence: CONFIDENCE.Low,
    version: 1,
    lastRefreshedAt: REFRESHED,
    journeyStages: ['understand', 'activate', 'learn'],
    createdAt: at(-540, '11:35'),
    updatedAt: REFRESHED,
  },
];

function consent(id: string, segmentId: string, optedInPct: number): ConsentSummary {
  return { id, segmentId, channelKind: 'email', optedInPct, lastRefreshedAt: REFRESHED, createdAt: at(-300, '11:00'), updatedAt: REFRESHED };
}

/** Email consent per persona segment: each is that persona's consent rate in the data set. */
export const consentSummaries: ConsentSummary[] = [
  consent('CNS-001', 'SEG-001', 64.75),
  consent('CNS-002', 'SEG-002', 69.25),
  consent('CNS-003', 'SEG-003', 58),
  consent('CNS-004', 'SEG-004', 63.17),
  consent('CNS-005', 'SEG-005', 81),
  consent('CNS-006', 'SEG-006', 63),
  consent('CNS-007', 'SEG-007', 70),
  consent('CNS-008', 'SEG-008', 62.5),
];

function suppression(
  id: string,
  subjectKey: string,
  reason: SuppressionEntry['reason'],
  offset: number,
  hhmm: string,
  by: string,
  extra: Partial<Pick<SuppressionEntry, 'channelKind' | 'audienceId'>> = {},
): SuppressionEntry {
  const when = at(offset, hhmm);
  return { id, subjectKey, reason, ...extra, addedAt: when, addedByStakeholderId: by, createdAt: when, updatedAt: when };
}

/**
 * Masked keys only. SUP-001 is the consumer behind complaint case CS-2026-0412, whose
 * labelling complaint is now matter LT-2026-006 (Customer Engagement and Legal tabs): they
 * are kept out of every Hearth Tea send while the matter is open.
 */
export const suppressionEntries: SuppressionEntry[] = [
  suppression('SUP-001', 'consumer CS-2026-0412', 'legal-complaint', -40, '11:40', 'STK-003', { audienceId: 'AUD-001' }),
  suppression('SUP-002', 'h***@example.com', 'opt-out', -55, '09:05', 'STK-011', { channelKind: 'email' }),
  suppression('SUP-003', 'r***@example.co.uk', 'do-not-contact', -32, '14:20', 'STK-003', { audienceId: 'AUD-004' }),
  suppression('SUP-004', 'b***@example.com.br', 'opt-out', -21, '16:10', 'STK-011', { channelKind: 'SMS', audienceId: 'AUD-006' }),
  suppression('SUP-005', '+91 98*** ***41', 'bounce', -12, '06:30', 'STK-011', { channelKind: 'SMS', audienceId: 'AUD-005' }),
  suppression('SUP-006', 'desk@***.example', 'do-not-contact', -90, '10:00', 'STK-004', { audienceId: 'AUD-007' }),
];
