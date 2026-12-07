/**
 * Halvern pack: organisation, business units, brands, regions, people, agencies,
 * channels and the brand rulebook.
 *
 * From the data set (Master Data, Identity, Marketing Tool Demo): the company, the four
 * business units, the four brands, the four markets, the leadership roles, the two
 * brand managers (USR-01, USR-02), the agency manager (USR-03), the CMO (USR-04), the
 * consumer retail media agency (AGY-01) and the eight guardrails (GRD-01 to GRD-08).
 *
 * The data set uses no names of people. Every person here is named by role.
 */

import type { Agency, Brand, BusinessUnit, Organization, Policy, Region, Stakeholder } from '../../../types';
import { CHANNEL_IDS, sharedChannelConstraints, sharedChannels } from '../_shared';
import { ALL_BRANDS, ALL_REGIONS, BRAND, REGION, at, on } from './clock';

/* ------------------------------------------------------------------ */
/* Organisation and business units                                     */
/* ------------------------------------------------------------------ */

export const organization: Organization = {
  id: 'ORG-001',
  name: 'Halvern Technologies Group GmbH',
  createdAt: at(-1400, '09:00'),
  updatedAt: at(-35, '10:00'),
};

/**
 * BU-001 to BU-004 are the data set's BU-01 to BU-04. BU-005 holds the shared cost
 * centres (CC-901 Corporate Finance, CC-902 Human Resources, CC-903 Marketing, CC-904
 * Legal and Compliance), which the data set files under a business unit of "Shared".
 * The app needs a unit for the group roles and the enterprise test reserve.
 */
export const businessUnits: BusinessUnit[] = [
  { id: 'BU-001', name: 'Managed Services', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-35, '10:00') },
  { id: 'BU-002', name: 'Cloud and Platforms', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-35, '10:00') },
  { id: 'BU-003', name: 'Cybersecurity', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-35, '10:00') },
  { id: 'BU-004', name: 'Consumer Digital', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-35, '10:00') },
  { id: 'BU-005', name: 'Shared services', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-35, '10:00') },
];

/* ------------------------------------------------------------------ */
/* Brands                                                              */
/* ------------------------------------------------------------------ */

/**
 * BR-01 to BR-04, in order. The data set states four stand-alone brands, one per
 * business unit, with no parent brand, so no brand here names a parent. Three are B2B
 * and Tidemark Home Connect is mixed (SC-01); the tags live in `PACK_PROFILES`.
 *
 * Visual identity (palettes, type, imagery) is not in the data set and is written for
 * the demo.
 */
export const brands: Brand[] = [
  {
    id: BRAND.managed,
    name: 'Halvern Managed',
    organizationId: 'ORG-001',
    tone: 'Steady and operational: written for IT leaders who run estates every day. Leads with service levels measured over a stated period, never with a promise about every incident. Enterprise managed IT operations.',
    guardrailPolicyIds: ['POL-001', 'POL-004', 'POL-009', 'POL-010'],
    logoDescription: 'Wordmark "HALVERN" in a squared sans with "MANAGED" set beneath it on a single rule.',
    // Brand DATA (swatch values), exempt from the UI no-hex rule.
    colorPalette: [
      { name: 'Halvern Slate', value: '#1d2a38', cmyk: '85 / 67 / 45 / 45', pantone: 'PANTONE 7546 C' },
      { name: 'Operations Teal', value: '#127c7a', cmyk: '87 / 30 / 52 / 10', pantone: 'PANTONE 7716 C' },
      { name: 'Paper', value: '#f5f6f7', cmyk: '3 / 2 / 2 / 0', pantone: 'PANTONE 11-4201 TCX' },
    ],
    typography: 'Source Sans 3 for text; tabular figures for service-level tables.',
    imageryGuidelines: 'Delivery centre teams at work in Hamburg, Lyon, Utrecht and Manchester, in available light. No server-room glow, no stock headsets.',
    clearSpaceRule: 'Clear space equals the cap height of the "H" on all four sides.',
    minSizeRule: 'Minimum width: 120px on screen, 30mm in print.',
    createdAt: at(-1400, '09:30'),
    updatedAt: at(-21, '10:00'),
  },
  {
    id: BRAND.cloud,
    name: 'Halvern Cloud',
    organizationId: 'ORG-001',
    tone: 'Practical and evidence-led: cloud migration and platform services explained through assessments and audited reports. Cost and performance statements carry the test that produced them, or they are not made.',
    guardrailPolicyIds: ['POL-001', 'POL-003', 'POL-006', 'POL-009', 'POL-010'],
    logoDescription: 'Wordmark "HALVERN" with "CLOUD" beneath it; the rule breaks into three short steps.',
    colorPalette: [
      { name: 'Halvern Slate', value: '#1d2a38', cmyk: '85 / 67 / 45 / 45', pantone: 'PANTONE 7546 C' },
      { name: 'Platform Blue', value: '#2a62c9', cmyk: '84 / 58 / 0 / 0', pantone: 'PANTONE 2132 C' },
      { name: 'Mist', value: '#dfe6ee', cmyk: '11 / 5 / 3 / 0', pantone: 'PANTONE 649 C' },
    ],
    typography: 'Source Sans 3; a monospaced companion for workload and region identifiers.',
    imageryGuidelines: 'Architecture diagrams drawn as themselves, and engineers at the Berlin Cloud Platform Centre. No cloud-shaped metaphors.',
    clearSpaceRule: 'Clear space equals the cap height of the "H".',
    minSizeRule: 'Minimum width: 130px on screen, 32mm in print.',
    createdAt: at(-1400, '09:30'),
    updatedAt: at(-16, '11:20'),
  },
  {
    id: BRAND.secure,
    name: 'Halvern Secure',
    organizationId: 'ORG-001',
    tone: 'Calm and exact: security operations and compliance for regulated sectors. Names the certificate, its scope and its validity; quotes detection results only for the scenarios that were tested.',
    guardrailPolicyIds: ['POL-001', 'POL-002', 'POL-007', 'POL-008', 'POL-009', 'POL-010'],
    logoDescription: 'Wordmark "HALVERN" with "SECURE" beneath it, the rule closed at both ends by short vertical keepers.',
    colorPalette: [
      { name: 'Secure Night', value: '#14213d', cmyk: '100 / 85 / 40 / 45', pantone: 'PANTONE 2768 C' },
      { name: 'Signal Amber', value: '#d98e04', cmyk: '10 / 48 / 100 / 1', pantone: 'PANTONE 7563 C' },
      { name: 'Paper', value: '#f5f6f7', cmyk: '3 / 2 / 2 / 0', pantone: 'PANTONE 11-4201 TCX' },
    ],
    typography: 'Source Sans 3; certificate and test identifiers in the monospaced companion.',
    imageryGuidelines: 'Security operations analysts at work and the evidence itself: certificates, test reports, audit findings. No padlocks, shields or binary rain.',
    clearSpaceRule: 'Clear space equals the width of one keeper rule on all sides.',
    minSizeRule: 'Minimum width: 140px on screen, 35mm in print.',
    createdAt: at(-1400, '09:30'),
    updatedAt: at(-36, '09:10'),
  },
  {
    id: BRAND.tidemark,
    name: 'Tidemark Home Connect',
    organizationId: 'ORG-001',
    tone: 'Warm and plain-spoken: home connectivity and digital services for households and small businesses in the UK. Says what the service does at home today, never what a lab once measured.',
    guardrailPolicyIds: ['POL-001', 'POL-005', 'POL-009', 'POL-010', 'POL-011'],
    logoDescription: 'Wordmark "tidemark" in lower case with a wave-cut "k"; "Home Connect" set beside it in a lighter weight.',
    colorPalette: [
      { name: 'Tidemark Sea', value: '#0b6e99', cmyk: '91 / 47 / 22 / 3', pantone: 'PANTONE 7697 C' },
      { name: 'Sand', value: '#f2e6d0', cmyk: '4 / 9 / 20 / 0', pantone: 'PANTONE 9224 C' },
      { name: 'Coral', value: '#e5604d', cmyk: '3 / 76 / 70 / 0', pantone: 'PANTONE 7416 C' },
    ],
    typography: 'Nunito Sans for headlines and text; never set in all capitals.',
    imageryGuidelines: 'Real homes and small shops in the UK, people using the service in ordinary rooms. No speed-trail graphics, no router glamour shots.',
    clearSpaceRule: 'Clear space equals the height of the "t" on all sides.',
    minSizeRule: 'Minimum width: 100px on screen, 25mm in print.',
    createdAt: at(-900, '09:30'),
    updatedAt: at(-9, '12:00'),
  },
];

/* ------------------------------------------------------------------ */
/* Regions: the four markets                                           */
/* ------------------------------------------------------------------ */

/**
 * Regions are the data set's market codes (SC-11): DE (de-DE), FR (fr-FR), NL (nl-NL),
 * UK (en-GB). Reporting rolls up region, brand, business unit, enterprise.
 */
export const regions: Region[] = [
  { id: REGION.de, name: 'Germany', code: 'DE', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
  { id: REGION.fr, name: 'France', code: 'FR', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
  { id: REGION.nl, name: 'Netherlands', code: 'NL', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
  { id: REGION.uk, name: 'United Kingdom', code: 'UK', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
];

/* ------------------------------------------------------------------ */
/* People, by role                                                     */
/* ------------------------------------------------------------------ */

/**
 * One person per app role. The data set names people by role only, so every name here
 * is a role: the CMO is the data set's USR-04, the Brand Manager is USR-02 (Halvern
 * Managed, DE, FR and NL), the Agency User is USR-03 (scope: CMP-03 only) and the
 * Executive is the CEO. USR-01, the Tidemark Home Connect brand manager, is the overlay
 * one-brand Brand Manager (see `OVERLAY_NAMES` in `accessUsers.ts`).
 */
export const stakeholders: Stakeholder[] = [
  {
    id: 'STK-001',
    name: 'Chief Marketing Officer',
    role: 'CMO',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [...ALL_BRANDS],
    email: 'chief.marketing.officer@halvern.example',
    avatar: 'CM',
    createdAt: at(-1300, '08:00'),
    updatedAt: at(-2, '09:15'),
  },
  {
    id: 'STK-002',
    name: 'Content Lead, Group Marketing',
    role: 'Content Manager',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [BRAND.managed, BRAND.cloud, BRAND.secure],
    email: 'content.lead@halvern.example',
    avatar: 'CL',
    createdAt: at(-1300, '08:05'),
    updatedAt: at(-3, '10:40'),
  },
  {
    id: 'STK-003',
    name: 'Legal and Compliance Reviewer',
    role: 'Legal/Compliance Reviewer',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [...ALL_BRANDS],
    email: 'legal.compliance@halvern.example',
    avatar: 'LC',
    createdAt: at(-1300, '08:10'),
    updatedAt: at(-1, '15:25'),
  },
  {
    id: 'STK-004',
    name: 'Head of Corporate Communications',
    role: 'Corporate Comms Manager',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [...ALL_BRANDS],
    email: 'corporate.communications@halvern.example',
    avatar: 'HC',
    createdAt: at(-1300, '08:15'),
    updatedAt: at(-1, '12:00'),
  },
  {
    id: 'STK-005',
    name: 'Chief Executive Officer',
    role: 'Executive',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [...ALL_BRANDS],
    email: 'chief.executive.officer@halvern.example',
    avatar: 'CE',
    createdAt: at(-1300, '08:20'),
    updatedAt: at(-21, '09:50'),
  },
  {
    id: 'STK-006',
    name: 'Brand Manager, Managed Services',
    role: 'Brand Manager',
    businessUnitId: 'BU-001',
    regionId: REGION.de,
    brandIds: [BRAND.managed],
    email: 'brand.manager.managed@halvern.example',
    avatar: 'BM',
    createdAt: at(-1300, '08:25'),
    updatedAt: at(-6, '16:30'),
  },
  {
    id: 'STK-007',
    name: 'Campaign Manager, Group Marketing',
    role: 'Campaign Manager',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [...ALL_BRANDS],
    email: 'campaign.manager@halvern.example',
    avatar: 'CG',
    createdAt: at(-1300, '08:30'),
    updatedAt: at(-1, '09:00'),
  },
  {
    id: 'STK-008',
    name: 'PR and Analyst Relations Manager',
    role: 'PR Manager',
    businessUnitId: 'BU-005',
    regionId: REGION.fr,
    brandIds: [...ALL_BRANDS],
    email: 'pr.analyst.relations@halvern.example',
    avatar: 'PA',
    createdAt: at(-1300, '08:35'),
    updatedAt: at(-4, '11:10'),
  },
  {
    id: 'STK-009',
    name: 'Internal Communications Manager',
    role: 'Internal Comms Manager',
    businessUnitId: 'BU-005',
    regionId: REGION.nl,
    brandIds: [BRAND.managed],
    email: 'internal.communications@halvern.example',
    avatar: 'IC',
    createdAt: at(-1300, '08:40'),
    updatedAt: at(-2, '14:45'),
  },
  {
    // USR-03: an agency manager whose scope is CMP-03 only. The hard agency join is
    // what makes that scope testable.
    id: 'STK-010',
    name: 'Agency Manager, Tidemark retention account',
    role: 'Agency User',
    businessUnitId: 'BU-004',
    regionId: REGION.uk,
    brandIds: [BRAND.tidemark],
    email: 'agency.manager@lindenmoor-crm.example',
    agencyId: 'AGY-002',
    avatar: 'AM',
    createdAt: at(-420, '09:00'),
    updatedAt: at(-12, '10:20'),
  },
  {
    id: 'STK-011',
    name: 'Marketing Platform Administrator',
    role: 'Platform Admin',
    businessUnitId: 'BU-005',
    regionId: REGION.de,
    brandIds: [...ALL_BRANDS],
    email: 'platform.admin@halvern.example',
    avatar: 'MP',
    createdAt: at(-1400, '10:00'),
    updatedAt: at(-60, '08:30'),
  },
];

/* ------------------------------------------------------------------ */
/* Agencies                                                            */
/* ------------------------------------------------------------------ */

/**
 * AGY-001 is the data set's AGY-01, the consumer retail media agency. Its contract
 * reference is not recorded, so it cannot receive new campaign tasks (FR-X5.01); the
 * agencies module leaves its reference blank because its lead is not the signed-in
 * agency user. AGY-002 is invented: the CRM agency USR-03 works for on CMP-03.
 */
export const agencies: Agency[] = [
  {
    id: 'AGY-001',
    name: 'Northbank Retail Media',
    capabilities: ['retail-media', 'paid-social', 'affiliate'],
    regionIds: [REGION.uk],
    createdAt: at(-300, '09:00'),
    updatedAt: at(-20, '11:00'),
  },
  {
    id: 'AGY-002',
    name: 'Lindenmoor CRM Studio',
    capabilities: ['crm-journeys', 'email-production', 'consumer-research'],
    regionIds: [REGION.uk],
    createdAt: at(-430, '09:00'),
    updatedAt: at(-12, '13:40'),
  },
];

/* ------------------------------------------------------------------ */
/* Channels                                                            */
/* ------------------------------------------------------------------ */

/**
 * The six app channels, run by Halvern people in all four markets. The data set's
 * thirteen-channel register (CH-01 to CH-13, with PESO classes) is held in the
 * Marketing Tool Demo department table; the app's channel catalogue is shared by every
 * pack.
 */
export const channels = sharedChannels(
  {
    [CHANNEL_IDS.email]: 'STK-002',
    [CHANNEL_IDS.social]: 'STK-007',
    [CHANNEL_IDS.web]: 'STK-004',
    [CHANNEL_IDS.press]: 'STK-008',
    [CHANNEL_IDS.intranet]: 'STK-009',
    [CHANNEL_IDS.event]: 'STK-007',
  },
  ALL_REGIONS,
);

export const channelConstraints = [...sharedChannelConstraints];

/* ------------------------------------------------------------------ */
/* Policies: the guardrails GRD-01 to GRD-08 and the consent rules     */
/* ------------------------------------------------------------------ */

export const policies: Policy[] = [
  {
    id: 'POL-001',
    name: 'Claims come from the claim library, checked for market (GRD-08)',
    policyKind: 'legal',
    ruleText:
      'Enterprise rule GRD-08: every claim is checked for market before use. A product or service claim may appear only where it cites an approved claim record (CLM-) that covers the market the asset runs in. Enterprise-owned claims CLM-001 and CLM-002 may be used by any brand with permission; brand-owned claims CLM-003 to CLM-006 may be used only by their own brand (SC-05). A claim in legal review, blocked, withdrawn or expired is not selectable.',
    enforcement: 'block',
    createdAt: on('2026-01-12', '09:00'),
    updatedAt: on('2026-10-01', '11:30'),
  },
  {
    id: 'POL-002',
    name: 'ISO 27001 certification claims (GRD-01)',
    policyKind: 'legal',
    ruleText:
      'Allowed claim for Halvern Secure: "ISO 27001 certified security services", with proof CLM-001. The claim cites certificate CERT-ISO27001-2025 (issued 2025-06-30, expires 2028-06-29) and its scope, managed security operations. It may not be extended to services outside that scope.',
    enforcement: 'block',
    createdAt: on('2025-07-03', '09:10'),
    updatedAt: on('2026-06-30', '09:20'),
  },
  {
    id: 'POL-003',
    name: 'SOC 2 Type II report claims (GRD-02)',
    policyKind: 'legal',
    ruleText:
      'Allowed claim for Halvern Cloud: "SOC 2 Type II audited cloud platform", with proof CLM-002. The claim states the report period (2025-07-01 to 2026-06-30). The renewal report is due 2026-12-31; assets carrying the claim may not run past the renewal date unless the claim is renewed first.',
    enforcement: 'block',
    createdAt: on('2025-08-04', '09:20'),
    updatedAt: on('2026-07-01', '10:00'),
  },
  {
    id: 'POL-004',
    name: 'Incident response time claims (GRD-03)',
    policyKind: 'legal',
    ruleText:
      'Prohibited claim for Halvern Managed: a 15-minute response on every incident. No response-time claim may be used until CLM-003 (average response time under 15 minutes for critical incidents) is approved in legal review LR-001, due 2026-11-20. Measured averages for a stated period are not a promise for every incident.',
    enforcement: 'block',
    createdAt: on('2026-08-20', '09:30'),
    updatedAt: on('2026-10-28', '14:10'),
  },
  {
    id: 'POL-005',
    name: 'Home connection speed and uptime claims (GRD-04)',
    policyKind: 'legal',
    ruleText:
      'Prohibited claim for Tidemark Home Connect: gigabit with 99.9% uptime. CLM-005 is blocked (LR-002) because test TST-004 measured 99.2% uptime against a 99.5% target; the retest is planned for 2026-12-15. No uptime figure is used in marketing until the retest passes. This rule cannot be waived and has no fast track.',
    enforcement: 'block',
    createdAt: on('2026-10-31', '09:00'),
    updatedAt: on('2026-10-31', '17:00'),
  },
  {
    id: 'POL-006',
    name: 'Cloud cost reduction claims (GRD-05)',
    policyKind: 'legal',
    ruleText:
      'Prohibited claim for Halvern Cloud: a 40% cloud cost reduction. CLM-004 ("up to 40 percent lower cloud run costs") was withdrawn because no test data supports it. Cost statements describe the Cloud Migration Assessment method, not an outcome.',
    enforcement: 'block',
    createdAt: on('2026-05-11', '09:40'),
    updatedAt: on('2026-09-02', '08:45'),
  },
  {
    id: 'POL-007',
    name: 'Detection results (GRD-06)',
    policyKind: 'regulatory',
    ruleText:
      'Usage rule for Halvern Secure: detection results cite test TST-002 and the tested scenarios only (detection rate 92% against a 90% target, 2026-08-27). A detection figure without the test reference, or applied to untested scenarios, is removed.',
    enforcement: 'block',
    createdAt: on('2026-08-28', '09:50'),
    updatedAt: on('2026-09-01', '15:15'),
  },
  {
    id: 'POL-008',
    name: 'Threat-blocking claims (GRD-07)',
    policyKind: 'legal',
    ruleText:
      'Prohibited claim for Halvern Secure: "blocks 99% of threats". CLM-006 expired on 2026-09-30 and must not appear in assets; TST-002 measured 92%. Assets that carried it are retired and linked campaigns show a warning.',
    enforcement: 'block',
    createdAt: on('2025-03-02', '10:00'),
    updatedAt: on('2026-10-01', '12:30'),
  },
  {
    id: 'POL-009',
    name: 'Accessibility: alt text, captions and plain language',
    policyKind: 'accessibility',
    ruleText:
      'Every meaningful image carries alt text describing what it shows; every video carries captions; architecture diagrams carry a text equivalent. Consumer copy for Tidemark Home Connect is written to plain-English standards.',
    enforcement: 'warn',
    createdAt: at(-900, '10:10'),
    updatedAt: at(-150, '09:00'),
  },
  {
    id: 'POL-010',
    name: 'Consent per brand and market (SC-12, FR-X1.01)',
    policyKind: 'legal',
    ruleText:
      'Consent is stored per individual, per brand, per channel and per market. B2B contacts follow the account\'s market rules. Consent without a recorded source is not counted. Consent for one brand does not allow sends for another brand unless the notice covers it: in October 2026, 14 sends were blocked for missing brand consent and no send went out without consent.',
    enforcement: 'block',
    createdAt: at(-700, '10:20'),
    updatedAt: on('2026-11-01', '16:40'),
  },
  {
    id: 'POL-011',
    name: 'UK email marketing under UK GDPR and PECR',
    policyKind: 'regulatory',
    ruleText:
      'Marketing email to UK individuals for Tidemark Home Connect goes only to people with a recorded opt-in for Tidemark email, checked at send time. A household that has not consented is skipped and the skip is recorded. Where a send cannot show a recorded consent, sends to that list stop until the records are verified.',
    enforcement: 'block',
    createdAt: at(-700, '10:30'),
    updatedAt: at(-9, '10:05'),
  },
];
