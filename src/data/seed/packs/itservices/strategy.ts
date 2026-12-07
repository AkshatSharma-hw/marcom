/**
 * Halvern pack: strategies, ideas, market sizing and messaging.
 *
 * The five strategies are the data set's five initiatives INI-01 to INI-05, in order,
 * so the focus areas the app derives from them are the data set's FA-01 to FA-05:
 * Managed services growth, Cloud migration, Security attach, Delivery reliability,
 * Consumer retention. Targets, actuals, owners and RAG status are the data set's.
 * Positioning lines and value propositions follow the portfolio roles by brand.
 *
 * Invented: the idea backlog (each idea is tied to something the data set records),
 * TAM and SAM in the market sizing (flagged on every row), and the messaging houses.
 */

import type { Idea, MarketSizing, MessagingHouse, Strategy } from '../../../types';
import { BRAND, REGION, at, on } from './clock';

export const strategies: Strategy[] = [
  {
    id: 'STR-001',
    title: 'FY2026 Managed services growth',
    horizon: 'FY2026',
    objectives: [
      'INI-01 Managed Services recurring revenue growth: target +8.0%, actual +6.1% year to date (amber). Owner: VP Managed Services.',
      'Protect margin as the cash engine and grow through retention and attach. Investment: maintain.',
      'Move PD-HM-01 Managed Core Service from G4 to a G5 decision (next gate 2026-12-10) before any launch campaign activates.',
    ],
    kpiIds: ['KPI-001', 'KPI-013'],
    businessUnitId: 'BU-001',
    positioning: 'Halvern Managed runs enterprise IT operations from five delivery centres, with service levels measured and reported every month.',
    valuePropositions: [
      'Managed Core Service per managed endpoint, EUR 18.50 a month (GBP 16.00 in the UK)',
      'Service Desk Premium per user, EUR 9.80 a month',
      'Security attach on the same contract through Halvern Secure',
    ],
    createdAt: on('2026-01-12', '09:00'),
    updatedAt: on('2026-11-03', '10:00'),
  },
  {
    id: 'STR-002',
    title: 'FY2026 Cloud migration',
    horizon: 'FY2026',
    objectives: [
      'INI-02 Cloud migration pipeline: target EUR 120,000k, actual EUR 96,400k year to date (amber). Owner: VP Cloud and Platforms.',
      'Growth bet: invest in migration capacity and the partner channel. Investment: increase.',
      'Hold Cloud Platform Operations (PD-HC-02, G2) back from launch until the TST-003 load test passes on retest (2026-12-05).',
    ],
    kpiIds: ['KPI-002', 'KPI-010'],
    businessUnitId: 'BU-002',
    positioning: 'Halvern Cloud moves workloads with a fixed-fee assessment first and runs them on an audited platform.',
    valuePropositions: [
      'Cloud Migration Assessment at a fixed fee of EUR 42,000 per project',
      'SOC 2 Type II report for the cloud platform (period 2025-07-01 to 2026-06-30)',
      'Partner delivery through Brightpath Distribution in Germany',
    ],
    createdAt: on('2026-01-12', '09:00'),
    updatedAt: on('2026-10-23', '11:00'),
  },
  {
    id: 'STR-003',
    title: 'FY2026 Security attach',
    horizon: 'FY2026',
    objectives: [
      'INI-03 Security attach rate on managed contracts: target 35.0%, actual 37.2% (green). Owner: VP Cybersecurity.',
      'Growth with high margin: expand compliance offers into regulated sectors. Investment: increase in DE and NL.',
      'Launch Managed Detection and Response (PD-HS-01, live at G5) in DE and NL; hold the Compliance Pack ISO 27001 (PD-HS-02, G4 at risk) until its claim review closes.',
    ],
    kpiIds: ['KPI-003', 'KPI-012'],
    businessUnitId: 'BU-003',
    positioning: 'Halvern Secure is certified to ISO 27001 for managed security operations and quotes detection results only for the scenarios it tested.',
    valuePropositions: [
      'Managed Detection and Response per endpoint, EUR 14.20 a month',
      'ISO 27001 certified security services (CLM-001, valid to 2028-06-29)',
      'Compliance Pack ISO 27001 as an annual subscription, EUR 58,000',
    ],
    createdAt: on('2026-01-12', '09:00'),
    updatedAt: on('2026-11-02', '09:30'),
  },
  {
    id: 'STR-004',
    title: 'FY2026 Delivery reliability',
    horizon: 'FY2026',
    objectives: [
      'INI-04 Delivery SLA attainment: target 98.5%, actual 97.6% in October (amber). Owner: Head of Service Delivery (BU-01).',
      'Incident P1 response within 15 minutes at 93.8% against 95.0%: no response-time claim until CLM-003 clears legal review LR-001.',
      'Close the Kestrel service level schedule gap (GAP-02) and the Brightwater data processing agreement (GAP-01) by 2026-11-30.',
    ],
    kpiIds: ['KPI-004'],
    businessUnitId: 'BU-001',
    positioning: 'Every service level Halvern publishes is the measured figure for a stated period.',
    valuePropositions: [
      'Monthly service reviews with composite SLA attainment',
      'Cloud platform availability of 99.94% in October 2026 against a 99.90% target',
    ],
    createdAt: on('2026-01-12', '09:00'),
    updatedAt: on('2026-11-04', '16:00'),
  },
  {
    id: 'STR-005',
    title: 'FY2026 Consumer retention',
    horizon: 'FY2026',
    objectives: [
      'INI-05 Consumer subscriber churn reduction: target 2.5% or lower per month, actual 2.9% in October (red). Owner: VP Consumer Digital.',
      'Fix before scaling: reduce churn in the UK first. Investment: hold until the churn target is met.',
      'Name a retention plan owner and keep every Tidemark send inside recorded consent (DSP-03 response due 2026-11-28).',
    ],
    kpiIds: ['KPI-005', 'KPI-011'],
    businessUnitId: 'BU-004',
    positioning: 'Tidemark Home Connect keeps UK homes and small businesses connected, and says what the service does today.',
    valuePropositions: [
      'Home Connect Plus at GBP 25.00 a month',
      'Small Business Connect at GBP 42.00 per site a month (in concept, G1)',
    ],
    createdAt: on('2026-01-12', '09:00'),
    updatedAt: at(-1, '09:00'),
  },
];

const idea = (
  id: string,
  title: string,
  description: string,
  source: string,
  score: number,
  status: Idea['status'],
  brandId: string,
  businessUnitId: string,
  regionId: string,
  created: number,
  updated: number,
  promotedToCampaignId?: string,
): Idea => ({
  id,
  title,
  description,
  source,
  score,
  status,
  brandId,
  businessUnitId,
  regionId,
  ...(promotedToCampaignId ? { promotedToCampaignId } : {}),
  createdAt: at(created, '10:00'),
  updatedAt: at(updated, '15:00'),
});

export const ideas: Idea[] = [
  idea('IDE-001', 'Managed Core Service pilot at two customer sites', 'Run the Managed Core Service (PD-HM-01) at two Nordlicht Industrie sites under release REL-HM-2610 and launch in Germany only after the G5 decision.', 'field', 78, 'Promoted', BRAND.managed, 'BU-001', REGION.de, -150, -40, 'CMP-001'),
  idea('IDE-002', 'Managed Detection and Response for regulated sectors', 'Launch MDR (PD-HS-01, live at G5) to security buyers in Germany and the Netherlands, citing TST-002 for detection results.', 'workshop', 84, 'Promoted', BRAND.secure, 'BU-003', REGION.de, -120, -30, 'CMP-002'),
  idea('IDE-003', 'Retention journey for Home Connect Plus subscribers', 'Bring UK churn back under 2.5% a month with a trial-to-subscription journey and winter retention emails, with no uptime claims.', 'customer-feedback', 88, 'Promoted', BRAND.tidemark, 'BU-004', REGION.uk, -170, -126, 'CMP-003'),
  idea('IDE-004', 'Winter broadband offer with Thames Retail Group', 'A seasonal offer in Thames Retail Group stores and online, backed by trade promotion TP-04 (2026-10-01 to 2026-12-15).', 'field', 72, 'Promoted', BRAND.tidemark, 'BU-004', REGION.uk, -80, -40, 'CMP-005'),
  idea('IDE-005', 'Security attach bundle for managed contracts', 'Package MDR with Managed Core renewals, building on the security bundle promotion TP-03 with Zeeland Health.', 'workshop', 76, 'Approved', BRAND.secure, 'BU-003', REGION.nl, -60, -12),
  idea('IDE-006', 'Public sector IT services entry in France', 'Account-based programme for French public bodies (MKT-01). Parked: ACC-101 stays blocked until procurement review LR-005 closes (due 2027-03-31).', 'workshop', 64, 'Parked', BRAND.managed, 'BU-001', REGION.fr, -90, -51),
  idea('IDE-007', 'Reseller enablement kit for Brightpath', 'Help Brightpath Distribution move from 210 to its target of 240 active resellers with a cloud migration kit.', 'field', 69, 'Scored', BRAND.cloud, 'BU-002', REGION.de, -45, -20),
  idea('IDE-008', 'Small Business Connect early interest list', 'Collect interest from UK small businesses ahead of a launch. Small Business Connect (PD-TM-02) is at G1, so no launch until it passes its gates.', 'ai-suggested', 58, 'Scored', BRAND.tidemark, 'BU-004', REGION.uk, -30, -14),
  idea('IDE-009', 'Delivery reliability report for enterprise customers', 'A quarterly report on measured service levels per delivery centre, with no figure beyond what the SLA tab records.', 'workshop', 52, 'Draft', BRAND.managed, 'BU-001', REGION.de, -10, -3),
  idea('IDE-010', 'Zeeland Health reference story', 'Customer story with Zeeland Health NV. Archived while the service credit claim (DSP-01, hearing 2026-11-20) is open.', 'field', 60, 'Archived', BRAND.managed, 'BU-001', REGION.nl, -110, -25),
  idea('IDE-011', 'Cloud run-cost calculator', 'A calculator promising up to 40% lower cloud run costs. Archived: CLM-004 was withdrawn because no test data supports it.', 'ai-suggested', 41, 'Archived', BRAND.cloud, 'BU-002', REGION.fr, -200, -150),
];

/* ------------------------------------------------------------------ */
/* Market sizing                                                       */
/* ------------------------------------------------------------------ */

const SIZING_CAVEAT =
  'Illustrative placeholder: SOM is the October 2026 gross sales run-rate times 12 from the Finance tab; TAM and SAM are not in the data set and were written for the demo. Market share in the Strategy tab (DE 2.0%, FR 1.1%, NL 1.5%, UK 0.8% of addressable IT services spend) is itself a synthetic estimate.';

const sizing = (
  id: string,
  businessUnitId: string,
  tam: number,
  sam: number,
  som: number,
  methodology: string,
  assumptions: string[],
): MarketSizing => ({
  id,
  businessUnitId,
  tam,
  sam,
  som,
  currency: 'EUR',
  methodology,
  assumptions: [SIZING_CAVEAT, ...assumptions],
  sourceLabel: 'Synthetic estimate (Halvern data set and demo placeholders), not drawn from any external report',
  confidence: 0.35,
  createdAt: on('2026-02-02', '09:00'),
  updatedAt: at(-5, '09:00'),
});

export const marketSizings: MarketSizing[] = [
  sizing('MSZ-001', 'BU-001', 9_500_000_000, 2_100_000_000, 181_200_000, 'SOM: Halvern Managed October gross sales of EUR 15,100k times 12. TAM and SAM: illustrative.', ['Managed IT operations spend in DE, FR, NL and UK.', 'Renewals at 94 percent (FY2027 base scenario).']),
  sizing('MSZ-002', 'BU-002', 7_800_000_000, 1_600_000_000, 118_800_000, 'SOM: Halvern Cloud October gross sales of EUR 9,900k times 12. TAM and SAM: illustrative.', ['Cloud pipeline converts at 22 percent (FY2027 base scenario).']),
  sizing('MSZ-003', 'BU-003', 4_200_000_000, 900_000_000, 79_800_000, 'SOM: Halvern Secure October gross sales of EUR 6,650k times 12. TAM and SAM: illustrative.', ['Security attach reaches 40 percent in the upside scenario.']),
  sizing('MSZ-004', 'BU-004', 3_100_000_000, 600_000_000, 46_200_000, 'SOM: Tidemark Home Connect October gross sales of EUR 3,850k times 12 (UK only). TAM and SAM: illustrative.', ['UK churn stays above 2.9 percent in the downside scenario.']),
];

/* ------------------------------------------------------------------ */
/* Messaging houses                                                    */
/* ------------------------------------------------------------------ */

export const messagingHouses: MessagingHouse[] = [
  {
    id: 'MSH-001',
    strategyId: 'STR-003',
    primaryMessage: 'Security operations you can audit: certified, tested and reported.',
    pillars: [
      { title: 'Certified', proofPoints: ['ISO 27001 for managed security operations, certificate CERT-ISO27001-2025, valid to 2028-06-29 (CLM-001)'] },
      { title: 'Tested', proofPoints: ['Detection rate 92% against a 90% target in TST-002 (2026-08-27), for the tested scenarios only'] },
      { title: 'Attached', proofPoints: ['37.2% of managed contracts carry security, against a 35.0% target (INI-03)'] },
    ],
    objections: [
      { objection: 'Your old material said you block 99% of threats.', response: 'That claim (CLM-006) expired on 2026-09-30 and was withdrawn from every asset. Our current figure is the TST-002 result: 92% for the tested scenarios.' },
      { objection: 'Is the Compliance Pack ready?', response: 'Not yet: it is at G4 and its claim review is open. We will offer it once it passes the gate.' },
    ],
    createdAt: on('2026-08-31', '09:00'),
    updatedAt: on('2026-10-02', '11:00'),
  },
  {
    id: 'MSH-002',
    strategyId: 'STR-005',
    primaryMessage: 'A home connection that keeps up with your home, and honest answers when it does not.',
    pillars: [
      { title: 'Plain pricing', proofPoints: ['Home Connect Plus at GBP 25.00 a month, EUR equivalent shown at the October rate'] },
      { title: 'Help that answers', proofPoints: ['Connection drops traced to the access-line supplier are reported to customers (CASE-006)'] },
      { title: 'Your choice', proofPoints: ['Marketing email only with recorded consent; preferences can be changed at any time'] },
    ],
    objections: [
      { objection: 'Is it gigabit with 99.9% uptime?', response: 'We do not make that claim: our router test measured 99.2% against a 99.5% target and is being retested on 2026-12-15.' },
    ],
    createdAt: on('2026-07-06', '09:00'),
    updatedAt: at(-6, '11:00'),
  },
];
