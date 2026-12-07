/**
 * Halvern pack: segments, audiences, personas, consent and suppression.
 *
 * From the data set (Marketing Tool Demo, HR, Sales & Commercial):
 *  - the seven personas PER-01 to PER-07 with their business model tags, role types and
 *    per-brand figures (engagement, trial, churn);
 *  - consent per brand and market for October 2026: B2B 129 of 185 contacts opted in
 *    (69.7%), Tidemark Home Connect 22,780 of 36,400 UK individuals (62.6%), 212
 *    preference centre withdrawals, 14 sends blocked for missing brand consent;
 *  - JRN-02's October trial starts (2,140 households) and consent skips (310);
 *  - closing headcount 2,380 and the 355 active resellers.
 *
 * Invented: the persona descriptions, the B2B persona cohort split of the 185 contacts,
 * the B2C cohort split of the 36,400 individuals, segment populations the data set does
 * not give (SEG-004, SEG-007, SEG-009, SEG-010), data readiness and confidence scores,
 * and the masked suppression keys.
 */

import type { Audience, ConsentSummary, CustomerPersona, Segment, SuppressionEntry } from '../../../types';
import { ALL_REGIONS, REGION, at, on } from './clock';

/* ------------------------------------------------------------------ */
/* Segments                                                            */
/* ------------------------------------------------------------------ */

const segment = (id: string, name: string, criteria: string, population: number, created: number, updated: number): Segment => ({
  id,
  name,
  criteria,
  population,
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '06:00'),
});

export const segments: Segment[] = [
  segment('SEG-001', 'Halvern Managed B2B contacts (DE, FR, NL)', 'brand = Halvern Managed AND contact.market IN (DE, FR, NL) AND account.type = customer', 101, -400, -5),
  segment('SEG-002', 'Halvern Cloud B2B contacts (DE, FR)', 'brand = Halvern Cloud AND contact.market IN (DE, FR)', 44, -400, -5),
  segment('SEG-003', 'Halvern Secure B2B contacts (DE, FR, NL)', 'brand = Halvern Secure AND contact.market IN (DE, FR, NL)', 40, -400, -5),
  segment('SEG-004', 'ABM prospects ACC-101 to ACC-103 buying committees', 'account.id IN (ACC-101, ACC-102, ACC-103) AND buying_role IS NOT NULL AND account.blocked_by IS NULL', 26, -120, -8),
  segment('SEG-005', 'Tidemark individuals in consent scope (UK)', 'brand = Tidemark Home Connect AND market = UK AND relationship IN (subscriber, household member, shopper)', 36400, -600, -1),
  segment('SEG-006', 'Tidemark trial households, October 2026', 'event = trial_start AND event.month = 2026-10 AND market = UK', 2140, -36, -5),
  segment('SEG-007', 'Small business sites (UK)', 'brand = Tidemark Home Connect AND relationship = small business contact AND market = UK', 1800, -200, -10),
  segment('SEG-008', 'All employees', 'employee.status = active', 2380, -1300, -5),
  segment('SEG-009', 'Technology press and industry analysts', 'media.beat IN (IT services, cloud, security, telecoms) AND region IN (DE, FR, NL, UK)', 140, -900, -30),
  segment('SEG-010', 'Regulators and data protection authorities', 'stakeholder.type = regulator AND region IN (DE, FR, NL, UK)', 12, -900, -9),
  segment('SEG-011', 'Active resellers via Brightpath and Rivage', 'reseller.status = active AND distributor IN (DS-01, DS-02)', 355, -500, -6),
];

/* ------------------------------------------------------------------ */
/* Audiences                                                           */
/* ------------------------------------------------------------------ */

const audience = (
  id: string,
  name: string,
  audienceKind: Audience['audienceKind'],
  segmentIds: string[],
  regionIds: string[],
  created: number,
  updated: number,
): Audience => ({
  id,
  name,
  audienceKind,
  segmentIds,
  regionIds,
  createdAt: at(created, '09:30'),
  updatedAt: at(updated, '10:00'),
});

export const audiences: Audience[] = [
  audience('AUD-001', 'Enterprise IT leaders at customer accounts (DE, FR, NL)', 'customer', ['SEG-001', 'SEG-002'], [REGION.de, REGION.fr, REGION.nl], -700, -5),
  audience('AUD-002', 'Regulated-sector security buyers (DE, NL)', 'customer', ['SEG-003'], [REGION.de, REGION.nl, REGION.uk], -500, -8),
  audience('AUD-003', 'Cloud migration buying committees', 'customer', ['SEG-002', 'SEG-004'], [REGION.de, REGION.fr, REGION.nl], -300, -8),
  audience('AUD-004', 'Tidemark Home Connect households (UK)', 'customer', ['SEG-005', 'SEG-006'], [REGION.uk], -600, -1),
  audience('AUD-005', 'Tidemark small business sites (UK)', 'customer', ['SEG-007'], [REGION.uk], -200, -10),
  audience('AUD-006', 'Halvern employees', 'employee', ['SEG-008'], [...ALL_REGIONS], -1300, -5),
  audience('AUD-007', 'Technology press and industry analysts', 'press', ['SEG-009'], [...ALL_REGIONS], -900, -30),
  audience('AUD-008', 'Regulators and data protection authorities', 'regulator', ['SEG-010'], [...ALL_REGIONS], -900, -9),
  audience('AUD-009', 'Channel partners and resellers (DE, FR)', 'customer', ['SEG-011'], [REGION.de, REGION.fr], -500, -6),
];

/* ------------------------------------------------------------------ */
/* Personas PER-01 to PER-07                                           */
/* ------------------------------------------------------------------ */

/**
 * The data set's PER-01 to PER-07 are PER-001 to PER-007 here. The array order is
 * deliberate: the persona module reads B2B role types from the account buying roles
 * (PER-001 to PER-004) and gives the rest B2C role types by position, so the three B2C
 * personas sit where position gives each its data set role type: household member
 * (PER-006), subscriber (PER-007), shopper (PER-005).
 */
export const customerPersonas: CustomerPersona[] = [
  {
    id: 'PER-001',
    name: 'Procurement buyer',
    audienceId: 'AUD-001',
    demographics: 'B2B buyer role in procurement at enterprise and mid-market accounts in DE, FR and NL; also used for the Tidemark small business line.',
    behavioral: 'Engagement rate by brand, October 2026: Halvern Managed 22.0%, Halvern Cloud 18.5%, Halvern Secure 16.4%, Tidemark Home Connect 9.1% (small business line).',
    transactional: 'Runs renewals and framework agreements; compares contract schedules, service credits and price lists in local currency.',
    needs: ['Contract terms that match the service schedule', 'Comparable pricing across markets', 'Evidence behind every claim'],
    preferredChannelKinds: ['email', 'event', 'web'],
    cohortSize: 52,
    consentedPct: 69.7,
    dataReadiness: 78,
    confidence: 0.8,
    version: 2,
    lastRefreshedAt: at(-5, '06:00'),
    journeyStages: ['understand', 'comply', 'activate'],
    createdAt: at(-500, '09:00'),
    updatedAt: at(-5, '06:00'),
  },
  {
    id: 'PER-002',
    name: 'IT champion',
    audienceId: 'AUD-001',
    demographics: 'B2B champion: head of IT operations or infrastructure at a customer account who argues for the service internally.',
    behavioral: 'Engagement rate, October 2026: Halvern Managed 41.0%, Halvern Cloud 36.2%, Halvern Secure 44.5%. Consent rate: 72.3%, 70.5% and 62.5% respectively.',
    transactional: 'Sponsors attach purchases (security on managed contracts) and pilot sites; reads service reviews monthly.',
    needs: ['Service levels measured over a stated period', 'A pilot before a full roll-out', 'Proof they can show their board'],
    preferredChannelKinds: ['email', 'event', 'web'],
    cohortSize: 61,
    consentedPct: 69.7,
    dataReadiness: 82,
    confidence: 0.84,
    version: 3,
    lastRefreshedAt: at(-5, '06:00'),
    journeyStages: ['understand', 'plan', 'activate'],
    createdAt: at(-500, '09:00'),
    updatedAt: at(-5, '06:00'),
  },
  {
    id: 'PER-003',
    name: 'Technical evaluator',
    audienceId: 'AUD-003',
    demographics: 'B2B technical evaluator: platform or security architect who tests the service before the buyer signs.',
    behavioral: 'Engagement rate, October 2026: Halvern Cloud 29.7%, Halvern Secure 33.1%.',
    transactional: 'Reads specifications, test results and audit reports in full; asks for the test behind any performance figure.',
    needs: ['Test reports with dates and targets', 'Reference architectures', 'Clear scope for certificates and reports'],
    preferredChannelKinds: ['web', 'event', 'email'],
    cohortSize: 38,
    consentedPct: 69.7,
    dataReadiness: 74,
    confidence: 0.77,
    version: 2,
    lastRefreshedAt: at(-5, '06:00'),
    driftSignal: 'Since TST-003 failed on 2026-10-22, cloud evaluators open the load-test page three times as often as the overview.',
    journeyStages: ['understand', 'comply', 'measure'],
    createdAt: at(-500, '09:00'),
    updatedAt: at(-5, '06:00'),
  },
  {
    id: 'PER-004',
    name: 'Operations end user',
    audienceId: 'AUD-002',
    demographics: 'B2B end user: service desk lead or operations analyst who works with the managed or security service every day.',
    behavioral: 'Engagement rate, October 2026: Halvern Managed 18.9%, Halvern Secure 21.4%.',
    transactional: 'Raises tickets and service requests; joins webinars on new tooling.',
    needs: ['Tooling that saves time at the service desk', 'Clear escalation paths', 'Training material in their language'],
    preferredChannelKinds: ['email', 'web', 'event'],
    cohortSize: 34,
    consentedPct: 69.7,
    dataReadiness: 70,
    confidence: 0.72,
    version: 1,
    lastRefreshedAt: at(-5, '06:00'),
    journeyStages: ['activate', 'measure'],
    createdAt: at(-400, '09:00'),
    updatedAt: at(-5, '06:00'),
  },
  {
    id: 'PER-006',
    name: 'Household member',
    audienceId: 'AUD-004',
    demographics: 'B2C household member: a person in a Tidemark Home Connect home in the UK, measured per individual.',
    behavioral: 'Engagement rate, October 2026: Tidemark Home Connect 14.2% per individual.',
    transactional: 'Uses the home connection daily; contacts customer care about connection drops and billing.',
    needs: ['A connection that stays up', 'Plain answers when it does not', 'Control over marketing preferences'],
    preferredChannelKinds: ['email', 'social', 'web'],
    cohortSize: 8900,
    consentedPct: 62.6,
    dataReadiness: 64,
    confidence: 0.7,
    version: 2,
    lastRefreshedAt: at(-1, '06:00'),
    journeyStages: ['understand', 'activate'],
    createdAt: at(-600, '09:00'),
    updatedAt: at(-1, '06:00'),
  },
  {
    id: 'PER-007',
    name: 'Subscriber',
    audienceId: 'AUD-004',
    demographics: 'B2C subscriber: the account holder for a Home Connect Plus subscription in the UK, measured per household.',
    behavioral: 'Subscription churn, October 2026: 2.9% per household per month (August 2.6%, September 2.7%), against a 2.5% target.',
    transactional: 'Pays monthly (GBP 25.00 for Home Connect Plus); decides on renewal and upgrades for the household.',
    needs: ['A fair price at renewal', 'Reliable service', 'Easy ways to change or pause the plan'],
    preferredChannelKinds: ['email', 'SMS', 'web'],
    cohortSize: 21400,
    consentedPct: 62.6,
    dataReadiness: 71,
    confidence: 0.75,
    version: 3,
    lastRefreshedAt: at(-1, '06:00'),
    driftSignal: 'Churn has risen three months running (2.6%, 2.7%, 2.9%) while the definition still assumes a stable base.',
    journeyStages: ['activate', 'measure', 'learn'],
    createdAt: at(-600, '09:00'),
    updatedAt: at(-1, '06:00'),
  },
  {
    id: 'PER-005',
    name: 'Home shopper',
    audienceId: 'AUD-004',
    demographics: 'B2C shopper: a UK household choosing a home connection, often in a Thames Retail Group store.',
    behavioral: 'Trial rate, October 2026: Tidemark Home Connect 9.8% per household.',
    transactional: 'Compares offers in store and online; responds to seasonal offers such as the winter broadband offer.',
    needs: ['A clear monthly price', 'An offer that is easy to compare', 'Set-up help at home'],
    preferredChannelKinds: ['web', 'social', 'email'],
    cohortSize: 6100,
    consentedPct: 62.6,
    dataReadiness: 58,
    confidence: 0.66,
    version: 1,
    lastRefreshedAt: at(-1, '06:00'),
    journeyStages: ['understand', 'activate'],
    createdAt: at(-300, '09:00'),
    updatedAt: at(-1, '06:00'),
  },
];

/* ------------------------------------------------------------------ */
/* Consent summaries                                                   */
/* ------------------------------------------------------------------ */

const consent = (id: string, segmentId: string, channelKind: ConsentSummary['channelKind'], optedInPct: number, refreshed: string): ConsentSummary => ({
  id,
  segmentId,
  channelKind,
  optedInPct,
  lastRefreshedAt: refreshed,
  createdAt: at(-400, '06:00'),
  updatedAt: refreshed,
});

export const consentSummaries: ConsentSummary[] = [
  // Halvern Managed: 73 of 101 contacts (DE 36/48, FR 22/31, NL 15/22).
  consent('CNS-001', 'SEG-001', 'email', 72.3, on('2026-10-31', '23:00')),
  // Halvern Cloud: 31 of 44 contacts (DE 19/26, FR 12/18).
  consent('CNS-002', 'SEG-002', 'email', 70.5, on('2026-10-31', '23:00')),
  // Halvern Secure: 25 of 40 contacts (DE 13/19, FR 5/9, NL 7/12).
  consent('CNS-003', 'SEG-003', 'email', 62.5, on('2026-10-31', '23:00')),
  // Tidemark Home Connect, UK email: 22,780 of 36,400 individuals.
  consent('CNS-004', 'SEG-005', 'email', 62.6, on('2026-10-31', '23:00')),
  // JRN-02, October: 2,140 trial households entered, 310 skipped without consent.
  consent('CNS-005', 'SEG-006', 'email', 85.5, on('2026-10-31', '23:00')),
  consent('CNS-006', 'SEG-008', 'intranet', 100, at(-5, '06:00')),
  consent('CNS-007', 'SEG-005', 'SMS', 41.2, at(-1, '06:00')),
  consent('CNS-008', 'SEG-011', 'email', 81.4, at(-6, '06:00')),
];

/* ------------------------------------------------------------------ */
/* Suppression                                                         */
/* ------------------------------------------------------------------ */

const suppression = (
  id: string,
  subjectKey: string,
  reason: SuppressionEntry['reason'],
  addedAt: string,
  addedByStakeholderId: string,
  extra: Partial<Pick<SuppressionEntry, 'channelKind' | 'audienceId'>> = {},
): SuppressionEntry => ({
  id,
  subjectKey,
  reason,
  ...extra,
  addedAt,
  addedByStakeholderId,
  createdAt: addedAt,
  updatedAt: addedAt,
});

export const suppressionEntries: SuppressionEntry[] = [
  // One of October's 212 preference centre withdrawals.
  suppression('SUP-001', 'h***@tidemark-household.example', 'opt-out', on('2026-10-22', '18:40'), 'STK-011', { channelKind: 'email', audienceId: 'AUD-004' }),
  // CASE-003: the household that received a marketing email without a recorded consent (DSP-03).
  suppression('SUP-002', 'household-HH-0**87', 'legal-complaint', at(-9, '09:10'), 'STK-003', { audienceId: 'AUD-004' }),
  // ACC-101 stays blocked until LR-005 closes (due 2027-03-31).
  suppression('SUP-003', 'account-ACC-101 (all contacts)', 'do-not-contact', on('2026-09-15', '10:00'), 'STK-003'),
  suppression('SUP-004', 'p***@seine-logistique.example', 'bounce', at(-14, '07:30'), 'STK-011', { channelKind: 'email' }),
  suppression('SUP-005', 'r***@rivage-reseller.example', 'opt-out', at(-30, '12:15'), 'STK-011', { channelKind: 'email', audienceId: 'AUD-009' }),
  suppression('SUP-006', 'employee-EMP-001207', 'do-not-contact', on('2026-10-31', '17:00'), 'STK-009', { channelKind: 'intranet', audienceId: 'AUD-006' }),
];
