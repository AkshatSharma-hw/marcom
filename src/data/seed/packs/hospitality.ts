/**
 * COMPANY PACK — Harbourline Hospitality Group (hotels: leisure, corporate and events).
 *
 * Built from the user's data set (Hospitality.pdf, as of 6 November 2026). The data
 * set is synthetic and says so on every tab; every name in it is fictional, and so is
 * every name added here. Its department tables are held in full, as stated, in
 * `src/data/companies/hospitality*`; this file is the marketing world the app runs on.
 *
 * ---------------------------------------------------------------------------
 * HOW THE DATA SET MAPS ONTO THE APP
 * ---------------------------------------------------------------------------
 *
 * - Business units and brands come from the Master Data tab. The data set's brand keys
 *   are `BR-LUM`, `BR-TDW`, `BR-ASR`, `BR-MRD`; here they are `BRD-LUM` … `BRD-MRD`,
 *   because the knowledge graph only recognises a brand id by the app's `BRD-` prefix.
 *   Business unit keys (`BU-LEI`, `BU-CORP`) already carry the app's prefix and are kept.
 * - Regions are the five trading markets (DE, ES, NL, UK, CH) as `REG-<market code>`.
 *   PT and GR are pipeline markets with no sales; they stay in the department data.
 * - A hotel's products are its rooms, packages and venues: the nine Product Development
 *   products and their SKUs sit in `PACK_PROFILES` (enterprise layer), not in this file.
 * - The booking channels (RT-) are distribution, not marketing channels: they are the
 *   "retailers" of the connectors module (`RETAILERS` in connectors.ts). The app's six
 *   marketing channels (CHN-) stay the shared ones; the data set itself records that
 *   marketing channels need their own IDs (open item).
 * - The five strategic initiatives S1–S5 are the five strategies, with their metrics,
 *   targets and actuals exactly as the Strategy tab states them.
 * - KPIs and metric rows carry the data set's figures where it has them (KPI-01 to
 *   KPI-04 scorecard values, S1–S5 actuals, monthly stays, sales and complaints).
 *   Campaign-level measures are invented and say so in their comments.
 *
 * ---------------------------------------------------------------------------
 * RULES THIS FILE HOLDS ITSELF TO
 * ---------------------------------------------------------------------------
 *
 * 1. Same shapes and the same state coverage as the cloud pack (see
 *    `hospitality.test.ts`), with three stated exceptions: no parent brand (the data
 *    set has four standalone brands, so there is no inherited-rule override), no
 *    Arabic thread (the markets are DE, ES, NL, UK and CH: the language thread is
 *    German, Swiss German, Spanish, Dutch and British English), and no share-of-voice
 *    rows (the KPI dictionary records "no demo data" for share of voice).
 * 2. Dates: the data set's dates are used as given (`on()`); everything invented is an
 *    offset from this pack's own clock, 2026-11-06 (`d()` / `at()`). Nothing reads the
 *    wall clock.
 * 3. People: the data set names no individual and refers to employees by ID only, so
 *    every person here carries a role-based name.
 * 4. The showcase is wired, not narrated. CRI-002 is a rate parity breach: partner
 *    sites showed Lumen and Tidewater rates below the direct rate. CMP-001, whose core
 *    claim is "the best rate is always direct", is Paused; its sends and one send in
 *    the Tidewater early-booking campaign are Paused; the audit trail names the
 *    incident. The open guest complaint CMP-2026-001655 in the data set is where the
 *    breach was first seen.
 */

import type {
  Agency,
  AgentRun,
  Approval,
  Asset,
  Audience,
  AuditRecord,
  Benchmark,
  Brand,
  Brief,
  Budget,
  BudgetScenario,
  BusinessUnit,
  Campaign,
  CampaignActivity,
  CampaignActivityStatus,
  ChannelExecution,
  ChannelExecutionStatus,
  Communication,
  Competitor,
  ConsentSummary,
  Content,
  ContentVersion,
  CoverageItem,
  CrisisIncident,
  CustomerPersona,
  Event,
  GlossaryTerm,
  Idea,
  Journey,
  Jurisdiction,
  KPI,
  LegalClause,
  MarketSizing,
  MarketTrend,
  MediaContact,
  MessagingHouse,
  MetricResult,
  Notification,
  Organization,
  PlaybookPattern,
  Policy,
  Region,
  SeedDB,
  Segment,
  ShareOfVoice,
  Stakeholder,
  Strategy,
  SuppressionEntry,
} from '../../types';
import {
  CHANNEL_IDS,
  sharedChannelConstraints,
  sharedChannels,
  sharedLifecycleStages,
  sharedMarcomAgents,
  sharedPositioningFrameworks,
  sharedWorkflows,
  sharedWorkflowStages,
} from './_shared';

/* ------------------------------------------------------------------ */
/* Date helpers — this pack's own clock                                */
/* ------------------------------------------------------------------ */

/** The data set's as-of date, and `PACK_CLOCKS.hospitality`. */
export const HOSPITALITY_ANCHOR = '2026-11-06';

const ANCHOR_MS = Date.parse(`${HOSPITALITY_ANCHOR}T00:00:00Z`);
const DAY_MS = 86_400_000;

/** ISO date `n` days from the clock. Invented dates only. */
const d = (n: number): string => new Date(ANCHOR_MS + n * DAY_MS).toISOString().slice(0, 10);
/** ISO timestamp `n` days from the clock at `hhmm` UTC. Invented dates only. */
const at = (n: number, hhmm = '09:00'): string => `${d(n)}T${hhmm}:00Z`;
/** A date the data set states, used as given. */
const on = (isoDate: string, hhmm = '09:00'): string => `${isoDate}T${hhmm}:00Z`;

/* ------------------------------------------------------------------ */
/* 1. Organization, business units, brands, regions                    */
/* ------------------------------------------------------------------ */

export const organization: Organization = {
  id: 'ORG-001',
  name: 'Harbourline Hospitality Group',
  createdAt: at(-1100, '09:00'),
  updatedAt: at(-6, '18:00'),
};

/** Master Data: two business units, keys as the data set states them. */
export const businessUnits: BusinessUnit[] = [
  {
    id: 'BU-LEI',
    name: 'Leisure Hotels',
    organizationId: 'ORG-001',
    createdAt: at(-1100, '09:15'),
    updatedAt: at(-6, '18:00'),
  },
  {
    id: 'BU-CORP',
    name: 'Corporate and Events',
    organizationId: 'ORG-001',
    createdAt: at(-1100, '09:15'),
    updatedAt: at(-6, '18:00'),
  },
];

/**
 * Master Data: four brands. `BRD-LUM` is the data set's `BR-LUM`, and so on. The data
 * set names no parent brand, so none is set: Harbourline itself is a group trademark
 * (TM-005), not a brand key.
 */
export const brands: Brand[] = [
  {
    id: 'BRD-LUM',
    name: 'Lumen Hotels',
    organizationId: 'ORG-001',
    tone: 'Warm, quick and city-wise. City hotels for direct and loyalty guests: say what the room is, what the rate includes and why booking with us directly is better, in that order. A price is always a price for a named room, property and date range.',
    guardrailPolicyIds: ['POL-001', 'POL-002', 'POL-003', 'POL-005', 'POL-007', 'POL-008'],
    logoDescription: 'Wordmark "LUMEN" in an open humanist sans, with a small lit window cut into the counter of the "U".',
    // Brand DATA (swatch values), exempt from the UI no-hex rule.
    colorPalette: [
      { name: 'Lumen Night', value: '#1d2a3a', cmyk: '84 / 66 / 42 / 38', pantone: 'PANTONE 533 C' },
      { name: 'Window Amber', value: '#f2a541', cmyk: '0 / 40 / 82 / 0', pantone: 'PANTONE 1365 C' },
      { name: 'Linen', value: '#f5f1ea', cmyk: '3 / 4 / 8 / 0', pantone: 'PANTONE 9224 C' },
    ],
    typography: 'Source Sans 3 for everything guest-facing; a tabular figure set for rates and dates.',
    imageryGuidelines:
      'Real rooms at Lumen Berlin Mitte and Lumen Amsterdam Canal, shot at the time of day the guest uses them. No staged couples on beds, no wide-angle distortion that makes a 20 m² room look like a suite.',
    clearSpaceRule: 'Clear space on all sides equals the height of the lit window in the "U".',
    minSizeRule: 'Digital: 96px wide. Print: 22mm wide.',
    createdAt: at(-1100, '09:30'),
    updatedAt: at(-4, '12:00'),
  },
  {
    id: 'BRD-TDW',
    name: 'Tidewater Resorts',
    organizationId: 'ORG-001',
    tone: 'Unhurried and sensory, never vague. Coastal resorts sold as stay packages: every package says exactly what is included, when it is open and who it is for before it says how it feels.',
    guardrailPolicyIds: ['POL-001', 'POL-004', 'POL-005', 'POL-007', 'POL-009'],
    logoDescription: 'Wordmark "TIDEWATER" in a light serif above a single wave rule that tapers to the right.',
    colorPalette: [
      { name: 'Deep Tide', value: '#0f4c5c', cmyk: '91 / 47 / 41 / 30', pantone: 'PANTONE 7709 C' },
      { name: 'Sea Glass', value: '#9fd3c7', cmyk: '36 / 0 / 24 / 0', pantone: 'PANTONE 565 C' },
      { name: 'Sand', value: '#efe3cf', cmyk: '5 / 9 / 19 / 0', pantone: 'PANTONE 7527 C' },
    ],
    typography: 'Cormorant for headlines, Source Sans 3 for package terms and prices.',
    imageryGuidelines:
      'Tidewater Malaga Bay in natural light: the sea-view rooms, the thermal spa and the bay. Guest photography only with written permission on file and inside its permission window.',
    clearSpaceRule: 'Clear space equals the height of the wave rule, doubled.',
    minSizeRule: 'Digital: 120px wide. Print: 28mm wide.',
    createdAt: at(-1100, '09:30'),
    updatedAt: at(-25, '10:40'),
  },
  {
    id: 'BRD-ASR',
    name: 'Aster Residences',
    organizationId: 'ORG-001',
    tone: 'Calm, practical and precise. Serviced apartments for individuals and for corporate accounts: lead with the length of stay, what the apartment includes and the rate basis, then the neighbourhood.',
    guardrailPolicyIds: ['POL-001', 'POL-005', 'POL-006', 'POL-010'],
    logoDescription: 'Wordmark "ASTER" with a small eight-point star replacing the crossbar of the "A".',
    colorPalette: [
      { name: 'Aster Plum', value: '#4b2e4f', cmyk: '62 / 84 / 37 / 34', pantone: 'PANTONE 7658 C' },
      { name: 'Court Stone', value: '#c9c2b8', cmyk: '20 / 18 / 23 / 0', pantone: 'PANTONE Warm Gray 3 C' },
      { name: 'Paper', value: '#faf8f5', cmyk: '1 / 2 / 3 / 0', pantone: 'PANTONE 11-0602 TCX' },
    ],
    typography: 'Source Serif 4 for headlines, Source Sans 3 for terms and rates.',
    imageryGuidelines: 'Aster London Court apartments as lived in: kitchens, desks and storage, not only the view.',
    clearSpaceRule: 'Clear space equals the width of the star on all sides.',
    minSizeRule: 'Digital: 90px wide. Print: 20mm wide.',
    createdAt: at(-1100, '09:30'),
    updatedAt: at(-40, '09:20'),
  },
  {
    id: 'BRD-MRD',
    name: 'Meridian Meetings',
    organizationId: 'ORG-001',
    tone: 'Assured and exact, written for planners and buying committees. Capacities, rates and inclusions are facts from the venue fact sheet; nothing is "unforgettable" that has not been measured.',
    guardrailPolicyIds: ['POL-003', 'POL-005', 'POL-007', 'POL-011'],
    logoDescription: 'Wordmark "MERIDIAN" in a geometric sans with a fine meridian line running through the "D".',
    colorPalette: [
      { name: 'Meridian Graphite', value: '#2b2d33', cmyk: '70 / 62 / 52 / 60', pantone: 'PANTONE 7547 C' },
      { name: 'Alpine Blue', value: '#3d6fb6', cmyk: '78 / 48 / 0 / 0', pantone: 'PANTONE 2133 C' },
      { name: 'Snow', value: '#f4f6f8', cmyk: '3 / 1 / 1 / 0', pantone: 'PANTONE 11-4800 TCX' },
    ],
    typography: 'Inter for capability tables and room plans; Source Serif 4 for case studies.',
    imageryGuidelines: 'Meridian Zurich Conference Centre set for real formats: plenary, breakout, gala. Every room shot states its seating format.',
    clearSpaceRule: 'Clear space equals the cap height of the "M".',
    minSizeRule: 'Digital: 110px wide. Print: 26mm wide.',
    createdAt: at(-1100, '09:30'),
    updatedAt: at(-19, '22:30'),
  },
];

/** Master Data: the five trading markets. The code is the data set's market code. */
export const regions: Region[] = [
  { id: 'REG-DE', name: 'Germany', code: 'DE', createdAt: at(-1100, '09:45'), updatedAt: at(-1100, '09:45') },
  { id: 'REG-ES', name: 'Spain', code: 'ES', createdAt: at(-1100, '09:45'), updatedAt: at(-1100, '09:45') },
  { id: 'REG-NL', name: 'Netherlands', code: 'NL', createdAt: at(-1100, '09:45'), updatedAt: at(-1100, '09:45') },
  { id: 'REG-UK', name: 'United Kingdom', code: 'UK', createdAt: at(-1100, '09:45'), updatedAt: at(-1100, '09:45') },
  { id: 'REG-CH', name: 'Switzerland', code: 'CH', createdAt: at(-1100, '09:45'), updatedAt: at(-1100, '09:45') },
];

const ALL_REGIONS = regions.map((r) => r.id);
const ALL_BRANDS = brands.map((b) => b.id);

/* ------------------------------------------------------------------ */
/* 2. People — role-based names (the data set names no individual)     */
/* ------------------------------------------------------------------ */

const person = (
  id: string,
  name: string,
  role: Stakeholder['role'],
  businessUnitId: string,
  regionId: string,
  brandIds: string[],
  mailbox: string,
  avatar: string,
  created: number,
  updated: number,
  agencyId?: string,
): Stakeholder => ({
  id,
  name,
  role,
  businessUnitId,
  regionId,
  brandIds,
  email: `${mailbox}@${agencyId ? 'northlight-creative.example' : 'harbourline.example'}`,
  avatar,
  ...(agencyId ? { agencyId } : {}),
  createdAt: at(created, '08:00'),
  updatedAt: at(updated, '09:00'),
});

/**
 * One person per role, as in every pack. The Executive is the data set's own leadership
 * role: the Group Chief Operating Officer owns the data set and signs off each tab.
 * Group functions have no business unit of their own in the data set (their cost
 * centres carry `bu_id` "Group"), so each person is homed in the unit they mostly serve.
 */
export const stakeholders: Stakeholder[] = [
  person('STK-001', 'Group Chief Marketing Officer', 'CMO', 'BU-LEI', 'REG-DE', ALL_BRANDS, 'group.cmo', 'CM', -1000, -1),
  person('STK-002', 'Head of Content Group Marketing', 'Content Manager', 'BU-LEI', 'REG-DE', ['BRD-LUM', 'BRD-TDW', 'BRD-ASR'], 'content.lead', 'HC', -900, -2),
  person('STK-003', 'Marketing Compliance Counsel', 'Legal/Compliance Reviewer', 'BU-CORP', 'REG-DE', ALL_BRANDS, 'marketing.compliance', 'MC', -900, -3),
  person('STK-004', 'Head of Corporate Communications', 'Corporate Comms Manager', 'BU-CORP', 'REG-DE', ALL_BRANDS, 'corporate.comms', 'CC', -900, -1),
  person('STK-005', 'Group Chief Operating Officer', 'Executive', 'BU-CORP', 'REG-DE', ALL_BRANDS, 'group.coo', 'CO', -1000, -6),
  person('STK-006', 'Group Brand Director', 'Brand Manager', 'BU-CORP', 'REG-UK', ALL_BRANDS, 'brand.director', 'BD', -900, -4),
  person('STK-007', 'Head of Campaigns Leisure Hotels', 'Campaign Manager', 'BU-LEI', 'REG-NL', ['BRD-LUM', 'BRD-TDW'], 'campaigns.leisure', 'HL', -800, -1),
  person('STK-008', 'Media Relations Lead', 'PR Manager', 'BU-CORP', 'REG-UK', ALL_BRANDS, 'media.relations', 'MR', -800, -2),
  person('STK-009', 'Head of Internal Communications', 'Internal Comms Manager', 'BU-LEI', 'REG-DE', ALL_BRANDS, 'internal.comms', 'IC', -800, -2),
  person('STK-010', 'Account Director Northlight Travel Creative', 'Agency User', 'BU-LEI', 'REG-NL', ['BRD-LUM', 'BRD-TDW'], 'account.director', 'AD', -400, -9, 'AGY-001'),
  person('STK-011', 'Marketing Technology Lead', 'Platform Admin', 'BU-CORP', 'REG-DE', ALL_BRANDS, 'martech.lead', 'MT', -1000, -12),
];

/** Invented agencies, fictional. */
export const agencies: Agency[] = [
  {
    id: 'AGY-001',
    name: 'Northlight Travel Creative',
    capabilities: ['social', 'creator-partnerships', 'travel-content', 'paid-media'],
    regionIds: ['REG-DE', 'REG-NL', 'REG-ES'],
    createdAt: at(-420, '09:00'),
    updatedAt: at(-30, '11:00'),
  },
  {
    id: 'AGY-002',
    name: 'Alpine Meetings Media',
    capabilities: ['b2b-events', 'meetings-industry-pr', 'account-based-marketing'],
    regionIds: ['REG-CH', 'REG-UK', 'REG-DE'],
    createdAt: at(-380, '09:00'),
    updatedAt: at(-21, '13:40'),
  },
];

/* ------------------------------------------------------------------ */
/* 3. Channels (shared definitions, pack-owned operators)              */
/* ------------------------------------------------------------------ */

export const channels = sharedChannels(
  {
    [CHANNEL_IDS.email]: 'STK-002',
    [CHANNEL_IDS.social]: 'STK-007',
    [CHANNEL_IDS.web]: 'STK-002',
    [CHANNEL_IDS.press]: 'STK-008',
    [CHANNEL_IDS.intranet]: 'STK-009',
    [CHANNEL_IDS.event]: 'STK-006',
  },
  ALL_REGIONS,
);

export const channelConstraints = [...sharedChannelConstraints];

/* ------------------------------------------------------------------ */
/* 4. Policies — the brand and governance rulebook                     */
/*                                                                     */
/* Grounded in the data set's Legal tab: the claim reviews (CLM-),     */
/* the vendor contract gaps (GAP-), the consent regimes by market and  */
/* the open guest complaints.                                          */
/* ------------------------------------------------------------------ */

export const policies: Policy[] = [
  {
    id: 'POL-001',
    name: 'Rate and price claims',
    policyKind: 'legal',
    ruleText:
      'A "best rate", "lowest price" or "cheaper than booking sites" claim ships only where revenue management has verified rate parity across Stellar Booking Hub, Wayfinder Travel and Meridian GDS Connect for the stay dates advertised, on the day of publication. A price always names the room type, the property, the dates and whether breakfast and local taxes are included. When parity is in doubt the claim is withdrawn, not footnoted.',
    enforcement: 'block',
    createdAt: at(-700, '09:00'),
    updatedAt: at(-4, '10:40'),
  },
  {
    id: 'POL-002',
    name: 'Environmental and sustainability claims',
    policyKind: 'legal',
    ruleText:
      '"Carbon-neutral", "climate-positive", "green" and similar claims ship only with substantiation Legal has reviewed and approved for the exact wording, property and period. An unsubstantiated environmental claim is withdrawn from every channel, including booking pages and partner listings, the day it is rejected (claim review CLM-2026-002).',
    enforcement: 'block',
    createdAt: at(-700, '09:10'),
    updatedAt: on('2026-09-28', '17:00'),
  },
  {
    id: 'POL-003',
    name: 'Food, beverage and allergen claims',
    policyKind: 'regulatory',
    ruleText:
      '"Organic", "locally sourced" and similar food claims need the supplier certificate on file before publication (claim reviews CLM-2026-003 and CLM-2026-004). Every printed or digital menu, including banquet and gala menus, carries allergen information or a clear route to it at the point of service.',
    enforcement: 'block',
    createdAt: at(-700, '09:20'),
    updatedAt: on('2026-10-24', '12:00'),
  },
  {
    id: 'POL-004',
    name: 'Package inclusions',
    policyKind: 'legal',
    ruleText:
      'A stay package states everything it includes, the opening hours of any included facility, age limits and booking conditions on the same surface as the price. "Included" without hours or limits is incomplete (claim review CLM-2026-001: add opening hours and the age limit).',
    enforcement: 'block',
    createdAt: at(-600, '09:30'),
    updatedAt: on('2026-10-12', '15:00'),
  },
  {
    id: 'POL-005',
    name: 'Consent, suppression and marketing e-mail',
    policyKind: 'legal',
    ruleText:
      'Marketing e-mail goes only to people who opted in: GDPR in Germany, Spain and the Netherlands, UK GDPR and PECR in the United Kingdom, the Swiss FADP in Switzerland. A booking confirmation is not marketing consent. Suppression is resolved at send time. Swiss sends wait for Legal to confirm the Swiss consent row, which is under legal review.',
    enforcement: 'block',
    createdAt: at(-700, '09:40'),
    updatedAt: at(-20, '09:00'),
  },
  {
    id: 'POL-006',
    name: 'Guest data and processors',
    policyKind: 'legal',
    ruleText:
      'Guest booking data may be used for a personalised send only where every processor in the path has a signed data processing addendum. While the booking-software contract has no signed addendum (vendor contract gap GAP-01, matter LG-0040, due 2026-11-30), sends built on booking history are held.',
    enforcement: 'block',
    createdAt: at(-300, '09:50'),
    updatedAt: at(-6, '16:00'),
  },
  {
    id: 'POL-007',
    name: 'Accessibility of guest-facing content',
    policyKind: 'accessibility',
    ruleText:
      'Every meaningful image carries alt text describing what it shows; every video carries captions; every property page states step-free access, accessible rooms and hearing support in plain words rather than icons alone.',
    enforcement: 'warn',
    createdAt: at(-700, '10:00'),
    updatedAt: at(-60, '09:00'),
  },
  {
    id: 'POL-008',
    name: 'Guest photography and reviews',
    policyKind: 'brand',
    ruleText:
      'Guest photographs and quotes appear only with written permission on file and inside the permission window. A review score is quoted with its source and date. When a permission lapses the image comes down the same day.',
    enforcement: 'block',
    createdAt: at(-700, '10:10'),
    updatedAt: at(-6, '00:10'),
  },
  {
    id: 'POL-009',
    name: 'Trademark use',
    policyKind: 'brand',
    ruleText:
      'The Lumen, Tidewater, Aster, Meridian and Harbourline marks are used only in their registered form and only in jurisdictions where the registration is active. Where a registration is in renewal (Tidewater, Spain, TM-002, due 2026-12-15) new artwork waits for the renewal to be filed.',
    enforcement: 'warn',
    createdAt: at(-500, '10:20'),
    updatedAt: at(-30, '10:00'),
  },
  {
    id: 'POL-010',
    name: 'Corporate rate terms',
    policyKind: 'legal',
    ruleText:
      'A corporate rate is quoted with its basis (per night or per month), the apartment type, the minimum stay and the cancellation terms, and only to the account it was agreed with. A rate still at concept stage is never shown as available.',
    enforcement: 'block',
    createdAt: at(-400, '10:30'),
    updatedAt: at(-21, '10:30'),
  },
  {
    id: 'POL-011',
    name: 'Venue capacity and inclusions',
    policyKind: 'brand',
    ruleText:
      'Capacity and inclusion figures for Meridian venues match the venue fact sheet exactly: Meridian Zurich Conference Centre has 180 rooms and 14 meeting rooms. A day rate states what the day includes and is quoted in CHF with the EUR figure at the stated FX date.',
    enforcement: 'warn',
    createdAt: at(-400, '10:40'),
    updatedAt: at(-40, '10:40'),
  },
];

/* ------------------------------------------------------------------ */
/* 5. Jurisdictions, legal clauses, glossary                           */
/*                                                                     */
/* The consent regimes are the Master Data tab's. UK and CH carry      */
/* their own codes (added to `JurisdictionCode` for this pack).        */
/* ------------------------------------------------------------------ */

export const jurisdictions: Jurisdiction[] = [
  {
    id: 'JUR-001',
    code: 'GLOBAL',
    name: 'Group baseline',
    regionIds: [...ALL_REGIONS],
    notes:
      'The floor every surface meets in all five markets: prices name the room, property and dates; package inclusions carry hours and limits; marketing e-mail is opt-in everywhere.',
    createdAt: at(-700, '09:00'),
    updatedAt: at(-20, '09:00'),
  },
  {
    id: 'JUR-002',
    code: 'EU',
    name: 'European Union (GDPR)',
    regionIds: ['REG-DE', 'REG-ES', 'REG-NL'],
    notes: 'GDPR; opt-in for marketing e-mail. Germany, Spain and the Netherlands. Price indications include VAT.',
    createdAt: at(-700, '09:05'),
    updatedAt: at(-60, '09:05'),
  },
  {
    id: 'JUR-003',
    code: 'UK',
    name: 'United Kingdom (UK GDPR and PECR)',
    regionIds: ['REG-UK'],
    notes: 'UK GDPR and PECR; opt-in for marketing e-mail. Green claims are read against the CMA Green Claims Code.',
    createdAt: at(-700, '09:10'),
    updatedAt: at(-60, '09:10'),
  },
  {
    id: 'JUR-004',
    code: 'CH',
    name: 'Switzerland (Swiss FADP)',
    regionIds: ['REG-CH'],
    notes:
      'Swiss FADP; opt-in for marketing e-mail. Legal review open: the data set lists the Swiss consent row as needing legal confirmation (open item 2), so Swiss marketing sends wait for it.',
    createdAt: at(-700, '09:15'),
    updatedAt: at(-20, '09:15'),
  },
];

const clause = (
  id: string,
  kind: LegalClause['kind'],
  jurisdictionId: string,
  locale: string,
  channelKinds: LegalClause['channelKinds'],
  text: string,
  version: number,
  effective: number,
  supersedesId?: string,
): LegalClause => ({
  id,
  kind,
  jurisdictionId,
  locale,
  channelKinds,
  text,
  version,
  effectiveFrom: d(effective),
  ...(supersedesId ? { supersedesId } : {}),
  createdAt: at(effective - 5, '09:00'),
  updatedAt: at(effective, '09:00'),
});

/**
 * Clause library. LGL-003 supersedes LGL-002 after the rate parity breach: the earlier
 * best-rate wording promised the lowest rate anywhere, the new one promises the best
 * available direct rate and a match if a lower one is found.
 */
export const legalClauses: LegalClause[] = [
  clause('LGL-001', 'disclaimer', 'JUR-001', 'en-GB', ['web', 'email', 'social'], 'Prices are per room per night for the room type, property and dates shown, including VAT and excluding local tourist tax where it applies. Subject to availability.', 2, -300),
  clause('LGL-002', 'disclaimer', 'JUR-001', 'en-GB', ['web', 'email', 'social'], 'Book direct and you always get our lowest rate, guaranteed.', 1, -260),
  clause('LGL-003', 'disclaimer', 'JUR-001', 'en-GB', ['web', 'email', 'social'], 'Book direct for our best available rate on the dates shown. If you find the same room for the same dates at a lower rate on another site within 24 hours of booking, we will match it.', 2, -3, 'LGL-002'),
  clause('LGL-004', 'regulatory', 'JUR-002', 'de-DE', ['web', 'email', 'social'], 'Alle Preise pro Zimmer und Nacht für die genannte Zimmerkategorie, das genannte Hotel und den genannten Zeitraum, inklusive Mehrwertsteuer, zuzüglich örtlicher Abgaben, sofern diese anfallen.', 1, -280),
  clause('LGL-005', 'regulatory', 'JUR-002', 'es-ES', ['web', 'email', 'social'], 'Precios por habitación y noche para el tipo de habitación, el hotel y las fechas indicados, IVA incluido y tasa turística local no incluida cuando corresponda.', 1, -280),
  clause('LGL-006', 'regulatory', 'JUR-002', 'nl-NL', ['web', 'email'], 'Prijzen per kamer per nacht voor het genoemde kamertype, hotel en de genoemde data, inclusief btw en exclusief toeristenbelasting waar die van toepassing is.', 1, -280),
  clause('LGL-007', 'regulatory', 'JUR-003', 'en-GB', ['email'], 'You are receiving this e-mail because you asked to hear from us. You can unsubscribe at any time using the link below; we will stop within 48 hours.', 1, -400),
  clause('LGL-008', 'regulatory', 'JUR-004', 'de-CH', ['email', 'web'], 'Sie erhalten diese E-Mail, weil Sie dem Empfang von Marketing-Nachrichten zugestimmt haben. Abmeldung jederzeit über den Link unten. Hinweis: Diese Formulierung wird derzeit rechtlich geprüft.', 1, -20),
  clause('LGL-009', 'trademark', 'JUR-001', 'en-GB', ['web', 'press', 'social', 'email', 'event'], 'Harbourline, Lumen, Tidewater, Aster and Meridian are trademarks of Harbourline Hospitality Group SE. Other names are the property of their owners and are used for identification only.', 1, -600),
  clause('LGL-010', 'trademark', 'JUR-002', 'es-ES', ['web', 'press', 'social'], 'Tidewater es una marca de Harbourline Hospitality Group SE.', 1, -600),
  clause('LGL-011', 'disclaimer', 'JUR-001', 'en-GB', ['web', 'email', 'social'], 'The thermal spa circuit is included in the three-night spa package. Opening hours and the minimum age are shown on the package page and at reception.', 1, -24),
  clause('LGL-012', 'disclaimer', 'JUR-004', 'de-CH', ['event', 'web'], 'Informationen zu Allergenen erhalten Sie auf jeder Menükarte und bei unserem Service-Team.', 1, -13),
  clause('LGL-013', 'regulatory', 'JUR-001', 'en-GB', ['web', 'email', 'social', 'press'], 'Where an AI system drafted or materially edited this material, a member of staff reviewed it before publication.', 1, -120),
  clause('LGL-014', 'disclaimer', 'JUR-003', 'en-GB', ['web', 'email'], 'Corporate rates apply to the contracted account only, per apartment per month or per night as stated, with a minimum stay and cancellation terms set out in the account agreement.', 1, -200),
];

const term = (
  id: string,
  t: string,
  approved: string,
  avoid: string[],
  locale: string,
  created: number,
): GlossaryTerm => ({ id, term: t, approved, avoid, locale, createdAt: at(created, '09:00'), updatedAt: at(created, '09:00') });

/** Controlled lexicon, in the five markets' languages. */
export const glossaryTerms: GlossaryTerm[] = [
  term('GLS-001', 'best rate', 'best available direct rate on the dates shown', ['lowest price guaranteed', 'cheapest anywhere', 'always cheaper than booking sites'], 'en-GB', -3),
  term('GLS-002', 'carbon-neutral', 'say what was measured and reduced, with the period', ['carbon-neutral stays', 'climate-positive', 'zero-impact hotel'], 'en-GB', -39),
  term('GLS-003', 'spa package', 'three-night spa package (thermal circuit included; hours and minimum age stated)', ['unlimited spa', 'spa included (without hours)'], 'en-GB', -25),
  term('GLS-004', 'serviced apartment', 'serviced apartment', ['aparthotel room', 'flat'], 'en-GB', -500),
  term('GLS-005', 'meeting room day rate', 'meeting room day rate', ['day delegate rate (unless per delegate)', 'all-inclusive day'], 'en-GB', -400),
  term('GLS-006', 'organic', 'organic (supplier certificate on file)', ['organic (without certificate)', 'all-natural'], 'en-GB', -7),
  term('GLS-007', 'Bestpreis', 'bester verfügbarer Direktpreis', ['Tiefstpreisgarantie', 'immer günstiger als Buchungsportale'], 'de-DE', -3),
  term('GLS-008', 'klimaneutral', 'nur mit geprüftem Nachweis und Zeitraum', ['klimaneutrale Übernachtung', 'CO2-frei'], 'de-DE', -39),
  term('GLS-009', 'paquete spa', 'paquete spa de tres noches (circuito termal incluido, con horario y edad mínima)', ['spa ilimitado', 'spa incluido sin horario'], 'es-ES', -25),
  term('GLS-010', 'beste prijs', 'beste beschikbare directe prijs', ['laagste prijs gegarandeerd', 'altijd goedkoper dan boekingssites'], 'nl-NL', -3),
  term('GLS-011', 'Tagespauschale', 'Tagesmiete Seminarraum', ['All-inclusive-Tag'], 'de-CH', -400),
  term('GLS-012', 'Allergene', 'Allergeninformationen auf jeder Menükarte', ['allergenfrei (ohne Prüfung)'], 'de-CH', -13),
];

/* ------------------------------------------------------------------ */
/* 6. Audiences, segments and personas                                 */
/*                                                                     */
/* Populations, cohorts and consent shares are invented: the data set  */
/* states consent regimes, not consent figures. The employee segment   */
/* is the data set's headcount at 31 October 2026 (3,912).             */
/* ------------------------------------------------------------------ */

const segment = (id: string, name: string, criteria: string, population: number, created: number, updated: number): Segment => ({
  id,
  name,
  criteria,
  population,
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '07:30'),
});

export const segments: Segment[] = [
  segment('SEG-001', 'Lumen loyalty members, city breaks (DE, NL)', 'brand = Lumen AND loyalty.member = true AND market IN (DE, NL) AND marketing.optIn = true', 214000, -500, -3),
  segment('SEG-002', 'Lumen business travellers', 'brand = Lumen AND stay.purpose = business AND stays.last12m >= 2', 61000, -500, -3),
  segment('SEG-003', 'Tidewater past guests, Malaga Bay', 'property = PL-TDW-MAL AND stays.last24m >= 1 AND marketing.optIn = true', 88000, -500, -5),
  segment('SEG-004', 'Families and households, coastal stays', 'brand = Tidewater AND party.children >= 1', 37500, -500, -5),
  segment('SEG-005', 'Corporate travel buyers (accounts)', 'account.type = corporate AND contact.role IN (travel-buyer, procurement) AND market IN (DE, NL, UK, CH)', 2600, -500, -9),
  segment('SEG-006', 'Long-stay residents, Aster London Court', 'property = PL-ASR-LON AND stay.nights >= 28', 4100, -500, -9),
  segment('SEG-007', 'Meeting planners and event champions', 'contact.role IN (event-planner, office-manager, ea) AND market IN (CH, DE, UK)', 5300, -500, -12),
  segment('SEG-008', 'Conference delegates, Meridian Zurich', 'property = PL-MRD-ZRH AND attendee = true AND stays.last12m >= 1', 19800, -400, -12),
  segment('SEG-009', 'Travel and meetings-industry press', 'contact.type = media AND beat IN (travel, hotels, meetings-industry)', 640, -500, -30),
  segment('SEG-010', 'Harbourline employees (3,912 at 31 October 2026)', 'employee = true', 3912, -500, -6),
];

const audience = (id: string, name: string, kind: Audience['audienceKind'], segmentIds: string[], regionIds: string[], created: number, updated: number): Audience => ({
  id,
  name,
  audienceKind: kind,
  segmentIds,
  regionIds,
  createdAt: at(created, '10:00'),
  updatedAt: at(updated, '08:00'),
});

export const audiences: Audience[] = [
  audience('AUD-001', 'Leisure guests, city breaks', 'customer', ['SEG-001', 'SEG-002'], ['REG-DE', 'REG-NL', 'REG-UK'], -500, -3),
  audience('AUD-002', 'Coastal resort guests and families', 'customer', ['SEG-003', 'SEG-004'], ['REG-ES', 'REG-UK', 'REG-DE', 'REG-NL'], -500, -5),
  audience('AUD-003', 'Corporate travel buyers', 'customer', ['SEG-005'], ['REG-UK', 'REG-DE', 'REG-NL', 'REG-CH'], -500, -9),
  audience('AUD-004', 'Long-stay residents', 'customer', ['SEG-006'], ['REG-UK'], -500, -9),
  audience('AUD-005', 'Event planners and champions', 'customer', ['SEG-007'], ['REG-CH', 'REG-DE', 'REG-UK'], -500, -12),
  audience('AUD-006', 'Conference delegates', 'customer', ['SEG-008'], ['REG-CH'], -400, -12),
  audience('AUD-007', 'Travel and meetings press', 'press', ['SEG-009'], [...ALL_REGIONS], -500, -30),
  audience('AUD-008', 'Harbourline employees', 'employee', ['SEG-010'], [...ALL_REGIONS], -500, -6),
];

/**
 * The data set's five personas (Marketing Tool Demo, SC-06), defined once and reused by
 * several brands: PER-001 is PS-B2C-01, PER-002 PS-B2C-02, PER-003 PS-B2B-01, PER-004
 * PS-B2B-02 and PER-005 PS-B2B-03. Names and role types are the data set's; the
 * profile text, cohort sizes and consent shares are invented.
 */
export const customerPersonas: CustomerPersona[] = [
  {
    id: 'PER-001',
    name: 'Leisure shopper',
    audienceId: 'AUD-001',
    demographics: 'Couples and solo travellers, 25–55, booking city breaks and coastal stays for Lumen Hotels and Tidewater Resorts',
    behavioral:
      'Compares the direct rate with Stellar Booking Hub and Wayfinder Travel before booking, reads recent guest reviews, and books on a phone. Leaves the moment a rate on a partner site looks lower.',
    transactional: 'Two to three short stays a year; books 2–6 weeks ahead; adds breakfast when it is offered at booking.',
    needs: [
      'A direct rate that is genuinely the best available on the dates searched',
      'Clear inclusions: breakfast, late check-out, cancellation',
      'Real photos of the room type being booked',
      'A booking flow that finishes in two taps',
    ],
    preferredChannelKinds: ['email', 'social', 'web'],
    cohortSize: 214000,
    consentedPct: 64,
    dataReadiness: 78,
    confidence: 0.82,
    version: 3,
    lastRefreshedAt: at(-3, '07:30'),
    driftSignal:
      'Partner-site rate checks before booking have risen for this cohort since the October rate mismatch reports: the persona is shopping on price parity, not loyalty.',
    journeyStages: ['understand', 'activate', 'measure'],
    createdAt: at(-500, '11:00'),
    updatedAt: at(-3, '07:30'),
  },
  {
    id: 'PER-002',
    name: 'Household member',
    audienceId: 'AUD-002',
    demographics: 'Families and households, 30–50, travelling with children or relatives; used by Lumen, Tidewater and Aster',
    behavioral:
      'Plans around school holidays, reads the package terms closely and asks what is included before booking. Sensitive to noise and to anything that was not explained at booking.',
    transactional: 'One long coastal stay and one city break a year; books a package rather than a room; early booking when there is a reason to.',
    needs: [
      'Package terms that state hours and age limits',
      'Family rooms and quiet rooms identified clearly',
      'Early booking offers with plain conditions',
      'Allergen and dietary information before arrival',
    ],
    preferredChannelKinds: ['email', 'web', 'social'],
    cohortSize: 125500,
    consentedPct: 58,
    dataReadiness: 71,
    confidence: 0.76,
    version: 2,
    lastRefreshedAt: at(-5, '07:30'),
    journeyStages: ['plan', 'activate', 'learn'],
    createdAt: at(-500, '11:05'),
    updatedAt: at(-5, '07:30'),
  },
  {
    id: 'PER-003',
    name: 'Corporate travel buyer',
    audienceId: 'AUD-003',
    demographics: 'Travel managers and procurement leads at corporate accounts in the UK, Germany, the Netherlands and Switzerland; buys for Aster Residences and Meridian Meetings',
    behavioral:
      'Buys on rate basis, duty of care and invoice accuracy. Brings procurement and legal in early, and asks who processes traveller data before anything else.',
    transactional: 'Annual account agreements with monthly or nightly rates; renews on service record and invoice accuracy.',
    needs: [
      'A corporate rate stated per night or per month with its terms',
      'Signed data processing terms for traveller data',
      'Accurate invoices that match the agreed rate',
      'Long-stay apartments with workspace',
    ],
    preferredChannelKinds: ['email', 'event', 'web'],
    cohortSize: 2600,
    consentedPct: 81,
    dataReadiness: 69,
    confidence: 0.74,
    version: 2,
    lastRefreshedAt: at(-9, '07:30'),
    journeyStages: ['understand', 'comply', 'activate'],
    createdAt: at(-500, '11:10'),
    updatedAt: at(-9, '07:30'),
  },
  {
    id: 'PER-004',
    name: 'Event champion',
    audienceId: 'AUD-005',
    demographics: 'Event planners and office managers who champion a venue inside a buying committee; Meridian Meetings',
    behavioral:
      'Shortlists on capacity, meeting-room count and food, then sells the venue internally with a quote and a site visit. Remembers every banquet that went wrong.',
    transactional: 'Two to four events a year; books a meeting-day package and a gala dinner; rebooks where the last event went well.',
    needs: [
      'Capacity and room plans that match the fact sheet',
      'A day rate that matches the invoice',
      'Allergen information on every banquet menu',
      'A quick quote and a site visit',
    ],
    preferredChannelKinds: ['email', 'event', 'web'],
    cohortSize: 5300,
    consentedPct: 77,
    dataReadiness: 66,
    confidence: 0.71,
    version: 2,
    lastRefreshedAt: at(-12, '07:30'),
    journeyStages: ['plan', 'create', 'activate'],
    createdAt: at(-500, '11:15'),
    updatedAt: at(-12, '07:30'),
  },
  {
    id: 'PER-005',
    name: 'Conference delegate',
    audienceId: 'AUD-006',
    demographics: 'Delegates attending events at Meridian Zurich Conference Centre; end users of the venue',
    behavioral: 'Does not choose the venue but rates it afterwards; arrives in a wave and judges check-in, food and Wi-Fi.',
    transactional: 'One to three nights per event; occasionally returns as a leisure guest.',
    needs: ['Fast check-in at peak arrival', 'Food with allergen information', 'Quiet rooms near the plenary hall'],
    preferredChannelKinds: ['email', 'event'],
    cohortSize: 19800,
    consentedPct: 44,
    dataReadiness: 52,
    confidence: 0.63,
    version: 1,
    lastRefreshedAt: at(-12, '07:30'),
    journeyStages: ['activate', 'measure'],
    createdAt: at(-400, '11:20'),
    updatedAt: at(-12, '07:30'),
  },
];

const consent = (id: string, segmentId: string, channelKind: ConsentSummary['channelKind'], optedInPct: number, created: number): ConsentSummary => ({
  id,
  segmentId,
  channelKind,
  optedInPct,
  lastRefreshedAt: at(-1, '05:00'),
  createdAt: at(created, '11:00'),
  updatedAt: at(-1, '05:00'),
});

/** Invented shares. All five markets are opt-in for marketing e-mail (Master Data). */
export const consentSummaries: ConsentSummary[] = [
  consent('CNS-001', 'SEG-001', 'email', 66, -500),
  consent('CNS-002', 'SEG-002', 'email', 59, -500),
  consent('CNS-003', 'SEG-003', 'email', 61, -500),
  consent('CNS-004', 'SEG-004', 'social', 48, -500),
  consent('CNS-005', 'SEG-005', 'email', 81, -500),
  consent('CNS-006', 'SEG-007', 'email', 77, -500),
  consent('CNS-007', 'SEG-008', 'email', 44, -400),
  consent('CNS-008', 'SEG-010', 'intranet', 100, -500),
];

const suppression = (
  id: string,
  subjectKey: string,
  reason: SuppressionEntry['reason'],
  offset: number,
  hhmm: string,
  by: string,
  extra: { channelKind?: SuppressionEntry['channelKind']; audienceId?: string } = {},
): SuppressionEntry => ({
  id,
  subjectKey,
  reason,
  ...extra,
  addedAt: at(offset, hhmm),
  addedByStakeholderId: by,
  createdAt: at(offset, hhmm),
  updatedAt: at(offset, hhmm),
});

export const suppressionEntries: SuppressionEntry[] = [
  suppression('SUP-001', 'g***@mailbox-de.example', 'opt-out', -40, '08:10', 'STK-011', { channelKind: 'email' }),
  suppression('SUP-002', 'k***@kanaalpost-nl.example', 'legal-complaint', -15, '16:20', 'STK-003', { audienceId: 'AUD-001' }),
  suppression('SUP-003', 'travel-buyer-0417', 'do-not-contact', -33, '11:40', 'STK-003', { audienceId: 'AUD-003' }),
  suppression('SUP-004', 'p***@correo-es.example', 'bounce', -12, '03:15', 'STK-011', { channelKind: 'email', audienceId: 'AUD-002' }),
  suppression('SUP-005', 'EMP-000104', 'do-not-contact', -23, '09:00', 'STK-009', { audienceId: 'AUD-008' }),
  suppression('SUP-006', 'h***@reisepresse.example', 'opt-out', -8, '10:30', 'STK-008', { channelKind: 'press', audienceId: 'AUD-007' }),
];

/* ------------------------------------------------------------------ */
/* 7. Strategy (S1–S5 as the data set states them), ideas, sizing      */
/* ------------------------------------------------------------------ */

/**
 * The Strategy tab's five initiatives, with metric, target, actual and RAG exactly as
 * stated (YTD to 31 October 2026). S2–S5 are group-wide; an app strategy belongs to one
 * business unit, so each is homed where its largest exposure sits, as noted.
 */
export const strategies: Strategy[] = [
  {
    id: 'STR-001',
    title: 'S1 Grow direct booking share (BR-LUM, BR-TDW)',
    horizon: 'FY2026',
    objectives: [
      'Direct channel share of sell-out stays (RT-DIR): target 38.0%, actual 34.6% YTD, RAG Red',
      'Milestone: booking engine upgrade planned for 2026-06-30 — overdue, not delivered',
      'Open item 14: the target is set for BR-LUM and BR-TDW but the 34.6% actual is the group figure; on the brand basis Lumen is 42.5% and Tidewater 40.0%',
    ],
    kpiIds: ['KPI-001', 'KPI-006'],
    businessUnitId: 'BU-LEI',
    positioning:
      'For city and coastal guests who compare before they book, Harbourline direct is the place where the rate, the inclusions and the room are stated plainly and match what they find anywhere else.',
    valuePropositions: [
      'The best available direct rate on the dates shown, matched if found lower',
      'Loyalty benefits that only direct bookings earn',
      'A booking flow that finishes in two taps',
    ],
    createdAt: at(-310, '09:00'),
    updatedAt: at(-4, '15:30'),
  },
  {
    id: 'STR-002',
    title: 'S2 Reduce trade intensity',
    horizon: 'FY2026',
    objectives: [
      'Trade spend as % of gross sales: target 14.0%, actual 15.2% YTD, RAG Red (lower is better)',
      'Trade spend EUR 51,809k YTD against a trade budget of EUR 47,810k (+8.4%)',
      'Lumen (+28.2%) and Tidewater (+37.2%) trade spend run furthest over budget, which is why Leisure Hotels owns this initiative in the app',
    ],
    kpiIds: ['KPI-003'],
    businessUnitId: 'BU-LEI',
    positioning: 'Every euro of trade spend buys stays we would not otherwise have sold, and the cheapest channel is the one guests choose themselves.',
    valuePropositions: ['Fewer, better-targeted rate promotions', 'Commission spent where it adds stays, not where it replaces direct ones'],
    createdAt: at(-310, '09:10'),
    updatedAt: at(-6, '11:00'),
  },
  {
    id: 'STR-003',
    title: 'S3 Improve guest experience',
    horizon: 'FY2026',
    objectives: [
      'Complaints per 100,000 stays: target 120.0, actual 134.0 YTD, RAG Red (lower is better)',
      'Tidewater (183.0) and Meridian (180.4) run well above Lumen (120.8) and Aster (84.8)',
      'Group rate rose each month: 123.7 in August, 124.7 in September, 130.2 in October',
    ],
    kpiIds: ['KPI-002'],
    businessUnitId: 'BU-CORP',
    positioning: 'Guests come back to the hotel that told them the truth at booking and got the basics right on arrival.',
    valuePropositions: ['Package terms stated before booking', 'Rooms ready at check-in', 'Allergen information on every menu'],
    createdAt: at(-310, '09:20'),
    updatedAt: at(-6, '11:05'),
  },
  {
    id: 'STR-004',
    title: 'S4 Reduce front-of-house attrition',
    horizon: 'FY2026',
    objectives: [
      'Annualised attrition (leavers x 12 / opening headcount): target 18.0%, actual 16.4% YTD, RAG Green (lower is better)',
      'Headcount 3,912 at 31 October 2026; 571 hires and 529 leavers January to October',
      'Leisure Hotels holds the largest front-of-house teams (Tidewater Malaga Bay 401, Lumen Berlin Mitte 262), so it owns this initiative in the app',
    ],
    kpiIds: ['KPI-004'],
    businessUnitId: 'BU-LEI',
    positioning: 'Teams who stay deliver the stays guests come back for.',
    valuePropositions: ['Digital check-in that takes queue pressure off the front desk', 'Training completed on time'],
    createdAt: at(-310, '09:30'),
    updatedAt: at(-6, '11:10'),
  },
  {
    id: 'STR-005',
    title: 'S5 Improve supply reliability',
    horizon: 'FY2026',
    objectives: [
      'On time in full (OTIF), all markets: target 95.0%, actual 94.1% YTD, RAG Amber',
      'Group OTIF fell each month: 94.6% in August, 94.0% in September, 93.4% in October',
      'DC-LON serves the UK and Switzerland at the lowest forecast accuracy (84.2%), so Corporate and Events owns this initiative in the app',
    ],
    kpiIds: ['KPI-005'],
    businessUnitId: 'BU-CORP',
    positioning: 'The breakfast, the linen and the gala dinner arrive when the guest expects them.',
    valuePropositions: ['Kitchens supplied on time', 'A second qualified linen supplier by Q2 2027'],
    createdAt: at(-310, '09:40'),
    updatedAt: at(-6, '11:15'),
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
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '11:00'),
});

/** Invented ideas, in the data set's language and grounded in its open items. */
export const ideas: Idea[] = [
  idea('IDE-001', 'Best rate when you book direct', 'Lead the Lumen direct push with a best-rate promise and loyalty-only benefits, so the direct share gap (34.6% against 38.0%) closes on value rather than discount.', 'workshop', 86, 'Promoted', 'BRD-LUM', 'BU-LEI', 'REG-DE', -160, -130, 'CMP-001'),
  idea('IDE-002', 'Spa package with the hours on the poster', 'Launch the three-night spa package with the thermal circuit hours and the age limit in the headline, so the claim review condition becomes the selling point.', 'field', 82, 'Promoted', 'BRD-TDW', 'BU-LEI', 'REG-ES', -60, -24, 'CMP-003'),
  idea('IDE-003', 'Meeting-day package for planners', 'Sell the Zurich meeting-day rate as a package planners can quote internally in one line, with capacity taken from the venue fact sheet.', 'customer-feedback', 78, 'Promoted', 'BRD-MRD', 'BU-CORP', 'REG-CH', -120, -100, 'CMP-005'),
  idea('IDE-004', 'Book in two taps', 'Push the Harbourline app as the fastest way to book direct, timed to the booking engine upgrade.', 'workshop', 74, 'Promoted', 'BRD-LUM', 'BU-LEI', 'REG-NL', -170, -152, 'CMP-002'),
  idea('IDE-005', 'Rate parity check before every rate claim', 'A daily parity check across Stellar Booking Hub, Wayfinder Travel and Meridian GDS Connect that any rate claim must pass before it ships.', 'ai-suggested', 88, 'Approved', 'BRD-LUM', 'BU-LEI', 'REG-DE', -3, -2),
  idea('IDE-006', 'Digital check-in as a guest promise', 'Turn the Lumen Berlin Mitte pilot result (median arrival-to-key time 9.4 to 5.8 minutes across 412 arrivals) into a guest-facing promise once the rollout is complete.', 'field', 71, 'Approved', 'BRD-LUM', 'BU-LEI', 'REG-DE', -20, -10),
  idea('IDE-007', 'Allergen card on every banquet table', 'After the Zurich gala dinner case, put a printed allergen card on every banquet table and in every event proposal.', 'customer-feedback', 80, 'Scored', 'BRD-MRD', 'BU-CORP', 'REG-CH', -18, -12),
  idea('IDE-008', 'Quiet-room promise for city stays', 'Noise is 16.7% of complaints: flag quiet rooms at booking and let guests choose them.', 'ai-suggested', 66, 'Scored', 'BRD-LUM', 'BU-LEI', 'REG-NL', -30, -14),
  idea('IDE-009', 'Corporate monthly rate for project teams', 'A monthly rate for project teams at Aster London Court, sold to travel buyers as a single line item.', 'field', 62, 'Scored', 'BRD-ASR', 'BU-CORP', 'REG-UK', -45, -21),
  idea('IDE-010', 'Carbon-neutral city breaks', 'Market Lumen city breaks as carbon-neutral stays.', 'workshop', 34, 'Parked', 'BRD-LUM', 'BU-LEI', 'REG-DE', -120, -39),
  idea('IDE-011', 'Wayfinder exclusive coastal deal', 'A Tidewater rate exclusive to Wayfinder Travel for the winter season.', 'field', 41, 'Draft', 'BRD-TDW', 'BU-LEI', 'REG-UK', -9, -9),
  idea('IDE-012', 'Conscious city breaks', 'A sustainability-led city-break offer for Lumen, using the carbon-neutral wording later rejected in claim review CLM-2026-002.', 'workshop', 52, 'Archived', 'BRD-LUM', 'BU-LEI', 'REG-NL', -110, -31, 'CMP-010'),
];

const SIZING_CAVEAT =
  'Illustrative placeholder — internal model, not a licensed market estimate. Verify against a licensed source before any client-facing use.';

/**
 * Invented sizings. The only market figures the data set gives are room-night shares by
 * market (Strategy tab), which are quoted in the assumptions; TAM, SAM and SOM are not
 * stated anywhere in it.
 */
export const marketSizings: MarketSizing[] = [
  {
    id: 'MSZ-001',
    businessUnitId: 'BU-LEI',
    tam: 9400000000,
    sam: 2100000000,
    som: 276000000,
    currency: 'EUR',
    methodology:
      'Top-down from city-hotel and coastal-resort room revenue in Germany, the Netherlands and Spain, narrowed to the segments Lumen and Tidewater serve. SOM is Leisure Hotels\' share of the FY2026 gross sales forecast of EUR 412,300k, pro rata to YTD gross sales (EUR 228,400k of 340,850k).',
    assumptions: [
      SIZING_CAVEAT,
      'Room-night share YTD 2026 (Strategy tab, synthetic panel): DE 4.0%, NL 3.0%, ES 2.2%',
      'Coastal demand is capacity-constrained in peak months at Tidewater Malaga Bay (320 rooms)',
    ],
    sourceLabel: `Internal model, refreshed ${d(-6)} — ${SIZING_CAVEAT}`,
    confidence: 0.52,
    createdAt: at(-300, '11:00'),
    updatedAt: at(-6, '11:00'),
  },
  {
    id: 'MSZ-002',
    businessUnitId: 'BU-CORP',
    tam: 3800000000,
    sam: 640000000,
    som: 136000000,
    currency: 'EUR',
    methodology:
      'Bottom-up from serviced-apartment and conference-venue spend in London and Zurich, discounted for the corporate accounts Aster and Meridian can reach directly. SOM is Corporate and Events\' share of the FY2026 forecast, pro rata to YTD gross sales (EUR 112,450k of 340,850k).',
    assumptions: [
      SIZING_CAVEAT,
      'Room-night share YTD 2026 (Strategy tab, synthetic panel): UK 1.6%, CH 0.9%',
      'Corporate events demand is growing while the sales cycle stays long (portfolio role: Build)',
    ],
    sourceLabel: `Internal model, refreshed ${d(-6)} — ${SIZING_CAVEAT}`,
    confidence: 0.48,
    createdAt: at(-300, '11:10'),
    updatedAt: at(-6, '11:10'),
  },
];

export const messagingHouses: MessagingHouse[] = [
  {
    id: 'MSH-001',
    strategyId: 'STR-001',
    primaryMessage: 'Book with us directly: the best available rate on your dates, and the benefits only direct guests get.',
    pillars: [
      { title: 'Best available direct rate', proofPoints: ['Daily parity check across partner sites before any rate claim ships', 'Rate match within 24 hours of booking (LGL-003)'] },
      { title: 'Direct-only benefits', proofPoints: ['Loyalty points and late check-out on direct bookings', 'Breakfast add-on at EUR 19.50 per guest per day at Lumen (SKU-LUM-BRK)'] },
      { title: 'Faster booking', proofPoints: ['Two-tap booking in the Harbourline app', 'Digital check-in piloted at Lumen Berlin Mitte: median arrival-to-key 5.8 minutes'] },
    ],
    objections: [
      { objection: 'I saw it cheaper on a booking site.', response: 'Tell us within 24 hours of booking and we match it; we check parity daily so it should not happen.' },
      { objection: 'Booking sites have better reviews.', response: 'Our pages quote review scores with their source and date, the same scores you see elsewhere.' },
    ],
    createdAt: at(-150, '10:00'),
    updatedAt: at(-3, '10:00'),
  },
  {
    id: 'MSH-002',
    strategyId: 'STR-003',
    primaryMessage: 'What we tell you at booking is what you get on arrival.',
    pillars: [
      { title: 'Packages stated in full', proofPoints: ['Spa package pages show the thermal circuit hours and the minimum age', 'Inclusions on the same surface as the price'] },
      { title: 'Food you can trust', proofPoints: ['Allergen information on every menu, including banquets', 'Organic and local claims only with a supplier certificate'] },
    ],
    objections: [{ objection: 'Complaints are rising at your resorts.', response: 'They are, in October at Tidewater; the package terms that caused most of them are being rewritten before the spa launch.' }],
    createdAt: at(-120, '10:00'),
    updatedAt: at(-12, '10:00'),
  },
];

/* ------------------------------------------------------------------ */
/* 8. Campaigns                                                        */
/*                                                                     */
/* Invented marketing campaigns, built on the data set's facts. Where  */
/* a campaign carries one of the data set's trade promotions           */
/* (PR-2026-xx), the promotion's rate funding stays in Sales &         */
/* Commercial; the campaign budget here is the media around it.        */
/* Budgets are invented: the data set has no marketing budget line.    */
/* ------------------------------------------------------------------ */

const campaign = (
  id: string,
  name: string,
  campaignType: Campaign['campaignType'],
  status: Campaign['status'],
  classification: Campaign['classification'],
  brandId: string,
  businessUnitId: string,
  regionIds: string[],
  budgetAllocation: number,
  ownerStakeholderId: string,
  start: number,
  end: number,
  kpiIds: string[],
  created: number,
  updated: number,
  extra: { strategyId?: string; ideaId?: string } = {},
): Campaign => ({
  id,
  name,
  campaignType,
  status,
  classification,
  ...extra,
  brandId,
  businessUnitId,
  regionIds,
  budgetAllocation,
  ownerStakeholderId,
  startDate: d(start),
  endDate: d(end),
  kpiIds,
  workflowId: 'WF-002',
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '16:00'),
});

export const campaigns: Campaign[] = [
  // Paused by CRI-002: its core claim is that the direct rate is always the best.
  campaign('CMP-001', 'Lumen Book Direct: Best Rate Promise', 'always-on', 'Paused', 'Public', 'BRD-LUM', 'BU-LEI', ['REG-DE', 'REG-NL'], 780000, 'STK-007', -128, 55, ['KPI-001', 'KPI-011'], -160, -4, { strategyId: 'STR-001', ideaId: 'IDE-001' }),
  // The booking engine upgrade it was timed to is overdue (planned 2026-06-30).
  campaign('CMP-002', 'Harbourline App: Book in Two Taps', 'always-on', 'Live', 'Public', 'BRD-LUM', 'BU-LEI', ['REG-DE', 'REG-NL', 'REG-ES', 'REG-UK', 'REG-CH'], 640000, 'STK-007', -150, 85, ['KPI-006'], -170, -2, { strategyId: 'STR-001', ideaId: 'IDE-004' }),
  // PD-TDW-PKG-SPA is in pilot; its G4 launch gate is 2026-12.
  campaign('CMP-003', 'Tidewater Spa Three-Night Package Launch', 'product-launch', 'In Approval', 'Confidential', 'BRD-TDW', 'BU-LEI', ['REG-ES', 'REG-UK', 'REG-DE'], 520000, 'STK-007', 25, 145, ['KPI-007'], -60, -2, { strategyId: 'STR-003', ideaId: 'IDE-002' }),
  campaign('CMP-004', 'Tidewater Early Booking 2027', 'seasonal', 'Live', 'Public', 'BRD-TDW', 'BU-LEI', ['REG-ES', 'REG-UK', 'REG-DE', 'REG-NL'], 460000, 'STK-007', -37, 84, [], -60, -4, { strategyId: 'STR-001' }),
  campaign('CMP-005', 'Meridian Zurich Meeting-Day Package', 'product-launch', 'Live', 'Public', 'BRD-MRD', 'BU-CORP', ['REG-CH', 'REG-DE', 'REG-UK'], 380000, 'STK-006', -98, 116, ['KPI-009'], -120, -3, { strategyId: 'STR-003', ideaId: 'IDE-003' }),
  campaign('CMP-006', 'Aster Residences Corporate Long-Stay Programme', 'always-on', 'Live', 'Public', 'BRD-ASR', 'BU-CORP', ['REG-UK'], 290000, 'STK-006', -200, 55, [], -210, -6, { strategyId: 'STR-002' }),
  // Product launch with no product link on purpose: PD-ASR-CORP-RATE is at concept (SC-03 gate).
  campaign('CMP-007', 'Aster Corporate Monthly Rate', 'product-launch', 'Draft', 'Internal', 'BRD-ASR', 'BU-CORP', ['REG-UK'], 150000, 'STK-006', 86, 240, ['KPI-008'], -21, -9, { strategyId: 'STR-002' }),
  campaign('CMP-008', 'Lumen Business Room Refresh', 'product-launch', 'Planned', 'Internal', 'BRD-LUM', 'BU-LEI', ['REG-NL', 'REG-DE'], 240000, 'STK-007', 40, 180, [], -50, -12, { strategyId: 'STR-003' }),
  campaign('CMP-009', 'Digital Check-in Rollout (internal)', 'internal', 'Approved', 'Internal', 'BRD-LUM', 'BU-LEI', ['REG-DE', 'REG-NL', 'REG-ES'], 90000, 'STK-009', 10, 120, [], -20, -6, { strategyId: 'STR-004' }),
  // Cancelled after claim review CLM-2026-002 rejected "carbon-neutral stays" (2026-09-28).
  campaign('CMP-010', 'Lumen Conscious City Breaks', 'seasonal', 'Cancelled', 'Public', 'BRD-LUM', 'BU-LEI', ['REG-DE', 'REG-NL'], 300000, 'STK-007', -75, -31, [], -110, -31, { ideaId: 'IDE-012' }),
  // Carries trade promotion PR-2026-07 (Lumen autumn breakfast, RT-DIR).
  campaign('CMP-011', 'Lumen Autumn Breakfast Offer', 'seasonal', 'Completed', 'Public', 'BRD-LUM', 'BU-LEI', ['REG-DE', 'REG-NL'], 260000, 'STK-007', -66, -6, ['KPI-010', 'KPI-012'], -90, -5, { strategyId: 'STR-001' }),
  // Carried trade promotion PR-2026-01 (Spring direct offer, RT-DIR).
  campaign('CMP-012', 'Lumen Spring Direct Offer', 'seasonal', 'Archived', 'Public', 'BRD-LUM', 'BU-LEI', ['REG-DE', 'REG-NL'], 310000, 'STK-007', -249, -159, [], -280, -140, { strategyId: 'STR-001' }),
];

/** `[id, name, campaignId, channelId, start, end, status, spend, owner, agencyId?]` */
const ACTIVITY_ROWS: readonly [string, string, string, string, number, number, CampaignActivityStatus, number, string, string?][] = [
  // CMP-001 — frozen by CRI-002; the page stays up with the corrected wording.
  ['ACT-001', 'Best-rate promise e-mail to Lumen loyalty members', 'CMP-001', 'CHN-001', -128, 55, 'Blocked', 180000, 'STK-002'],
  ['ACT-002', 'Book-direct paid social (DE, NL)', 'CMP-001', 'CHN-002', -100, 55, 'Blocked', 320000, 'STK-007', 'AGY-001'],
  ['ACT-003', 'Best-rate guarantee landing page', 'CMP-001', 'CHN-003', -128, 55, 'In Progress', 230000, 'STK-002'],
  // CMP-002 — ACT-005 waits on the overdue booking engine upgrade.
  ['ACT-004', 'App booking push, paid social', 'CMP-002', 'CHN-002', -150, 85, 'In Progress', 300000, 'STK-007', 'AGY-001'],
  ['ACT-005', 'New booking engine launch page', 'CMP-002', 'CHN-003', -130, 85, 'Blocked', 140000, 'STK-002'],
  ['ACT-006', 'App onboarding e-mail series', 'CMP-002', 'CHN-001', -120, 85, 'In Progress', 150000, 'STK-002'],
  // CMP-003
  ['ACT-007', 'Spa package launch page (EN, ES, DE)', 'CMP-003', 'CHN-003', 25, 145, 'Planned', 180000, 'STK-002'],
  ['ACT-008', 'Spa package e-mail to past Tidewater guests', 'CMP-003', 'CHN-001', 30, 90, 'Planned', 90000, 'STK-002'],
  ['ACT-009', 'Spa package launch evening and creator stays', 'CMP-003', 'CHN-006', 25, 120, 'Planned', 210000, 'STK-007', 'AGY-001'],
  // CMP-004 — one wave of ACT-010 is held by CRI-002.
  ['ACT-010', 'Early booking 2027 e-mail (UK, ES, DE)', 'CMP-004', 'CHN-001', -37, 84, 'In Progress', 120000, 'STK-002'],
  ['ACT-011', 'Early booking paid social', 'CMP-004', 'CHN-002', -30, 84, 'In Progress', 220000, 'STK-007', 'AGY-001'],
  ['ACT-012', 'Early booking offer page', 'CMP-004', 'CHN-003', -37, 84, 'In Progress', 90000, 'STK-002'],
  // CMP-005
  ['ACT-013', 'Planner webinar: meeting-day package', 'CMP-005', 'CHN-006', -45, 19, 'In Progress', 90000, 'STK-006', 'AGY-002'],
  ['ACT-014', 'Venue capability page and quote request form', 'CMP-005', 'CHN-003', -98, 116, 'In Progress', 110000, 'STK-006'],
  ['ACT-015', 'Account-based e-mail to event champions (CH, DE, UK)', 'CMP-005', 'CHN-001', -60, 116, 'In Progress', 80000, 'STK-006'],
  ['ACT-016', 'Meetings-industry press programme', 'CMP-005', 'CHN-004', -30, 60, 'Planned', 70000, 'STK-008', 'AGY-002'],
  // CMP-006 — ACT-020 is held: no signed data processing addendum (GAP-01).
  ['ACT-017', 'Corporate long-stay e-mail to travel buyers', 'CMP-006', 'CHN-001', -200, 55, 'In Progress', 90000, 'STK-006'],
  ['ACT-018', 'Aster London Court long-stay page', 'CMP-006', 'CHN-003', -200, 55, 'In Progress', 70000, 'STK-002'],
  ['ACT-019', 'Travel-buyer breakfast briefing, London', 'CMP-006', 'CHN-006', -21, -21, 'Completed', 40000, 'STK-006', 'AGY-002'],
  ['ACT-020', 'Personalised booking-history e-mail', 'CMP-006', 'CHN-001', -10, 55, 'Blocked', 60000, 'STK-002'],
  // CMP-007 – CMP-012
  ['ACT-021', 'Corporate monthly rate offer page', 'CMP-007', 'CHN-003', 86, 200, 'Planned', 60000, 'STK-002'],
  ['ACT-022', 'Business room pilot announcement e-mail', 'CMP-008', 'CHN-001', 40, 100, 'Planned', 70000, 'STK-002'],
  ['ACT-023', 'Business room refresh page', 'CMP-008', 'CHN-003', 40, 180, 'Planned', 110000, 'STK-002'],
  ['ACT-024', 'Front-of-house rollout briefings on the intranet', 'CMP-009', 'CHN-005', 10, 120, 'Planned', 60000, 'STK-009'],
  ['ACT-025', 'Conscious city breaks booking-page banner', 'CMP-010', 'CHN-003', -75, -32, 'Completed', 85000, 'STK-002'],
  ['ACT-026', 'Autumn breakfast e-mail to Lumen guests', 'CMP-011', 'CHN-001', -66, -6, 'Completed', 90000, 'STK-002'],
  ['ACT-027', 'Autumn breakfast social and in-stay', 'CMP-011', 'CHN-002', -66, -6, 'Completed', 120000, 'STK-007', 'AGY-001'],
  ['ACT-028', 'Spring direct offer e-mail', 'CMP-012', 'CHN-001', -249, -159, 'Completed', 120000, 'STK-002'],
  ['ACT-029', 'Spring direct offer press release', 'CMP-012', 'CHN-004', -240, -230, 'Completed', 60000, 'STK-008'],
];

export const campaignActivities: CampaignActivity[] = ACTIVITY_ROWS.map(
  ([id, name, campaignId, channelId, start, end, status, spendAllocated, ownerStakeholderId, agencyId]) => ({
    id,
    name,
    campaignId,
    channelId,
    startDate: d(start),
    endDate: d(end),
    ...(agencyId ? { agencyId } : {}),
    status,
    spendAllocated,
    ownerStakeholderId,
    createdAt: at(Math.min(start, -1) - 20, '09:10'),
    updatedAt: at(Math.min(end, -1), '10:00'),
  }),
);

/* ------------------------------------------------------------------ */
/* 9. Briefs and events                                                */
/* ------------------------------------------------------------------ */

const brief = (
  id: string,
  title: string,
  objective: string,
  keyMessages: string[],
  campaignId: string,
  campaignActivityId: string,
  author: string,
  status: Brief['status'],
  created: number,
  updated: number,
  approvalId?: string,
): Brief => ({
  id,
  title,
  objective,
  keyMessages,
  campaignId,
  campaignActivityId,
  authorStakeholderId: author,
  ...(approvalId ? { approvalId } : {}),
  status,
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '14:00'),
});

export const briefs: Brief[] = [
  brief('BRF-001', 'Lumen book direct — best rate', 'Close the direct share gap for Lumen (S1: 38.0% target) by making the direct rate and direct-only benefits the reason to book with us.', ['Best available direct rate on your dates', 'Loyalty benefits only direct guests get', 'Breakfast add-on at booking'], 'CMP-001', 'ACT-001', 'STK-007', 'Approved', -155, -140, 'APR-001'),
  brief('BRF-002', 'Harbourline app — book in two taps', 'Move repeat Lumen guests to the app, the fastest direct channel, in time for the booking engine upgrade.', ['Two taps from search to booked', 'Mobile check-in where it is live', 'Rates match the website'], 'CMP-002', 'ACT-004', 'STK-007', 'Approved', -165, -150, 'APR-002'),
  brief('BRF-003', 'Tidewater spa three-night package — launch', 'Launch PD-TDW-PKG-SPA (EUR 690.00, three nights) at its G4 gate with the inclusions, opening hours and minimum age on every surface (CLM-2026-001).', ['Thermal spa circuit included, hours stated', 'Three nights at Tidewater Malaga Bay', 'Book direct for the package'], 'CMP-003', 'ACT-007', 'STK-002', 'In Review', -55, -2, 'APR-003'),
  brief('BRF-004', 'Tidewater early booking 2027', 'Fill peak-season sea-view rooms (SKU-TDW-SEA, EUR 239.00 per night) early, through the direct channel.', ['Early booking rate for summer 2027', 'Sea-view rooms first', 'Free changes until 60 days before arrival'], 'CMP-004', 'ACT-010', 'STK-007', 'Approved', -58, -45, 'APR-004'),
  brief('BRF-005', 'Meridian Zurich meeting-day package', 'Give planners a one-line quote: the meeting room day rate (CHF 1,240.00) with capacity and inclusions from the venue fact sheet.', ['180 rooms and 14 meeting rooms under one roof', 'One day rate, stated in CHF with the EUR figure', 'Locally sourced menus, allergen information on every card'], 'CMP-005', 'ACT-014', 'STK-006', 'Approved', -115, -100, 'APR-005'),
  brief('BRF-006', 'Aster corporate long stays', 'Grow corporate long stays at Aster London Court (120 apartments) through RT-CRP accounts rather than OTA listings.', ['One-bedroom apartments from GBP 165.00 per night', 'Monthly invoicing for accounts', 'A home for the length of the assignment'], 'CMP-006', 'ACT-017', 'STK-006', 'Approved', -205, -200),
  brief('BRF-007', 'Lumen business room refresh', 'Introduce the redesigned business room (PD-LUM-ROOM-BIZ, EUR 149.00) through the G3 pilot at Lumen Amsterdam Canal.', ['Desk, light and quiet first', 'Pilot rooms in Amsterdam from December'], 'CMP-008', 'ACT-022', 'STK-002', 'Draft', -40, -12),
  brief('BRF-008', 'Lumen autumn breakfast', 'Lift breakfast attachment on direct bookings in September and October (trade promotion PR-2026-07).', ['Breakfast add-on at EUR 19.50 per guest per day', 'Add it when you book direct'], 'CMP-011', 'ACT-026', 'STK-007', 'Approved', -85, -70),
];

const event = (id: string, name: string, eventType: Event['eventType'], venue: string, start: number, end: number, regionId: string, owner: string, created: number, updated: number, campaignId?: string): Event => ({
  id,
  name,
  eventType,
  venue,
  startDate: d(start),
  endDate: d(end),
  ...(campaignId ? { campaignId } : {}),
  regionId,
  ownerStakeholderId: owner,
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '17:00'),
});

export const events: Event[] = [
  event('EVT-001', 'Planner webinar: Zurich meeting-day package', 'webinar', 'Online (CET)', -40, -40, 'REG-CH', 'STK-006', -70, -40, 'CMP-005'),
  event('EVT-002', 'Travel-buyer breakfast briefing', 'conference', 'Aster London Court, London', -21, -21, 'REG-UK', 'STK-006', -60, -21, 'CMP-006'),
  event('EVT-003', 'Tidewater spa package launch evening', 'launch', 'Tidewater Malaga Bay, Malaga', 32, 32, 'REG-ES', 'STK-007', -40, -2, 'CMP-003'),
  event('EVT-004', 'Front-of-house town hall: digital check-in rollout', 'townhall', 'Lumen Berlin Mitte and online', 12, 12, 'REG-DE', 'STK-009', -15, -3, 'CMP-009'),
  event('EVT-005', 'Meridian Zurich Conference Centre open house', 'conference', 'Meridian Zurich Conference Centre, Zurich', 19, 19, 'REG-CH', 'STK-006', -45, -5, 'CMP-005'),
  event('EVT-006', 'Group town hall: October close and rate parity', 'townhall', 'Hamburg headquarters and online', -2, -2, 'REG-DE', 'STK-009', -9, -2),
];

/* ------------------------------------------------------------------ */
/* 10. Money — budgets and what-if scenarios (invented)                */
/* ------------------------------------------------------------------ */

export const budgets: Budget[] = [
  {
    id: 'BUD-001',
    name: 'Leisure Hotels marketing FY2026',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-LEI',
    amountPlanned: 4200000,
    allocations: [
      { campaignId: 'CMP-001', amount: 780000 },
      { campaignId: 'CMP-002', amount: 640000 },
      { campaignId: 'CMP-003', amount: 520000 },
      { campaignId: 'CMP-004', amount: 460000 },
      { campaignId: 'CMP-008', amount: 240000 },
      { campaignId: 'CMP-009', amount: 90000 },
      { campaignId: 'CMP-010', amount: 300000 },
      { campaignId: 'CMP-011', amount: 260000 },
      { campaignId: 'CMP-012', amount: 310000 },
    ],
    createdAt: at(-320, '09:00'),
    updatedAt: at(-6, '11:00'),
  },
  {
    id: 'BUD-002',
    name: 'Corporate and Events marketing FY2026',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-CORP',
    amountPlanned: 1300000,
    allocations: [
      { campaignId: 'CMP-005', amount: 380000 },
      { campaignId: 'CMP-006', amount: 290000 },
      { campaignId: 'CMP-007', amount: 150000 },
    ],
    createdAt: at(-320, '09:10'),
    updatedAt: at(-6, '11:05'),
  },
];

const scenario = (id: string, campaignId: string, kind: BudgetScenario['kind'], spend: number, expectedConversions: number, expectedRoi: number, assumptions: string[]): BudgetScenario => ({
  id,
  campaignId,
  kind,
  spend,
  expectedConversions,
  expectedRoi,
  assumptions,
  createdAt: at(-30, '10:00'),
  updatedAt: at(-6, '10:00'),
});

/** Invented. Expected conversions are packages or stays booked direct. */
export const budgetScenarios: BudgetScenario[] = [
  scenario('BSC-001', 'CMP-003', 'conservative', 380000, 1900, 2.1, ['Launch page and e-mail only, no launch evening', 'Package sold direct only', 'Demand softens in ES and UK (FY2027 downside case)']),
  scenario('BSC-002', 'CMP-003', 'base', 520000, 2800, 2.6, ['Full launch with creator stays at Tidewater Malaga Bay', 'Direct share reaches 36% (FY2027 base case)', 'Complaints fall to 125 per 100,000 stays']),
  scenario('BSC-003', 'CMP-003', 'aggressive', 700000, 3400, 2.3, ['Package also listed on Stellar Booking Hub at full commission', 'Peak-season rate growth at Tidewater (FY2027 upside case)', 'Diminishing returns above 3,200 packages: the spa caps daily capacity']),
  scenario('BSC-004', 'CMP-001', 'conservative', 520000, 21000, 3.4, ['E-mail to loyalty members only', 'No paid social while parity is being verified']),
  scenario('BSC-005', 'CMP-001', 'base', 780000, 30000, 3.9, ['Paid social in DE and NL resumes once parity is verified daily', 'Best-rate wording as LGL-003, with the rate match']),
  scenario('BSC-006', 'CMP-001', 'aggressive', 1050000, 35500, 3.5, ['Paid search added for city-break terms', 'Direct share reaches 40% (FY2027 upside case)']),
];

/* ------------------------------------------------------------------ */
/* 11. Assets and rights                                               */
/*                                                                     */
/* AST-002 is the Tidewater wordmark for Spain: trademark TM-002 is in */
/* renewal, due 2026-12-15 (Legal tab). AST-013 is a guest photo whose */
/* permission expired on 2026-10-31 and is still on the published      */
/* early booking page. AST-016 (Uploaded) and AST-017 (Rejected: the   */
/* carbon-neutral badge) are unreferenced by design.                   */
/* ------------------------------------------------------------------ */

const asset = (
  id: string,
  filename: string,
  mediaType: Asset['mediaType'],
  brandId: string,
  status: Asset['status'],
  created: number,
  updated: number,
  rightsExpiry?: string,
): Asset => ({
  id,
  filename,
  mediaType,
  brandId,
  ...(rightsExpiry ? { rightsExpiry } : {}),
  status,
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '11:00'),
});

export const assets: Asset[] = [
  asset('AST-001', 'lumen-berlin-mitte-lobby.jpg', 'image', 'BRD-LUM', 'In Use', -300, -4, d(420)),
  asset('AST-002', 'tidewater-wordmark-es.svg', 'image', 'BRD-TDW', 'In Use', -600, -2, '2026-12-15'),
  asset('AST-003', 'lumen-amsterdam-canal-room.jpg', 'image', 'BRD-LUM', 'Approved', -280, -40),
  asset('AST-004', 'harbourline-app-booking-flow.mp4', 'video', 'BRD-LUM', 'In Use', -160, -1),
  asset('AST-005', 'tidewater-sea-view-room.jpg', 'image', 'BRD-TDW', 'In Use', -250, -10, d(500)),
  asset('AST-006', 'lumen-hotels-logo-lockups.png', 'image', 'BRD-LUM', 'Approved', -700, -60),
  asset('AST-007', 'tidewater-spa-circuit-hours-and-age-limit.pdf', 'document', 'BRD-TDW', 'In Use', -11, -10),
  asset('AST-008', 'aster-london-court-apartment.jpg', 'image', 'BRD-ASR', 'In Use', -220, -45, d(700)),
  asset('AST-009', 'spring-direct-offer-banner-2026.png', 'image', 'BRD-LUM', 'Archived', -255, -150),
  asset('AST-010', 'meridian-meeting-day-fact-sheet.pdf', 'document', 'BRD-MRD', 'In Use', -110, -40),
  asset('AST-011', 'meridian-gala-menu-allergen-card.pdf', 'document', 'BRD-MRD', 'Approved', -17, -13),
  asset('AST-012', 'aster-corporate-rate-one-pager.pdf', 'document', 'BRD-ASR', 'Cataloged', -190, -21),
  asset('AST-013', 'tidewater-guest-photo-spa-terrace.jpg', 'image', 'BRD-TDW', 'Expired', -120, -5, '2026-10-31'),
  asset('AST-014', 'lumen-breakfast-buffet.jpg', 'image', 'BRD-LUM', 'In Use', -90, -1, d(52)),
  asset('AST-015', 'meridian-zurich-plenary-hall.jpg', 'image', 'BRD-MRD', 'In Use', -300, -40, d(600)),
  // Unreferenced by design: a status that is not live must not sit inside live content.
  asset('AST-016', 'tidewater-photoshoot-raw-selects.jpg', 'image', 'BRD-TDW', 'Uploaded', -3, -3),
  asset('AST-017', 'lumen-carbon-neutral-badge.png', 'image', 'BRD-LUM', 'Rejected', -80, -39),
];

/* ------------------------------------------------------------------ */
/* 12. Content                                                         */
/* ------------------------------------------------------------------ */

const content = (
  id: string,
  title: string,
  contentType: Content['contentType'],
  status: Content['status'],
  classification: Content['classification'],
  brandId: string,
  owner: string,
  currentVersionId: string,
  created: number,
  updated: number,
  extra: { campaignId?: string; briefId?: string } = {},
): Content => ({
  id,
  title,
  contentType,
  status,
  classification,
  ...(extra.briefId ? { briefId: extra.briefId } : {}),
  ...(extra.campaignId ? { campaignId: extra.campaignId } : {}),
  brandId,
  ownerStakeholderId: owner,
  currentVersionId,
  workflowId: 'WF-001',
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '10:00'),
});

export const contents: Content[] = [
  content('CNT-001', 'Best-rate promise e-mail', 'email', 'Published', 'Public', 'BRD-LUM', 'STK-002', 'CV-002', -130, -60, { campaignId: 'CMP-001', briefId: 'BRF-001' }),
  content('CNT-002', 'Book-direct social posts (DE, NL)', 'post', 'Approved', 'Public', 'BRD-LUM', 'STK-007', 'CV-004', -105, -4, { campaignId: 'CMP-001', briefId: 'BRF-001' }),
  content('CNT-003', 'Best-rate guarantee landing page', 'page', 'Published', 'Public', 'BRD-LUM', 'STK-002', 'CV-005', -132, -3, { campaignId: 'CMP-001' }),
  content('CNT-004', 'Harbourline app: book in two taps (social)', 'post', 'Published', 'Public', 'BRD-LUM', 'STK-007', 'CV-008', -155, -1, { campaignId: 'CMP-002', briefId: 'BRF-002' }),
  content('CNT-005', 'New booking engine launch page', 'page', 'Draft', 'Internal', 'BRD-LUM', 'STK-002', 'CV-009', -135, -20, { campaignId: 'CMP-002', briefId: 'BRF-002' }),
  content('CNT-006', 'App onboarding e-mail series', 'email', 'Published', 'Public', 'BRD-LUM', 'STK-002', 'CV-011', -125, -30, { campaignId: 'CMP-002' }),
  content('CNT-007', 'Spa three-night package launch page', 'page', 'Rework', 'Confidential', 'BRD-TDW', 'STK-002', 'CV-013', -30, -10, { campaignId: 'CMP-003', briefId: 'BRF-003' }),
  content('CNT-008', 'Spa package e-mail to past guests', 'email', 'Draft', 'Confidential', 'BRD-TDW', 'STK-002', 'CV-014', -9, -8, { campaignId: 'CMP-003', briefId: 'BRF-003' }),
  content('CNT-009', 'Early booking 2027 e-mail', 'email', 'Published', 'Public', 'BRD-TDW', 'STK-002', 'CV-015', -42, -30, { campaignId: 'CMP-004', briefId: 'BRF-004' }),
  content('CNT-010', 'Early booking 2027 social posts', 'post', 'Published', 'Public', 'BRD-TDW', 'STK-007', 'CV-019', -35, -10, { campaignId: 'CMP-004' }),
  content('CNT-011', 'Early booking 2027 offer page', 'page', 'Published', 'Public', 'BRD-TDW', 'STK-002', 'CV-021', -42, -35, { campaignId: 'CMP-004', briefId: 'BRF-004' }),
  content('CNT-012', 'Meeting-day package venue page', 'page', 'Published', 'Public', 'BRD-MRD', 'STK-006', 'CV-023', -105, -90, { campaignId: 'CMP-005', briefId: 'BRF-005' }),
  content('CNT-013', 'Event champion e-mail (CH, DE, UK)', 'email', 'Approved', 'Public', 'BRD-MRD', 'STK-006', 'CV-026', -66, -5, { campaignId: 'CMP-005', briefId: 'BRF-005' }),
  content('CNT-014', 'Planner webinar script', 'script', 'Approved', 'Internal', 'BRD-MRD', 'STK-006', 'CV-027', -50, -41, { campaignId: 'CMP-005' }),
  content('CNT-015', 'Press release: Zurich meeting-day package', 'PR', 'In Review', 'Confidential', 'BRD-MRD', 'STK-008', 'CV-028', -14, -2, { campaignId: 'CMP-005' }),
  content('CNT-016', 'Corporate long-stay e-mail', 'email', 'Published', 'Public', 'BRD-ASR', 'STK-006', 'CV-030', -195, -45, { campaignId: 'CMP-006', briefId: 'BRF-006' }),
  content('CNT-017', 'Aster London Court long-stay page', 'page', 'Published', 'Public', 'BRD-ASR', 'STK-002', 'CV-031', -205, -60, { campaignId: 'CMP-006', briefId: 'BRF-006' }),
  content('CNT-018', 'Personalised booking-history e-mail', 'email', 'In Review', 'Confidential', 'BRD-ASR', 'STK-002', 'CV-032', -13, -4, { campaignId: 'CMP-006' }),
  content('CNT-019', 'Travel-buyer breakfast briefing invitation', 'email', 'Published', 'Public', 'BRD-ASR', 'STK-006', 'CV-033', -40, -35, { campaignId: 'CMP-006' }),
  content('CNT-020', 'Corporate monthly rate offer page', 'page', 'Draft', 'Internal', 'BRD-ASR', 'STK-002', 'CV-034', -20, -12, { campaignId: 'CMP-007' }),
  content('CNT-021', 'Business room pilot announcement', 'email', 'In Review', 'Internal', 'BRD-LUM', 'STK-002', 'CV-035', -10, -1, { campaignId: 'CMP-008', briefId: 'BRF-007' }),
  content('CNT-022', 'Business room refresh page', 'page', 'Draft', 'Internal', 'BRD-LUM', 'STK-002', 'CV-036', -9, -6, { campaignId: 'CMP-008', briefId: 'BRF-007' }),
  content('CNT-023', 'Digital check-in rollout briefing', 'post', 'Approved', 'Internal', 'BRD-LUM', 'STK-009', 'CV-037', -12, -6, { campaignId: 'CMP-009' }),
  content('CNT-024', 'Conscious city breaks booking-page banner', 'page', 'Retired', 'Public', 'BRD-LUM', 'STK-002', 'CV-038', -80, -31, { campaignId: 'CMP-010' }),
  content('CNT-025', 'Conscious city breaks social posts', 'post', 'Discarded', 'Public', 'BRD-LUM', 'STK-007', 'CV-039', -70, -39, { campaignId: 'CMP-010' }),
  content('CNT-026', 'Autumn breakfast e-mail', 'email', 'Published', 'Public', 'BRD-LUM', 'STK-002', 'CV-040', -70, -60, { campaignId: 'CMP-011', briefId: 'BRF-008' }),
  content('CNT-027', 'Breakfast add-on page (organic wording)', 'page', 'In Review', 'Public', 'BRD-LUM', 'STK-002', 'CV-042', -8, -3),
  content('CNT-028', 'Spring direct offer press release', 'PR', 'Archived', 'Public', 'BRD-LUM', 'STK-008', 'CV-043', -245, -150, { campaignId: 'CMP-012' }),
  content('CNT-029', 'Holding statement: rates on partner booking sites', 'PR', 'Approved', 'Public', 'BRD-LUM', 'STK-004', 'CV-045', -4, -4),
  content('CNT-030', 'Statement: allergen information at a Meridian gala dinner', 'PR', 'Published', 'Public', 'BRD-MRD', 'STK-004', 'CV-047', -18, -17),
  content('CNT-031', 'Front-of-house note: rate questions from guests', 'post', 'Published', 'Internal', 'BRD-LUM', 'STK-009', 'CV-049', -4, -4),
];

/* ------------------------------------------------------------------ */
/* 13. Content versions                                                */
/*                                                                     */
/* Every version is carried by exactly one execution, in the same      */
/* order (CV-0nn travels on CHX-0nn). Agent provenance only where the  */
/* Content Studio agent (A4) produced the version; see the A4 runs.    */
/* ------------------------------------------------------------------ */

const GEN = 'simulated-ai · deterministic';

const version = (
  id: string,
  contentId: string,
  versionNumber: string,
  locale: string,
  body: string,
  assetIds: string[],
  created: number,
  updated: number,
  extra: { approvalId?: string; regionId?: string; provenance?: ContentVersion['provenance'] } = {},
): ContentVersion => ({
  id,
  contentId,
  versionNumber,
  locale,
  ...(extra.regionId ? { regionId: extra.regionId } : {}),
  body,
  assetIds,
  ...(extra.approvalId ? { approvalId: extra.approvalId } : {}),
  aiGenerated: Boolean(extra.provenance),
  ...(extra.provenance ? { provenance: extra.provenance } : {}),
  createdAt: at(created, '09:30'),
  updatedAt: at(updated, '10:30'),
});

export const contentVersions: ContentVersion[] = [
  version('CV-001', 'CNT-001', 'V1', 'de-DE', 'Buchen Sie direkt bei Lumen: Bei uns finden Sie immer den günstigsten Preis, garantiert. Dazu Treuepunkte, späten Check-out und Frühstück für 19,50 EUR pro Person und Tag, nur bei Direktbuchung.', ['AST-001', 'AST-006'], -130, -60, { regionId: 'REG-DE' }),
  version('CV-002', 'CNT-001', 'V1.1', 'nl-NL', 'Boek direct bij Lumen: bij ons vindt u altijd de laagste prijs, gegarandeerd. Plus loyaliteitspunten, laat uitchecken en ontbijt voor EUR 19,50 per persoon per dag, alleen bij directe boekingen.', ['AST-003', 'AST-006'], -125, -60, {
    regionId: 'REG-NL',
    approvalId: 'APR-006',
    provenance: { source: 'localization', generator: GEN, basis: 'Localise the de-DE best-rate e-mail into nl-NL for Lumen Amsterdam Canal; keep the breakfast price verbatim.', derivedFromVersionId: 'CV-001', preservedFragments: ['19,50'] },
  }),
  version('CV-003', 'CNT-002', 'V1', 'de-DE', 'Berlin Mitte, direkt gebucht: bester Preis, später Check-out, Frühstück auf Wunsch. Jetzt in der Harbourline App.', ['AST-001'], -105, -40, { regionId: 'REG-DE' }),
  version('CV-004', 'CNT-002', 'V2', 'nl-NL', 'Amsterdam aan de gracht, direct geboekt: altijd de laagste prijs en ontbijt erbij. Boek in de Harbourline app.', ['AST-003', 'AST-014'], -20, -4, { regionId: 'REG-NL' }),
  version('CV-005', 'CNT-003', 'V1', 'de-DE', 'Bestpreisgarantie: Wenn Sie direkt buchen, zahlen Sie nie mehr als auf einem Buchungsportal. Unsere Direktpreise sind immer die günstigsten.', ['AST-001', 'AST-006'], -132, -128, { regionId: 'REG-DE', approvalId: 'APR-007' }),
  version('CV-006', 'CNT-003', 'V2', 'de-DE', 'Bester verfügbarer Direktpreis für Ihre Reisedaten. Finden Sie innerhalb von 24 Stunden nach der Buchung dasselbe Zimmer für dieselben Daten günstiger, gleichen wir den Preis an. Wir prüfen derzeit Preisabweichungen auf Partnerseiten.', ['AST-001', 'AST-003'], -3, -3, { regionId: 'REG-DE' }),
  version('CV-007', 'CNT-004', 'V1', 'en-GB', 'Two taps from search to booked. The Harbourline app shows the same rates as our website, keeps your loyalty points and holds your booking details for check-in.', ['AST-004'], -155, -150),
  version('CV-008', 'CNT-004', 'V2', 'de-DE', 'Zwei Fingertipps von der Suche bis zur Buchung. Die Harbourline App zeigt dieselben Preise wie unsere Website und speichert Ihre Treuepunkte.', ['AST-004'], -40, -1, {
    regionId: 'REG-DE',
    provenance: { source: 'localization', generator: GEN, basis: 'Localise the app social post into de-DE for the Berlin audience; keep the rate-match sentence.', derivedFromVersionId: 'CV-007' },
  }),
  version('CV-009', 'CNT-005', 'V1', 'en-GB', 'Our new booking engine is here: faster search, every rate plan on one page and your saved details at checkout. (Held: the booking engine upgrade planned for 2026-06-30 has not been delivered.)', ['AST-004'], -135, -20),
  version('CV-010', 'CNT-006', 'V1', 'en-GB', 'Welcome to the Harbourline app. Your loyalty number is saved, your rates match our website, and your next stay is two taps away.', ['AST-006'], -125, -118),
  version('CV-011', 'CNT-006', 'V1.1', 'de-DE', 'Willkommen in der Harbourline App. Ihre Treuenummer ist gespeichert, Ihre Preise entsprechen unserer Website, und Ihr nächster Aufenthalt ist zwei Fingertipps entfernt.', ['AST-006'], -35, -30, { regionId: 'REG-DE' }),
  version('CV-012', 'CNT-007', 'V1', 'en-GB', 'Three nights at Tidewater Malaga Bay with the thermal spa circuit included. Sea air, warm pools and nothing to plan. From EUR 690.00 per package.', ['AST-005'], -30, -24),
  version('CV-013', 'CNT-007', 'V2', 'en-GB', 'Three nights at Tidewater Malaga Bay with the thermal spa circuit included, open daily 08:00 to 21:00 for guests aged 16 and over. EUR 690.00 per package for three nights; terms on this page.', ['AST-005', 'AST-007'], -10, -10, {
    provenance: { source: 'refinement', generator: GEN, basis: 'Add the thermal circuit opening hours and the minimum age next to the price, as claim review CLM-2026-001 requires; keep the price verbatim.', derivedFromVersionId: 'CV-012', preservedFragments: ['EUR 690.00'], feedback: 'Compliance requested changes under POL-004: "included" without hours or age limit is incomplete.' },
  }),
  version('CV-014', 'CNT-008', 'V1', 'es-ES', 'Tres noches en Tidewater Malaga Bay con el circuito termal incluido, abierto de 08:00 a 21:00 para mayores de 16 años. 690,00 EUR por paquete. Reserve directamente en nuestra web.', ['AST-007', 'AST-002'], -8, -8, {
    regionId: 'REG-ES',
    provenance: { source: 'ai-draft', generator: GEN, basis: 'Draft the spa package e-mail in es-ES for past Malaga Bay guests travelling as a household; hours and minimum age in the first sentence.', personaId: 'PER-002', channelId: 'CHN-001' },
  }),
  version('CV-015', 'CNT-009', 'V1', 'en-GB', 'Summer 2027 at Tidewater Malaga Bay opens today. Book a sea-view room now at our early booking rate, lower than you will find on booking sites, with free changes until 60 days before arrival.', ['AST-005', 'AST-002'], -42, -30, { regionId: 'REG-UK' }),
  version('CV-016', 'CNT-009', 'V1.1', 'es-ES', 'El verano 2027 en Tidewater Malaga Bay ya está abierto. Reserve una habitación con vistas al mar a nuestra tarifa de reserva anticipada, más barata que en las webs de reservas.', ['AST-005', 'AST-002'], -36, -33, {
    regionId: 'REG-ES',
    approvalId: 'APR-027',
    provenance: { source: 'localization', generator: GEN, basis: 'Localise the early booking e-mail into es-ES for the Spanish wave.', derivedFromVersionId: 'CV-015' },
  }),
  version('CV-017', 'CNT-009', 'V1.2', 'de-DE', 'Sommer 2027 im Tidewater Malaga Bay: Buchen Sie jetzt ein Zimmer mit Meerblick zum Frühbucherpreis, günstiger als auf Buchungsportalen, mit kostenloser Umbuchung bis 60 Tage vor Anreise.', ['AST-005'], -36, -33, {
    regionId: 'REG-DE',
    approvalId: 'APR-034',
    provenance: { source: 'localization', generator: GEN, basis: 'Localise the early booking e-mail into de-DE for the German wave.', derivedFromVersionId: 'CV-015' },
  }),
  version('CV-018', 'CNT-010', 'V1', 'en-GB', 'Sea-view rooms for summer 2027 are open for early booking. Malaga Bay, warm water and a room facing it.', ['AST-005'], -35, -30),
  version('CV-019', 'CNT-010', 'V2', 'es-ES', 'Habitaciones con vistas al mar para el verano 2027, ya en reserva anticipada. Tidewater Malaga Bay.', ['AST-005', 'AST-002'], -12, -10, { regionId: 'REG-ES' }),
  version('CV-020', 'CNT-011', 'V1', 'en-GB', 'Early booking for summer 2027: sea-view rooms at Tidewater Malaga Bay from EUR 239.00 per night, free changes until 60 days before arrival. Photo: a guest on the spa terrace, shared with permission.', ['AST-005', 'AST-013'], -42, -37),
  version('CV-021', 'CNT-011', 'V1.1', 'es-ES', 'Reserva anticipada para el verano 2027: habitaciones con vistas al mar desde 239,00 EUR por noche, cambios gratuitos hasta 60 días antes de la llegada.', ['AST-013', 'AST-002'], -40, -35, { regionId: 'REG-ES' }),
  version('CV-022', 'CNT-012', 'V1', 'en-GB', 'Meridian Zurich Conference Centre: 180 rooms and 14 meeting rooms under one roof. The meeting room day rate is CHF 1,240.00 (EUR 1,295.68 at October 2026 FX). Request a quote in one step.', ['AST-015', 'AST-010'], -105, -98),
  version('CV-023', 'CNT-012', 'V1.1', 'de-CH', 'Meridian Zurich Conference Centre: 180 Zimmer und 14 Seminarräume unter einem Dach. Tagesmiete Seminarraum CHF 1240.00. Offerte mit einem Klick anfragen.', ['AST-015', 'AST-010'], -94, -90, {
    regionId: 'REG-CH',
    approvalId: 'APR-026',
    provenance: { source: 'localization', generator: GEN, basis: 'Localise the venue page into de-CH; keep capacities and the CHF day rate verbatim.', derivedFromVersionId: 'CV-022', preservedFragments: ['180', '14'] },
  }),
  version('CV-024', 'CNT-013', 'V1', 'en-GB', 'Planning an offsite? One day rate covers the meeting room at Meridian Zurich, with menus that list their allergens. Ask us for a quote and a site visit.', ['AST-010'], -66, -60, { regionId: 'REG-UK' }),
  version('CV-025', 'CNT-013', 'V1.1', 'de-DE', 'Sie planen ein Offsite? Eine Tagesmiete deckt den Seminarraum im Meridian Zurich ab, mit Menükarten samt Allergenangaben. Fragen Sie Offerte und Besichtigung an.', ['AST-010'], -64, -60, { regionId: 'REG-DE' }),
  version('CV-026', 'CNT-013', 'V1.2', 'de-CH', 'Planen Sie Ihren nächsten Anlass im Meridian Zurich: eine Tagesmiete für den Seminarraum, Menüs mit Allergenangaben, Offerte innert 24 Stunden.', ['AST-015'], -12, -5, { regionId: 'REG-CH' }),
  version('CV-027', 'CNT-014', 'V1', 'en-GB', 'Webinar run-of-show, 30 minutes. One: the venue in numbers — 180 rooms, 14 meeting rooms. Two: what the meeting room day rate includes. Three: banquet menus and the allergen card on every table.', ['AST-015', 'AST-011'], -50, -41),
  version('CV-028', 'CNT-015', 'V1', 'en-GB', 'Meridian Meetings today introduced a meeting-day package at Meridian Zurich Conference Centre, quoting the meeting room day rate of CHF 1,240.00 with capacity and inclusions taken from the venue fact sheet.', ['AST-015'], -14, -2, { approvalId: 'APR-014' }),
  version('CV-029', 'CNT-016', 'V1', 'en-GB', 'Long stays at Aster London Court: one-bedroom apartments from GBP 165.00 per night, monthly invoicing for corporate accounts.', ['AST-008', 'AST-012'], -195, -180, { regionId: 'REG-UK' }),
  version('CV-030', 'CNT-016', 'V2', 'en-GB', 'A home for the length of the assignment: one-bedroom apartments at Aster London Court from GBP 165.00 per night, with monthly invoicing and a workspace in every apartment.', ['AST-008', 'AST-012'], -50, -45, { regionId: 'REG-UK', approvalId: 'APR-033' }),
  version('CV-031', 'CNT-017', 'V1', 'en-GB', 'Aster London Court: 120 serviced apartments for stays of a week or a season. Kitchens, desks and storage in every apartment.', ['AST-008'], -205, -60, { regionId: 'REG-UK' }),
  version('CV-032', 'CNT-018', 'V1', 'en-GB', 'You stayed with us for 46 nights this year. For your next assignment, your travel team can book the same apartment type at your account rate.', ['AST-008'], -12, -4, {
    regionId: 'REG-UK',
    approvalId: 'APR-011',
    provenance: { source: 'variant', generator: GEN, basis: 'Write a booking-history variant of the long-stay e-mail for the corporate travel buyer persona, using nights stayed from the booking platform.', derivedFromVersionId: 'CV-030', personaId: 'PER-003', channelId: 'CHN-001' },
  }),
  version('CV-033', 'CNT-019', 'V1', 'en-GB', 'Join us for breakfast at Aster London Court on 16 October: a short briefing for travel buyers on long-stay rates, monthly invoicing and apartment viewings.', ['AST-008'], -40, -35, { regionId: 'REG-UK' }),
  version('CV-034', 'CNT-020', 'V1', 'en-GB', 'Corporate monthly rate, one-bedroom apartment, Aster London Court: GBP 3,900.00 per month for contracted accounts. (Draft: the rate is at concept stage, G1.)', ['AST-012'], -20, -12, { regionId: 'REG-UK', approvalId: 'APR-012' }),
  version('CV-035', 'CNT-021', 'V1', 'nl-NL', 'Zakenkamers, opnieuw bedacht: vanaf december test Lumen Amsterdam Canal de vernieuwde zakenkamer, met een groter bureau, beter licht en meer rust.', ['AST-003'], -10, -1, { regionId: 'REG-NL', approvalId: 'APR-013' }),
  version('CV-036', 'CNT-022', 'V1', 'nl-NL', 'De nieuwe zakenkamer bij Lumen: bureau, licht en rust eerst. Vanaf EUR 149,00 per nacht.', ['AST-003'], -9, -6, { regionId: 'REG-NL' }),
  version('CV-037', 'CNT-023', 'V1', 'de-DE', 'Digitaler Check-in kommt in alle Lumen Hotels: Im Pilotbetrieb im Lumen Berlin Mitte sank die mittlere Zeit von der Ankunft bis zum Schlüssel von 9,4 auf 5,8 Minuten (412 Ankünfte). Was sich an der Rezeption ändert, erklären wir in der Townhall.', ['AST-006'], -12, -6, { regionId: 'REG-DE', approvalId: 'APR-032' }),
  version('CV-038', 'CNT-024', 'V1', 'en-GB', 'Conscious city breaks at Lumen: carbon-neutral stays in Berlin and Amsterdam, with breakfast from local producers.', ['AST-001'], -80, -39, { approvalId: 'APR-009' }),
  version('CV-039', 'CNT-025', 'V1', 'de-DE', 'Klimaneutral übernachten mitten in Berlin: Lumen Conscious City Breaks.', ['AST-003'], -70, -39, { regionId: 'REG-DE' }),
  version('CV-040', 'CNT-026', 'V1', 'de-DE', 'Herbstfrühstück bei Lumen: Fügen Sie Ihrer Direktbuchung das Frühstück für 19,50 EUR pro Person und Tag hinzu, im September und Oktober.', ['AST-014'], -70, -60, { regionId: 'REG-DE' }),
  version('CV-041', 'CNT-026', 'V1.1', 'nl-NL', 'Herfstontbijt bij Lumen: voeg bij uw directe boeking ontbijt toe voor EUR 19,50 per persoon per dag, in september en oktober.', ['AST-014'], -68, -60, { regionId: 'REG-NL' }),
  version('CV-042', 'CNT-027', 'V1', 'en-GB', 'Start the day with our organic breakfast: EUR 19.50 per guest per day when you add it to your stay.', ['AST-014'], -8, -3, { approvalId: 'APR-015' }),
  version('CV-043', 'CNT-028', 'V1', 'en-GB', 'Lumen Hotels opens its spring direct offer: guests who book directly receive breakfast and a late check-out at Lumen Berlin Mitte and Lumen Amsterdam Canal.', ['AST-009'], -245, -240),
  version('CV-044', 'CNT-028', 'V1.1', 'de-DE', 'Lumen Hotels startet das Frühlingsangebot für Direktbucher: Frühstück und später Check-out im Lumen Berlin Mitte und im Lumen Amsterdam Canal.', ['AST-009'], -244, -240, { regionId: 'REG-DE' }),
  version('CV-045', 'CNT-029', 'V1', 'en-GB', 'Some partner booking sites have shown Lumen and Tidewater rates below our direct rate for certain November and December dates. We are correcting the rate plans with our partners. Guests who booked directly and paid more will be refunded the difference.', ['AST-006'], -4, -4, { approvalId: 'APR-016' }),
  version('CV-046', 'CNT-029', 'V1.1', 'de-DE', 'Einige Partner-Buchungsportale haben für bestimmte Termine im November und Dezember Preise unter unserem Direktpreis angezeigt. Wir korrigieren die Ratenpläne mit unseren Partnern. Direktbucher, die mehr bezahlt haben, erhalten die Differenz erstattet.', ['AST-006'], -4, -4, { regionId: 'REG-DE' }),
  version('CV-047', 'CNT-030', 'V1', 'en-GB', 'At a gala dinner at Meridian Zurich Conference Centre on 18 October, allergen information was missing from the menu cards. We have apologised to the guests affected. Every banquet menu now carries an allergen card.', ['AST-011'], -18, -17, { approvalId: 'APR-030' }),
  version('CV-048', 'CNT-030', 'V1.1', 'de-CH', 'An einem Galadinner im Meridian Zurich Conference Centre am 18. Oktober fehlten auf den Menükarten die Allergenangaben. Wir haben uns bei den betroffenen Gästen entschuldigt. Jede Bankettkarte trägt nun Allergeninformationen.', ['AST-011'], -18, -17, { regionId: 'REG-CH' }),
  version('CV-049', 'CNT-031', 'V1', 'de-DE', 'Wenn Gäste nach günstigeren Preisen auf Buchungsportalen fragen: Wir korrigieren die Ratenpläne, und Direktbucher erhalten die Differenz erstattet. Bitte keine eigenen Preiszusagen machen; Rückfragen an das Revenue-Team.', ['AST-006'], -4, -4, { regionId: 'REG-DE' }),
];

/* ------------------------------------------------------------------ */
/* 14. Communications                                                  */
/*                                                                     */
/* COM-001, COM-002 and COM-003 sit under CMP-001 and are Paused by    */
/* CRI-002; COM-010 is the Tidewater early-booking wave whose copy     */
/* says the rate is lower than on booking sites, held for the same     */
/* reason. Every communication status in the taxonomy appears.         */
/* ------------------------------------------------------------------ */

const comm = (
  id: string,
  subject: string,
  commsType: Communication['commsType'],
  status: Communication['status'],
  classification: Communication['classification'],
  audienceId: string,
  contentId: string,
  owner: string,
  created: number,
  updated: number,
  extra: { campaignActivityId?: string; scheduledAt?: string; body?: string } = {},
): Communication => ({
  id,
  subject,
  commsType,
  status,
  classification,
  ...(extra.campaignActivityId ? { campaignActivityId: extra.campaignActivityId } : {}),
  audienceId,
  contentId,
  ...(extra.scheduledAt ? { scheduledAt: extra.scheduledAt } : {}),
  ownerStakeholderId: owner,
  ...(extra.body ? { body: extra.body } : {}),
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '11:30'),
});

export const communications: Communication[] = [
  comm('COM-001', 'Best-rate promise: book direct with Lumen', 'external', 'Paused', 'Public', 'AUD-001', 'CNT-001', 'STK-002', -130, -4, {
    campaignActivityId: 'ACT-001',
    scheduledAt: at(-3, '08:00'),
    body: 'Book direct at Lumen and you always get our lowest rate, guaranteed, plus loyalty points and breakfast for EUR 19.50. Frozen under CRI-002 while partner sites show lower rates.',
  }),
  comm('COM-002', 'Book direct: paid social wave 3 (DE, NL)', 'external', 'Paused', 'Public', 'AUD-001', 'CNT-002', 'STK-007', -105, -4, { campaignActivityId: 'ACT-002', scheduledAt: at(-2, '12:00') }),
  comm('COM-003', 'Best-rate guarantee page', 'external', 'Paused', 'Public', 'AUD-001', 'CNT-003', 'STK-002', -132, -4, { campaignActivityId: 'ACT-003', scheduledAt: at(-128, '10:00') }),
  comm('COM-004', 'Harbourline app: book in two taps (social)', 'external', 'Live', 'Public', 'AUD-001', 'CNT-004', 'STK-007', -155, -1, { campaignActivityId: 'ACT-004', scheduledAt: at(-1, '12:00') }),
  comm('COM-005', 'New booking engine launch page', 'external', 'Briefed', 'Internal', 'AUD-001', 'CNT-005', 'STK-002', -135, -20, { campaignActivityId: 'ACT-005', scheduledAt: at(30, '09:00') }),
  comm('COM-006', 'Welcome to the Harbourline app', 'external', 'Live', 'Public', 'AUD-001', 'CNT-006', 'STK-002', -125, -30, { campaignActivityId: 'ACT-006', scheduledAt: at(-30, '08:00') }),
  comm('COM-007', 'Spa three-night package launch page', 'external', 'Rework', 'Confidential', 'AUD-002', 'CNT-007', 'STK-002', -30, -10, { campaignActivityId: 'ACT-007', scheduledAt: at(25, '10:00') }),
  comm('COM-008', 'Three nights of thermal spa at Tidewater Malaga Bay', 'external', 'Drafting', 'Confidential', 'AUD-002', 'CNT-008', 'STK-002', -9, -8, { campaignActivityId: 'ACT-008', scheduledAt: at(30, '08:00') }),
  comm('COM-009', 'Early booking 2027: UK wave', 'external', 'Completed', 'Public', 'AUD-002', 'CNT-009', 'STK-002', -42, -30, { campaignActivityId: 'ACT-010', scheduledAt: at(-30, '08:00') }),
  comm('COM-010', 'Early booking 2027: ES and DE wave', 'external', 'Paused', 'Public', 'AUD-002', 'CNT-009', 'STK-002', -36, -4, {
    campaignActivityId: 'ACT-010',
    scheduledAt: at(-2, '08:00'),
    body: 'Spanish and German waves of the early booking e-mail. The copy says the early booking rate is lower than on booking sites; held under CRI-002.',
  }),
  comm('COM-011', 'Early booking 2027: social', 'external', 'Live', 'Public', 'AUD-002', 'CNT-010', 'STK-007', -35, -10, { campaignActivityId: 'ACT-011', scheduledAt: at(-10, '12:00') }),
  comm('COM-012', 'Early booking 2027 offer page', 'external', 'Live', 'Public', 'AUD-002', 'CNT-011', 'STK-002', -42, -35, { campaignActivityId: 'ACT-012', scheduledAt: at(-37, '10:00') }),
  comm('COM-013', 'Meeting-day package venue page', 'external', 'Live', 'Public', 'AUD-005', 'CNT-012', 'STK-006', -105, -90, { campaignActivityId: 'ACT-014', scheduledAt: at(-98, '10:00') }),
  comm('COM-014', 'A meeting-day package for your next offsite', 'external', 'Live', 'Public', 'AUD-005', 'CNT-013', 'STK-006', -66, -5, { campaignActivityId: 'ACT-015', scheduledAt: at(-60, '08:00') }),
  comm('COM-015', 'Planner webinar: meeting-day package walk-through', 'external', 'Completed', 'Public', 'AUD-005', 'CNT-014', 'STK-006', -50, -40, { campaignActivityId: 'ACT-013', scheduledAt: at(-40, '14:00') }),
  comm('COM-016', 'Press release: Zurich meeting-day package', 'corporate', 'In Review', 'Confidential', 'AUD-007', 'CNT-015', 'STK-008', -14, -2, { campaignActivityId: 'ACT-016', scheduledAt: at(14, '09:00') }),
  comm('COM-017', 'Long stays at Aster London Court', 'external', 'Live', 'Public', 'AUD-003', 'CNT-016', 'STK-006', -195, -45, { campaignActivityId: 'ACT-017', scheduledAt: at(-45, '08:00') }),
  comm('COM-018', 'Aster London Court long-stay page', 'external', 'Live', 'Public', 'AUD-004', 'CNT-017', 'STK-002', -205, -60, { campaignActivityId: 'ACT-018', scheduledAt: at(-200, '10:00') }),
  comm('COM-019', 'Your stays with Aster this year', 'external', 'In Review', 'Confidential', 'AUD-003', 'CNT-018', 'STK-002', -13, -4, { campaignActivityId: 'ACT-020', scheduledAt: at(5, '08:00') }),
  comm('COM-020', 'Breakfast briefing invitation for travel buyers', 'external', 'Completed', 'Public', 'AUD-003', 'CNT-019', 'STK-006', -40, -35, { campaignActivityId: 'ACT-019', scheduledAt: at(-35, '08:00') }),
  comm('COM-021', 'Corporate monthly rate offer page', 'external', 'Idea', 'Internal', 'AUD-003', 'CNT-020', 'STK-002', -20, -12, { campaignActivityId: 'ACT-021' }),
  comm('COM-022', 'Business rooms, rethought: pilot at Lumen Amsterdam Canal', 'external', 'Scheduled', 'Internal', 'AUD-001', 'CNT-021', 'STK-002', -10, -1, { campaignActivityId: 'ACT-022', scheduledAt: at(40, '08:00') }),
  comm('COM-023', 'Business room refresh page', 'external', 'Briefed', 'Internal', 'AUD-001', 'CNT-022', 'STK-002', -9, -6, { campaignActivityId: 'ACT-023', scheduledAt: at(40, '10:00') }),
  comm('COM-024', 'Digital check-in: what changes at the front desk', 'internal', 'Approved', 'Internal', 'AUD-008', 'CNT-023', 'STK-009', -12, -6, { campaignActivityId: 'ACT-024', scheduledAt: at(10, '07:00') }),
  comm('COM-025', 'Conscious city breaks booking-page banner', 'external', 'Archived', 'Public', 'AUD-001', 'CNT-024', 'STK-002', -80, -31, { campaignActivityId: 'ACT-025', scheduledAt: at(-75, '10:00') }),
  comm('COM-026', 'Conscious city breaks social', 'external', 'Killed', 'Public', 'AUD-001', 'CNT-025', 'STK-007', -70, -39),
  comm('COM-027', 'Autumn breakfast at Lumen', 'external', 'Completed', 'Public', 'AUD-001', 'CNT-026', 'STK-002', -70, -60, {
    campaignActivityId: 'ACT-026',
    scheduledAt: at(-60, '08:00'),
    body: 'Add breakfast to your direct booking for EUR 19.50 per guest per day, in September and October (trade promotion PR-2026-07).',
  }),
  comm('COM-028', 'Breakfast add-on page update', 'external', 'In Review', 'Public', 'AUD-001', 'CNT-027', 'STK-002', -8, -3, { scheduledAt: at(3, '10:00') }),
  comm('COM-029', 'Lumen spring direct offer', 'corporate', 'Archived', 'Public', 'AUD-007', 'CNT-028', 'STK-008', -245, -150, { campaignActivityId: 'ACT-029', scheduledAt: at(-240, '09:00') }),
  comm('COM-030', 'Statement on rates shown on partner booking sites', 'corporate', 'Live', 'Public', 'AUD-007', 'CNT-029', 'STK-004', -4, -4, {
    scheduledAt: at(-4, '14:30'),
    body: 'Some partner booking sites showed Lumen and Tidewater rates below our direct rate for certain dates. We are correcting the rate plans and refunding the difference to direct guests who paid more.',
  }),
  comm('COM-031', 'Statement on allergen information at a Meridian gala dinner', 'corporate', 'Completed', 'Public', 'AUD-007', 'CNT-030', 'STK-004', -18, -17, { scheduledAt: on('2026-10-20', '10:00') }),
  comm('COM-032', 'Rate questions from guests: what to say at the desk', 'internal', 'Completed', 'Internal', 'AUD-008', 'CNT-031', 'STK-009', -4, -4, { scheduledAt: at(-4, '16:00') }),
];

/* ------------------------------------------------------------------ */
/* 15. Channel executions — one per content version, in version order */
/*                                                                     */
/* CHX-041 failed: the nl-NL autumn breakfast e-mail bounced at the    */
/* provider on a suppression-list mismatch and was not retried.        */
/* ------------------------------------------------------------------ */

/** `[communicationId, channelId, status, dayOffset, hhmm]`, row n carries CV-0n. */
const EXECUTION_ROWS: readonly [string, string, ChannelExecutionStatus, number, string][] = [
  ['COM-001', 'CHN-001', 'sent', -60, '08:00'],
  ['COM-001', 'CHN-001', 'queued', -3, '08:00'],
  ['COM-002', 'CHN-002', 'sent', -40, '12:00'],
  ['COM-002', 'CHN-002', 'queued', -2, '12:00'],
  ['COM-003', 'CHN-003', 'sent', -128, '10:00'],
  ['COM-003', 'CHN-003', 'draft', 2, '10:00'],
  ['COM-004', 'CHN-002', 'sent', -150, '12:00'],
  ['COM-004', 'CHN-002', 'sending', -1, '12:00'],
  ['COM-005', 'CHN-003', 'draft', 30, '09:00'],
  ['COM-006', 'CHN-001', 'sent', -118, '08:00'],
  ['COM-006', 'CHN-001', 'sent', -30, '08:00'],
  ['COM-007', 'CHN-003', 'draft', 25, '10:00'],
  ['COM-007', 'CHN-003', 'draft', 25, '10:05'],
  ['COM-008', 'CHN-001', 'draft', 30, '08:00'],
  ['COM-009', 'CHN-001', 'sent', -30, '08:00'],
  ['COM-010', 'CHN-001', 'queued', -2, '08:00'],
  ['COM-010', 'CHN-001', 'queued', -2, '08:05'],
  ['COM-011', 'CHN-002', 'sent', -30, '12:00'],
  ['COM-011', 'CHN-002', 'sent', -10, '12:00'],
  ['COM-012', 'CHN-003', 'sent', -37, '10:00'],
  ['COM-012', 'CHN-003', 'sent', -35, '10:00'],
  ['COM-013', 'CHN-003', 'sent', -98, '10:00'],
  ['COM-013', 'CHN-003', 'sent', -90, '10:00'],
  ['COM-014', 'CHN-001', 'sent', -60, '08:00'],
  ['COM-014', 'CHN-001', 'sent', -60, '08:05'],
  ['COM-014', 'CHN-001', 'draft', 7, '08:00'],
  ['COM-015', 'CHN-006', 'sent', -40, '14:00'],
  ['COM-016', 'CHN-004', 'draft', 14, '09:00'],
  ['COM-017', 'CHN-001', 'sent', -180, '08:00'],
  ['COM-017', 'CHN-001', 'sent', -45, '08:00'],
  ['COM-018', 'CHN-003', 'sent', -200, '10:00'],
  ['COM-019', 'CHN-001', 'draft', 5, '08:00'],
  ['COM-020', 'CHN-001', 'sent', -35, '08:00'],
  ['COM-021', 'CHN-003', 'draft', 86, '10:00'],
  ['COM-022', 'CHN-001', 'queued', 40, '08:00'],
  ['COM-023', 'CHN-003', 'draft', 40, '10:00'],
  ['COM-024', 'CHN-005', 'queued', 10, '07:00'],
  ['COM-025', 'CHN-003', 'sent', -75, '10:00'],
  ['COM-026', 'CHN-002', 'draft', -60, '12:00'],
  ['COM-027', 'CHN-001', 'sent', -60, '08:00'],
  ['COM-027', 'CHN-001', 'failed', -60, '08:05'],
  ['COM-028', 'CHN-003', 'draft', 3, '10:00'],
  ['COM-029', 'CHN-004', 'sent', -240, '09:00'],
  ['COM-029', 'CHN-004', 'sent', -240, '09:05'],
  ['COM-030', 'CHN-004', 'sent', -4, '14:30'],
  ['COM-030', 'CHN-003', 'sent', -4, '14:45'],
  ['COM-031', 'CHN-004', 'sent', -17, '10:00'],
  ['COM-031', 'CHN-004', 'sent', -17, '10:05'],
  ['COM-032', 'CHN-005', 'sent', -4, '16:00'],
];

export const channelExecutions: ChannelExecution[] = EXECUTION_ROWS.map(([communicationId, channelId, status, offset, hhmm], i) => {
  const n = String(i + 1).padStart(3, '0');
  return {
    id: `CHX-${n}`,
    communicationId,
    channelId,
    contentVersionId: `CV-${n}`,
    scheduledAt: at(offset, hhmm),
    status,
    createdAt: at(Math.min(offset, -1) - 2, '07:00'),
    updatedAt: at(Math.min(offset, -1), hhmm),
  };
});

/* ------------------------------------------------------------------ */
/* 16. Approvals                                                       */
/*                                                                     */
/* APR-009 is the non-waivable legal failure: "carbon-neutral stays"   */
/* rejected under POL-002 on 2026-09-28, the data set's claim review   */
/* CLM-2026-002. APR-011 is breached and escalated: a personalised     */
/* send held because the booking-software contract has no signed data  */
/* processing addendum (GAP-01).                                       */
/* ------------------------------------------------------------------ */

const approval = (
  id: string,
  subjectEntity: Approval['subjectEntity'],
  subjectId: string,
  workflowStageId: string,
  approver: string,
  status: Approval['status'],
  slaDueAt: string,
  extra: { subjectVersionId?: string; decidedAt?: string; comment?: string; createdAt?: string } = {},
): Approval => {
  const createdAt = extra.createdAt ?? new Date(Date.parse(slaDueAt) - 2 * DAY_MS).toISOString().replace('.000Z', 'Z');
  return {
    id,
    subjectEntity,
    subjectId,
    ...(extra.subjectVersionId ? { subjectVersionId: extra.subjectVersionId } : {}),
    workflowStageId,
    approverStakeholderId: approver,
    status,
    slaDueAt,
    ...(extra.decidedAt ? { decidedAt: extra.decidedAt } : {}),
    ...(extra.comment ? { comment: extra.comment } : {}),
    createdAt,
    updatedAt: extra.decidedAt && extra.decidedAt > createdAt ? extra.decidedAt : createdAt,
  };
};

export const approvals: Approval[] = [
  approval('APR-001', 'Brief', 'BRF-001', 'WFS-004', 'STK-001', 'Approved', at(-152), { decidedAt: at(-153, '11:00'), comment: 'Approved. Lead with what direct guests get, not with the discount.' }),
  approval('APR-002', 'Brief', 'BRF-002', 'WFS-004', 'STK-001', 'Approved', at(-160), { decidedAt: at(-161, '15:00') }),
  approval('APR-003', 'Brief', 'BRF-003', 'WFS-004', 'STK-001', 'In Review', at(1, '12:00'), { comment: 'Holding sign-off until the launch page carries the hours and the minimum age (CLM-2026-001).' }),
  approval('APR-004', 'Brief', 'BRF-004', 'WFS-004', 'STK-001', 'Approved', at(-50), { decidedAt: at(-51, '10:00') }),
  approval('APR-005', 'Brief', 'BRF-005', 'WFS-004', 'STK-001', 'Approved', at(-108), { decidedAt: at(-109, '12:00'), comment: 'Approved. Capacity figures straight from the fact sheet (POL-011).' }),
  approval('APR-006', 'Content', 'CNT-001', 'WFS-003', 'STK-006', 'Approved', at(-120), { subjectVersionId: 'CV-002', decidedAt: at(-121, '10:00') }),
  approval('APR-007', 'Content', 'CNT-003', 'WFS-006', 'STK-003', 'Approved', at(-130), { subjectVersionId: 'CV-005', decidedAt: at(-131, '16:00'), comment: 'Approved under the LGL-002 best-rate wording in force at the time.' }),
  approval('APR-008', 'Content', 'CNT-007', 'WFS-006', 'STK-003', 'Changes Requested', on('2026-10-14', '17:00'), {
    subjectVersionId: 'CV-012',
    comment: 'POL-004: the thermal spa circuit is "included" with no opening hours or minimum age. Claim review CLM-2026-001 approved the wording with changes on 2026-10-12: add the opening hours and the age limit, then resubmit.',
  }),
  approval('APR-009', 'Content', 'CNT-024', 'WFS-006', 'STK-003', 'Rejected', on('2026-09-29', '17:00'), {
    subjectVersionId: 'CV-038',
    decidedAt: on('2026-09-28', '16:00'),
    comment: 'Rejected under POL-002 and claim review CLM-2026-002: "carbon-neutral stays" has no substantiation. Not waivable. Withdraw the wording from all channels, including booking pages and partner listings.',
  }),
  approval('APR-010', 'Campaign', 'CMP-010', 'WFS-007', 'STK-001', 'Withdrawn', at(-30), { decidedAt: at(-31, '11:00'), comment: 'Withdrawn with the campaign: its core claim failed CLM-2026-002, and a guest complaint on 2026-10-05 found the wording still on a booking page.' }),
  approval('APR-011', 'Content', 'CNT-018', 'WFS-006', 'STK-003', 'Escalated', at(-4, '12:00'), {
    subjectVersionId: 'CV-032',
    comment: 'Held under POL-006: the send uses booking history from Vantage Booking Tech, and the booking-software contract has no signed data processing addendum (GAP-01, matter LG-0040, due 2026-11-30). Escalated to the Group Chief Operating Officer.',
  }),
  approval('APR-012', 'Content', 'CNT-020', 'WFS-001', 'STK-002', 'Expired', at(-12, '10:00'), { subjectVersionId: 'CV-034', comment: 'Lapsed: the corporate monthly rate is at concept (G1), and POL-010 does not allow a concept rate to be shown as available.' }),
  approval('APR-013', 'Content', 'CNT-021', 'WFS-003', 'STK-006', 'Requested', at(2, '12:00'), { subjectVersionId: 'CV-035' }),
  approval('APR-014', 'Content', 'CNT-015', 'WFS-002', 'STK-004', 'In Review', at(1, '09:00'), { subjectVersionId: 'CV-028' }),
  approval('APR-015', 'Content', 'CNT-027', 'WFS-006', 'STK-003', 'In Review', on('2026-11-03', '17:00'), {
    subjectVersionId: 'CV-042',
    comment: 'Claim review CLM-2026-003 (organic breakfast) under review since 2026-10-30; supplier certificate requested from Harvest Fresh Foods Ltd. POL-003 holds the wording until it arrives.',
  }),
  approval('APR-016', 'Content', 'CNT-029', 'WFS-016', 'STK-004', 'Approved', at(-4, '11:00'), { subjectVersionId: 'CV-045', decidedAt: at(-4, '10:48'), createdAt: at(-4, '10:30'), comment: 'Holding statement cleared under CRI-002.' }),
  approval('APR-017', 'Communication', 'COM-030', 'WFS-017', 'STK-003', 'Approved', at(-4, '11:00'), { decidedAt: at(-4, '10:55'), createdAt: at(-4, '10:31') }),
  approval('APR-018', 'Communication', 'COM-001', 'WFS-016', 'STK-004', 'Approved', at(-4, '11:15'), { decidedAt: at(-4, '10:58'), createdAt: at(-4, '10:45'), comment: 'Freeze cleared under CRI-002.' }),
  approval('APR-019', 'Communication', 'COM-010', 'WFS-016', 'STK-004', 'Approved', at(-4, '11:15'), { decidedAt: at(-4, '11:02'), createdAt: at(-4, '10:45'), comment: 'Freeze cleared under CRI-002.' }),
  approval('APR-020', 'Campaign', 'CMP-001', 'WFS-007', 'STK-001', 'Approved', at(-131), { decidedAt: at(-132, '10:00') }),
  approval('APR-021', 'Campaign', 'CMP-002', 'WFS-007', 'STK-001', 'Approved', at(-152), { decidedAt: at(-153, '10:00') }),
  approval('APR-022', 'Campaign', 'CMP-003', 'WFS-007', 'STK-001', 'Requested', at(3, '12:00')),
  approval('APR-023', 'Campaign', 'CMP-004', 'WFS-007', 'STK-001', 'Approved', at(-39), { decidedAt: at(-40, '10:00') }),
  approval('APR-024', 'Campaign', 'CMP-005', 'WFS-007', 'STK-001', 'Approved', at(-100), { decidedAt: at(-101, '10:00') }),
  approval('APR-025', 'Campaign', 'CMP-006', 'WFS-007', 'STK-001', 'Approved', at(-202), { decidedAt: at(-203, '10:00') }),
  approval('APR-026', 'Content', 'CNT-012', 'WFS-003', 'STK-006', 'Approved', at(-92), { subjectVersionId: 'CV-023', decidedAt: at(-93, '14:00') }),
  approval('APR-027', 'Content', 'CNT-009', 'WFS-003', 'STK-006', 'Approved', at(-33), { subjectVersionId: 'CV-016', decidedAt: at(-34, '14:00') }),
  approval('APR-028', 'Content', 'CNT-013', 'WFS-006', 'STK-003', 'In Review', at(7, '12:00'), { subjectVersionId: 'CV-026', comment: 'de-CH variant held: the Swiss consent row awaits legal confirmation (data set open item 2), and the LGL-008 wording is under review.' }),
  approval('APR-029', 'Asset', 'AST-002', 'WFS-003', 'STK-006', 'Requested', at(20, '12:00'), { comment: 'Keep using the Tidewater wordmark in Spain while trademark TM-002 is in renewal (due 2026-12-15)?' }),
  approval('APR-030', 'Content', 'CNT-030', 'WFS-016', 'STK-004', 'Approved', on('2026-10-19', '10:00'), { subjectVersionId: 'CV-047', decidedAt: on('2026-10-19', '09:20'), createdAt: on('2026-10-19', '08:30') }),
  approval('APR-031', 'Campaign', 'CMP-009', 'WFS-007', 'STK-001', 'Approved', at(-7), { decidedAt: at(-8, '10:00') }),
  approval('APR-032', 'Content', 'CNT-023', 'WFS-003', 'STK-006', 'Approved', at(-5), { subjectVersionId: 'CV-037', decidedAt: at(-6, '10:00') }),
  approval('APR-033', 'Content', 'CNT-016', 'WFS-003', 'STK-006', 'Approved', at(-47), { subjectVersionId: 'CV-030', decidedAt: at(-48, '10:00') }),
  approval('APR-034', 'Content', 'CNT-009', 'WFS-003', 'STK-006', 'Approved', at(-33), { subjectVersionId: 'CV-017', decidedAt: at(-34, '14:10') }),
];

/* ------------------------------------------------------------------ */
/* 17. Crisis                                                          */
/* ------------------------------------------------------------------ */

export const crisisIncidents: CrisisIncident[] = [
  {
    id: 'CRI-001',
    title: 'Allergen information missing at a Meridian gala dinner (Zurich)',
    severity: 'Medium',
    status: 'Resolved',
    classification: 'Public',
    summary:
      'At a gala dinner at Meridian Zurich Conference Centre on 2026-10-18, menu cards carried no allergen information (complaint case CMP-2026-001402, now closed). The guests affected were contacted, a statement was issued, and every banquet menu now carries an allergen card. Claim review CLM-2026-004 (locally sourced menu) was not affected.',
    holdingStatementContentId: 'CNT-030',
    warRoomStakeholderIds: ['STK-004', 'STK-003', 'STK-006', 'STK-005'],
    affectedBrandIds: ['BRD-MRD'],
    affectedRegionIds: ['REG-CH'],
    declaredAt: on('2026-10-18', '21:40'),
    resolvedAt: on('2026-10-24', '16:00'),
    createdAt: on('2026-10-18', '21:40'),
    updatedAt: on('2026-10-24', '16:00'),
  },
  {
    id: 'CRI-002',
    title: 'Rate parity breach: partner sites below the direct rate',
    severity: 'High',
    status: 'Active',
    classification: 'Public',
    summary:
      'Revenue management confirmed that Stellar Booking Hub and Wayfinder Travel showed Lumen and Tidewater rates below the Harbourline direct rate for some November and December dates, after a rate-plan mapping change. It was first seen in guest complaint CMP-2026-001655 (2026-10-22, open). Every claim that the direct rate is the lowest is frozen until parity is verified daily; direct guests who paid more are refunded the difference.',
    holdingStatementContentId: 'CNT-029',
    warRoomStakeholderIds: ['STK-004', 'STK-001', 'STK-003', 'STK-007', 'STK-011'],
    affectedBrandIds: ['BRD-LUM', 'BRD-TDW'],
    affectedRegionIds: ['REG-DE', 'REG-NL', 'REG-ES'],
    declaredAt: at(-4, '10:12'),
    createdAt: at(-4, '10:12'),
    updatedAt: at(-1, '09:00'),
  },
];

/* ------------------------------------------------------------------ */
/* 18. Journeys                                                        */
/* ------------------------------------------------------------------ */

export const journeys: Journey[] = [
  {
    id: 'JRN-001',
    name: 'Lumen book-direct nurture',
    audienceId: 'AUD-001',
    nodes: [
      { id: 'N-001', type: 'trigger', label: 'Rate calendar viewed on a Lumen page' },
      { id: 'N-002', type: 'audience', label: 'Leisure guests, city breaks', config: { audienceId: 'AUD-001' } },
      { id: 'N-003', type: 'send', label: 'Best-rate promise e-mail', config: { communicationId: 'COM-001' } },
      { id: 'N-004', type: 'wait', label: 'Wait 7 days', config: { waitDays: 7 } },
      { id: 'N-005', type: 'condition', label: 'Booked direct?', config: { condition: 'booking.channel = RT-DIR' } },
      { id: 'N-006', type: 'send', label: 'App welcome', config: { communicationId: 'COM-006' } },
      { id: 'N-007', type: 'exit', label: 'Booked direct: exit to pre-arrival' },
    ],
    edges: [
      { from: 'N-001', to: 'N-002' },
      { from: 'N-002', to: 'N-003' },
      { from: 'N-003', to: 'N-004' },
      { from: 'N-004', to: 'N-005' },
      { from: 'N-005', to: 'N-006', label: 'No' },
      { from: 'N-005', to: 'N-007', label: 'Yes' },
      { from: 'N-006', to: 'N-007' },
    ],
    version: 4,
    status: 'Paused',
    createdAt: at(-125, '09:00'),
    updatedAt: at(-4, '11:12'),
  },
  {
    id: 'JRN-002',
    name: 'Aster corporate long-stay nurture',
    audienceId: 'AUD-003',
    nodes: [
      { id: 'N-101', type: 'trigger', label: 'Long-stay enquiry received' },
      { id: 'N-102', type: 'audience', label: 'Corporate travel buyers (accounts)', config: { segmentId: 'SEG-005' } },
      { id: 'N-103', type: 'send', label: 'Long stays at Aster London Court', config: { communicationId: 'COM-017' } },
      { id: 'N-104', type: 'wait', label: 'Wait 14 days', config: { waitDays: 14 } },
      { id: 'N-105', type: 'branch', label: 'Split by account size', config: { splitPct: 50 } },
      { id: 'N-106', type: 'send', label: 'Breakfast briefing invitation', config: { communicationId: 'COM-020' } },
      { id: 'N-107', type: 'send', label: 'Booking-history e-mail (held, GAP-01)', config: { communicationId: 'COM-019' } },
      { id: 'N-108', type: 'exit', label: 'Hand to the corporate account manager' },
    ],
    edges: [
      { from: 'N-101', to: 'N-102' },
      { from: 'N-102', to: 'N-103' },
      { from: 'N-103', to: 'N-104' },
      { from: 'N-104', to: 'N-105' },
      { from: 'N-105', to: 'N-106', label: 'Large account' },
      { from: 'N-105', to: 'N-107', label: 'Returning account' },
      { from: 'N-106', to: 'N-108' },
      { from: 'N-107', to: 'N-108' },
    ],
    version: 3,
    status: 'Active',
    createdAt: at(-200, '09:00'),
    updatedAt: at(-13, '10:00'),
  },
  {
    id: 'JRN-003',
    name: 'Tidewater spa package pre-arrival',
    audienceId: 'AUD-002',
    nodes: [
      { id: 'N-201', type: 'trigger', label: 'Spa package booked' },
      { id: 'N-202', type: 'audience', label: 'Coastal resort guests and families', config: { audienceId: 'AUD-002' } },
      { id: 'N-203', type: 'send', label: 'Your three nights of thermal spa', config: { communicationId: 'COM-008' } },
      { id: 'N-204', type: 'wait', label: 'Wait until 3 days before arrival', config: { waitDays: 3 } },
      { id: 'N-205', type: 'exit', label: 'Hand to the Malaga Bay front desk' },
    ],
    edges: [
      { from: 'N-201', to: 'N-202' },
      { from: 'N-202', to: 'N-203' },
      { from: 'N-203', to: 'N-204' },
      { from: 'N-204', to: 'N-205' },
    ],
    version: 1,
    status: 'Draft',
    createdAt: at(-9, '09:00'),
    updatedAt: at(-8, '09:20'),
  },
];

/* ------------------------------------------------------------------ */
/* 19. KPIs and metric results                                         */
/*                                                                     */
/* KPI-001 to KPI-005 carry the data set's targets and YTD actuals     */
/* (S1–S5; KPI-01 and KPI-02 of its KPI dictionary). KPI-006 to        */
/* KPI-012 are invented campaign measures. KPI-007 and KPI-008 have no */
/* rows: their campaigns have not started. The data set's NPS and net  */
/* revenue per stay have no target, so they are metric rows without a  */
/* KPI (FR-8.3.02: a cell with no target is neutral, not a target).    */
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
  created: number,
  updated: number,
): KPI => ({ id, name, metricKey, tier, unit, direction, target, period, attachedTo, createdAt: at(created, '10:00'), updatedAt: at(updated, '15:30') });

export const kpis: KPI[] = [
  kpi('KPI-001', 'Direct share of stays (KPI-01, S1)', 'direct_share_of_stays', 'business', '%', 'up', 38.0, 'FY2026', { strategyId: 'STR-001' }, -310, -5),
  kpi('KPI-002', 'Complaints per 100,000 stays (KPI-02, S3)', 'complaints_per_100k_stays', 'engagement', 'per 100,000 stays', 'down', 120.0, 'FY2026', { strategyId: 'STR-003' }, -310, -5),
  kpi('KPI-003', 'Trade spend as % of gross sales (S2)', 'trade_intensity', 'business', '%', 'down', 14.0, 'FY2026', { strategyId: 'STR-002' }, -310, -5),
  kpi('KPI-004', 'Annualised front-of-house attrition (S4)', 'attrition_annualised', 'business', '%', 'down', 18.0, 'FY2026', { strategyId: 'STR-004' }, -310, -5),
  kpi('KPI-005', 'On time in full, all markets (S5)', 'otif', 'business', '%', 'up', 95.0, 'FY2026', { strategyId: 'STR-005' }, -310, -5),
  kpi('KPI-006', 'App direct bookings', 'app_direct_bookings', 'conversion', 'stays', 'up', 40000, 'H2-2026', { campaignId: 'CMP-002' }, -170, -2),
  kpi('KPI-007', 'Spa package bookings', 'spa_package_bookings', 'conversion', 'packages', 'up', 2800, 'Q1-2027', { campaignId: 'CMP-003' }, -60, -10),
  kpi('KPI-008', 'Corporate monthly rate enquiries', 'corporate_rate_enquiries', 'conversion', 'count', 'up', 120, 'FY2027', { campaignId: 'CMP-007' }, -21, -9),
  kpi('KPI-009', 'Meeting-day quote requests', 'meeting_day_quote_requests', 'conversion', 'count', 'up', 900, 'H2-2026', { campaignId: 'CMP-005' }, -120, -3),
  kpi('KPI-010', 'Breakfast add-ons sold', 'breakfast_addons', 'conversion', 'count', 'up', 48000, 'H2-2026', { campaignId: 'CMP-011' }, -90, -5),
  kpi('KPI-011', 'Book-direct reach', 'impressions', 'reach', 'count', 'up', 10000000, 'H2-2026', { campaignId: 'CMP-001' }, -160, -4),
  kpi('KPI-012', 'Lumen guest e-mail open rate', 'email_open_rate', 'engagement', '%', 'up', 32, 'FY2026', { campaignId: 'CMP-011' }, -90, -5),
];

/** Ten ISO week starts (Mondays) ending in the clock's week, 2026-08-31 to 2026-11-02. */
const WEEK_OFFSETS = [-67, -60, -53, -46, -39, -32, -25, -18, -11, -4] as const;
const METRIC_WEEKS = WEEK_OFFSETS.map((o) => d(o));
/** Each week rolls up a week later; the clock's own week is partial and rolls up the day before the clock. */
const ROLLUP_AT = WEEK_OFFSETS.map((o, i) => at(i === WEEK_OFFSETS.length - 1 ? -1 : o + 7, '06:00'));

/** Monthly data-set figures are recorded on the month's first Monday. */
const MONTH_PERIOD = { '2026-08': '2026-08-03', '2026-09': '2026-09-07', '2026-10': '2026-10-05' } as const;
const MONTH_ROLLUP = { '2026-08': on('2026-09-04', '06:00'), '2026-09': on('2026-10-05', '06:00'), '2026-10': on('2026-11-05', '06:00') } as const;
/** Year-to-date figures (to 31 October 2026) sit in the week that contains 31 October. */
const YTD_PERIOD = '2026-10-26';
const YTD_ROLLUP = on('2026-11-05', '06:30');

let metricSeq = 0;
const nextMetricId = (): string => `MR-${String(++metricSeq).padStart(3, '0')}`;

function weekly(kpiId: string | undefined, metricKey: string, dimensions: MetricResult['dimensions'], values: number[]): MetricResult[] {
  return values.map((value, i) => ({
    id: nextMetricId(),
    ...(kpiId ? { kpiId } : {}),
    metricKey,
    value,
    period: METRIC_WEEKS[i],
    dimensions,
    createdAt: ROLLUP_AT[i],
    updatedAt: ROLLUP_AT[i],
  }));
}

function monthly(metricKey: string, dimensions: MetricResult['dimensions'], byMonth: Record<keyof typeof MONTH_PERIOD, number>): MetricResult[] {
  return (Object.keys(MONTH_PERIOD) as (keyof typeof MONTH_PERIOD)[]).map((month) => ({
    id: nextMetricId(),
    metricKey,
    value: byMonth[month],
    period: MONTH_PERIOD[month],
    dimensions,
    createdAt: MONTH_ROLLUP[month],
    updatedAt: MONTH_ROLLUP[month],
  }));
}

function ytd(kpiId: string | undefined, metricKey: string, dimensions: MetricResult['dimensions'], value: number): MetricResult {
  return {
    id: nextMetricId(),
    ...(kpiId ? { kpiId } : {}),
    metricKey,
    value,
    period: YTD_PERIOD,
    dimensions,
    createdAt: YTD_ROLLUP,
    updatedAt: YTD_ROLLUP,
  };
}

const LUM = { brandId: 'BRD-LUM', businessUnitId: 'BU-LEI' };
const TDW = { brandId: 'BRD-TDW', businessUnitId: 'BU-LEI' };
const ASR = { brandId: 'BRD-ASR', businessUnitId: 'BU-CORP' };
const MRD = { brandId: 'BRD-MRD', businessUnitId: 'BU-CORP' };

export const metricResults: MetricResult[] = [
  /* --- The data set's figures (year to date to 31 October 2026) --- */
  // KPI-01 on the basis its target is set for (Marketing Tool Demo scorecard): Lumen 42.5, Tidewater 40.0.
  ytd('KPI-001', 'direct_share_of_stays', LUM, 42.5),
  ytd('KPI-001', 'direct_share_of_stays', TDW, 40.0),
  // The group figure Strategy S1 reports (34.6), kept apart: open item 14 says the bases differ.
  ytd(undefined, 'direct_share_of_stays_group', {}, 34.6),
  ytd('KPI-002', 'complaints_per_100k_stays', {}, 134.0),
  ytd('KPI-003', 'trade_intensity', {}, 15.2),
  ytd('KPI-004', 'attrition_annualised', {}, 16.4),
  ytd('KPI-005', 'otif', {}, 94.1),
  // No target in the data set, so no KPI: NPS 40.1 and net revenue per stay EUR 153.9 (group).
  ytd(undefined, 'nps', {}, 40.1),
  ytd(undefined, 'net_revenue_per_stay_eur', {}, 153.9),

  /* --- The data set's monthly figures, August to October 2026 --- */
  ...monthly('stays', LUM, { '2026-08': 129710, '2026-09': 105797, '2026-10': 100000 }),
  ...monthly('stays', TDW, { '2026-08': 66122, '2026-09': 36327, '2026-10': 26122 }),
  ...monthly('stays', ASR, { '2026-08': 38421, '2026-09': 34211, '2026-10': 32895 }),
  ...monthly('stays', MRD, { '2026-08': 26923, '2026-09': 26538, '2026-10': 25385 }),
  ...monthly('gross_sales_eur', LUM, { '2026-08': 17900000, '2026-09': 14600000, '2026-10': 13800000 }),
  ...monthly('gross_sales_eur', TDW, { '2026-08': 16200000, '2026-09': 8900000, '2026-10': 6400000 }),
  ...monthly('gross_sales_eur', ASR, { '2026-08': 7300000, '2026-09': 6500000, '2026-10': 6250000 }),
  ...monthly('gross_sales_eur', MRD, { '2026-08': 7000000, '2026-09': 6900000, '2026-10': 6600000 }),
  ...monthly('complaints', LUM, { '2026-08': 150, '2026-09': 118, '2026-10': 109 }),
  ...monthly('complaints', TDW, { '2026-08': 92, '2026-09': 61, '2026-10': 58 }),
  ...monthly('complaints', ASR, { '2026-08': 33, '2026-09': 27, '2026-10': 30 }),
  ...monthly('complaints', MRD, { '2026-08': 48, '2026-09': 47, '2026-10': 43 }),
  ...monthly('complaints_per_100k_monthly', {}, { '2026-08': 123.7, '2026-09': 124.7, '2026-10': 130.2 }),
  ...monthly('otif_monthly', {}, { '2026-08': 94.6, '2026-09': 94.0, '2026-10': 93.4 }),

  /* --- Invented weekly campaign measures, 2026-08-31 to 2026-11-02 --- */
  // KPI-006: 19,780 app bookings against 40,000 — off track; the booking engine upgrade is overdue.
  ...weekly('KPI-006', 'app_direct_bookings', { campaignId: 'CMP-002', channelId: 'CHN-003', ...LUM }, [1650, 1720, 1810, 1880, 1940, 2010, 2080, 2150, 2230, 2310]),
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-002', channelId: 'CHN-002', ...LUM }, [610000, 640000, 655000, 670000, 690000, 705000, 720000, 735000, 750000, 760000]),
  ...weekly(undefined, 'clicks', { campaignId: 'CMP-002', channelId: 'CHN-002', ...LUM }, [21000, 22100, 22800, 23400, 24100, 24700, 25200, 25800, 26300, 26900]),
  // KPI-011: 8.93m against 10m — at risk; the last week collapses when CRI-002 freezes the campaign.
  ...weekly('KPI-011', 'impressions', { campaignId: 'CMP-001', channelId: 'CHN-002', ...LUM, regionId: 'REG-DE' }, [820000, 860000, 900000, 940000, 980000, 1010000, 1040000, 1060000, 1080000, 240000]),
  ...weekly(undefined, 'clicks', { campaignId: 'CMP-001', channelId: 'CHN-002', ...LUM, regionId: 'REG-DE' }, [16400, 17200, 18000, 18800, 19600, 20200, 20800, 21200, 21600, 4800]),
  // KPI-009: 656 quote requests against 900 — at risk.
  ...weekly('KPI-009', 'meeting_day_quote_requests', { campaignId: 'CMP-005', channelId: 'CHN-003', ...MRD, regionId: 'REG-CH' }, [42, 48, 55, 61, 66, 70, 74, 78, 80, 82]),
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-005', channelId: 'CHN-003', ...MRD, regionId: 'REG-CH' }, [38000, 40500, 42000, 44000, 46000, 47500, 49000, 50500, 52000, 53000]),
  // KPI-010: 44,600 breakfast add-ons against 48,000 — on track; the campaign ran September and October.
  ...weekly('KPI-010', 'breakfast_addons', { campaignId: 'CMP-011', channelId: 'CHN-001', ...LUM }, [4200, 4800, 5100, 5300, 5400, 5200, 5000, 4700, 4300, 600]),
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-011', channelId: 'CHN-002', ...LUM }, [520000, 560000, 590000, 610000, 600000, 580000, 560000, 530000, 490000, 20000]),
  // KPI-012: mean 30.6% against 32% — on track.
  ...weekly('KPI-012', 'email_open_rate', { campaignId: 'CMP-011', channelId: 'CHN-001', ...LUM }, [29.4, 29.8, 30.1, 30.5, 30.2, 30.9, 31.2, 31.0, 31.5, 31.8]),
  // Tidewater early booking: reach and clicks from its start on 2026-09-30.
  ...weekly(undefined, 'impressions', { campaignId: 'CMP-004', channelId: 'CHN-002', ...TDW, regionId: 'REG-ES' }, [0, 0, 0, 0, 0, 410000, 520000, 560000, 590000, 610000]),
  ...weekly(undefined, 'clicks', { campaignId: 'CMP-004', channelId: 'CHN-002', ...TDW, regionId: 'REG-ES' }, [0, 0, 0, 0, 0, 9800, 12400, 13300, 14100, 14600]),
];

/* ------------------------------------------------------------------ */
/* 20. PR — media contacts and coverage (invented, fictional outlets;  */
/* contacts carry role-based names as the data set names no one)       */
/* ------------------------------------------------------------------ */

const media = (id: string, name: string, outlet: string, beat: string, regionId: string, relationship: MediaContact['relationship'], email: string, last: number): MediaContact => ({
  id,
  name,
  outlet,
  beat,
  regionId,
  relationship,
  email,
  lastInteractionAt: at(last, '14:00'),
  createdAt: at(-600, '09:00'),
  updatedAt: at(last, '14:00'),
});

export const mediaContacts: MediaContact[] = [
  media('MCT-001', 'Reisezeit hotels correspondent', 'Reisezeit Magazin', 'City hotels and travel', 'REG-DE', 'Strong', 'hotels@reisezeit.example', -3),
  media('MCT-002', 'Stadtgids travel editor', 'Stadtgids Weekly', 'City breaks', 'REG-NL', 'Warm', 'reizen@stadtgids.example', -20),
  media('MCT-003', 'Diario de la Costa travel desk', 'Diario de la Costa', 'Coastal tourism', 'REG-ES', 'Warm', 'viajes@diariodelacosta.example', -35),
  media('MCT-004', 'Venue and Event Review meetings editor', 'Venue and Event Review', 'Meetings and events', 'REG-UK', 'Strong', 'editor@venueeventreview.example', -12),
  media('MCT-005', 'Corporate Traveller business travel correspondent', 'The Corporate Traveller', 'Corporate travel and serviced apartments', 'REG-UK', 'Warm', 'desk@corporatetraveller.example', -40),
  media('MCT-006', 'Wirtschaftsblatt hospitality reporter', 'Zuercher Wirtschaftsblatt', 'Hospitality and business', 'REG-CH', 'New', 'gastro@wirtschaftsblatt.example', -16),
  media('MCT-007', 'Verbraucher Heute consumer affairs reporter', 'Verbraucher Heute', 'Consumer rights and pricing', 'REG-DE', 'New', 'redaktion@verbraucherheute.example', -3),
  media('MCT-008', 'Alpine Table food and drink editor', 'Alpine Table Journal', 'Food, allergens and hotels', 'REG-CH', 'Warm', 'food@alpinetable.example', -16),
];

const coverage = (id: string, headline: string, outlet: string, publishedAt: string, sentiment: CoverageItem['sentiment'], reach: number, extra: { mediaContactId?: string; campaignId?: string; communicationId?: string; url?: string }): CoverageItem => ({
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
  coverage('COV-001', 'Zurich venue launches a one-line meeting-day package', 'Venue and Event Review', at(-90, '06:00'), 'Positive', 42000, { mediaContactId: 'MCT-004', campaignId: 'CMP-005', communicationId: 'COM-013', url: 'https://venueeventreview.example/zurich-meeting-day' }),
  coverage('COV-002', 'Aster London Court courts project teams with monthly invoicing', 'The Corporate Traveller', at(-40, '06:00'), 'Positive', 28000, { mediaContactId: 'MCT-005', campaignId: 'CMP-006', communicationId: 'COM-017' }),
  coverage('COV-003', 'Lumen spring offer: breakfast and late check-out for direct guests', 'Reisezeit Magazin', at(-238, '06:00'), 'Positive', 180000, { mediaContactId: 'MCT-001', campaignId: 'CMP-012', communicationId: 'COM-029' }),
  coverage('COV-004', 'Hotel group drops "carbon-neutral" wording after review', 'Verbraucher Heute', at(-30, '06:00'), 'Negative', 95000, { mediaContactId: 'MCT-007', campaignId: 'CMP-010' }),
  coverage('COV-005', 'Guests find hotel rates cheaper on booking sites than direct', 'Verbraucher Heute', at(-3, '06:00'), 'Negative', 210000, { mediaContactId: 'MCT-007', campaignId: 'CMP-001' }),
  coverage('COV-006', 'Harbourline to refund direct guests after partner-site rate mismatch', 'Reisezeit Magazin', at(-3, '11:00'), 'Neutral', 160000, { mediaContactId: 'MCT-001', communicationId: 'COM-030' }),
  coverage('COV-007', 'Gala dinner allergen lapse: Zurich venue apologises', 'Zuercher Wirtschaftsblatt', on('2026-10-21', '06:00'), 'Neutral', 54000, { mediaContactId: 'MCT-006', communicationId: 'COM-031' }),
  coverage('COV-008', 'Tidewater opens early booking for summer 2027', 'Diario de la Costa', at(-35, '06:00'), 'Positive', 120000, { mediaContactId: 'MCT-003', campaignId: 'CMP-004', communicationId: 'COM-012' }),
];

/* ------------------------------------------------------------------ */
/* 21. Market — competitors (invented) and trends (data set figures)   */
/* ------------------------------------------------------------------ */

export const competitors: Competitor[] = [
  {
    id: 'CPT-001',
    name: 'Kranich City Hotels',
    focusBrandIds: ['BRD-LUM'],
    summary: 'A fictional city-hotel chain in Germany and the Netherlands that buys visibility on the online travel agencies rather than building a direct channel. The rate Lumen guests most often compare against.',
    moves: [
      { date: d(-28), moveType: 'pricing', title: 'Member rate 10% below its OTA rate', note: 'Sharpens the direct-versus-OTA comparison in Berlin and Amsterdam.' },
      { date: d(-9), moveType: 'campaign', title: 'Double loyalty points on direct winter bookings' },
    ],
    alertTriggers: ['Any rate below Lumen on Stellar Booking Hub for the same dates', 'Loyalty promotions in DE or NL'],
    createdAt: at(-500, '09:00'),
    updatedAt: at(-9, '10:00'),
  },
  {
    id: 'CPT-002',
    name: 'Costaluz Resorts',
    focusBrandIds: ['BRD-TDW'],
    summary: 'A fictional coastal resort group on the Spanish coast, selling spa packages through Wayfinder Travel and its own site.',
    moves: [
      { date: d(-21), moveType: 'launch', title: 'Four-night spa package with hours and age policy on the package page' },
      { date: d(-14), moveType: 'partnership', title: 'Exclusive winter allocation with Wayfinder Travel' },
    ],
    alertTriggers: ['Spa package launches in Andalucia', 'Wayfinder Travel exclusives'],
    createdAt: at(-500, '09:10'),
    updatedAt: at(-14, '10:00'),
  },
  {
    id: 'CPT-003',
    name: 'Seefeld Congress Venues',
    focusBrandIds: ['BRD-MRD', 'BRD-ASR'],
    summary: 'A fictional conference-venue operator in Switzerland and southern Germany, competing for corporate events and long-stay project teams.',
    moves: [
      { date: d(-33), moveType: 'pricing', title: 'Day delegate rate cut for first-quarter events' },
      { date: d(-6), moveType: 'launch', title: 'Serviced apartments next to its Zurich venue' },
    ],
    alertTriggers: ['Day-rate changes in Zurich', 'New serviced-apartment openings near Meridian venues'],
    createdAt: at(-500, '09:20'),
    updatedAt: at(-6, '10:00'),
  },
];

const SHARE_SOURCE = 'Strategy tab: illustrative synthetic industry panel, not a published source';

const trend = (id: string, label: string, businessUnitId: string, series: MarketTrend['series'], unit: string, insight: string, sourceLabel: string, confidence: number): MarketTrend => ({
  id,
  label,
  businessUnitId,
  series,
  unit,
  insight,
  sourceLabel,
  confidence,
  createdAt: at(-300, '09:00'),
  updatedAt: at(-5, '09:00'),
});

export const marketTrends: MarketTrend[] = [
  trend('TRD-001', 'Share of hotel room-nights in group segments, Germany', 'BU-LEI', [{ period: '2025', value: 3.8 }, { period: '2026 YTD', value: 4.0 }], '%', 'Germany gained 0.2 points, the largest gain of the five markets.', SHARE_SOURCE, 0.6),
  trend('TRD-002', 'Share of hotel room-nights in group segments, Netherlands', 'BU-LEI', [{ period: '2025', value: 2.9 }, { period: '2026 YTD', value: 3.0 }], '%', 'The Netherlands gained 0.1 points.', SHARE_SOURCE, 0.6),
  trend('TRD-003', 'Share of hotel room-nights in group segments, Spain', 'BU-LEI', [{ period: '2025', value: 2.1 }, { period: '2026 YTD', value: 2.2 }], '%', 'Spain gained 0.1 points; Tidewater is capacity-constrained in peak months.', SHARE_SOURCE, 0.6),
  trend('TRD-004', 'Share of hotel room-nights in group segments, United Kingdom', 'BU-CORP', [{ period: '2025', value: 1.7 }, { period: '2026 YTD', value: 1.6 }], '%', 'The United Kingdom is the only market that lost share (-0.1 points).', SHARE_SOURCE, 0.6),
  trend('TRD-005', 'Share of hotel room-nights in group segments, Switzerland', 'BU-CORP', [{ period: '2025', value: 0.9 }, { period: '2026 YTD', value: 0.9 }], '%', 'Switzerland held its share.', SHARE_SOURCE, 0.6),
  trend('TRD-006', 'Complaints per 100,000 stays, Tidewater Resorts', 'BU-LEI', [{ period: '2026-08', value: 139.1 }, { period: '2026-09', value: 167.9 }, { period: '2026-10', value: 222.0 }], 'per 100,000 stays', "Tidewater's October rate of 222.0 is the highest single-brand month in the data set.", 'Customer Engagement tab, monthly complaints', 0.9),
  trend('TRD-007', 'Complaints per 100,000 stays, Meridian Meetings', 'BU-CORP', [{ period: '2026-08', value: 178.3 }, { period: '2026-09', value: 177.1 }, { period: '2026-10', value: 169.4 }], 'per 100,000 stays', 'Meridian is high but falling, before the gala dinner case lands in the November figures.', 'Customer Engagement tab, monthly complaints', 0.9),
  trend('TRD-008', 'On time in full, group', 'BU-CORP', [{ period: '2026-08', value: 94.6 }, { period: '2026-09', value: 94.0 }, { period: '2026-10', value: 93.4 }], '%', 'OTIF fell every month, against a 95.0% target.', 'Operations tab, monthly OTIF', 0.9),
];

/** Empty on purpose: the KPI dictionary (KPI-08 Share of voice) records no demo data. */
export const shareOfVoice: ShareOfVoice[] = [];

/* ------------------------------------------------------------------ */
/* 22. Benchmarks (invented placeholders) and playbook patterns        */
/* ------------------------------------------------------------------ */

const benchmark = (id: string, metricKey: string, industryMedian: number, topQuartile: number, unit: string, sourceLabel: string, channelKind?: Benchmark['channelKind']): Benchmark => ({
  id,
  metricKey,
  ...(channelKind ? { channelKind } : {}),
  industryMedian,
  topQuartile,
  unit,
  sourceLabel,
  createdAt: at(-300, '09:00'),
  updatedAt: at(-60, '09:00'),
});

export const benchmarks: Benchmark[] = [
  benchmark('BMK-001', 'email_open_rate', 27.8, 36.5, '%', 'European hotel e-mail panel, 2026 — illustrative placeholder', 'email'),
  benchmark('BMK-002', 'direct_share_of_stays', 33.0, 45.0, '%', 'European city-hotel distribution panel, 2026 — illustrative placeholder'),
  benchmark('BMK-003', 'complaints_per_100k_stays', 140.0, 95.0, 'per 100,000 stays', 'European hotel guest-feedback panel, 2026 — illustrative placeholder (lower is better)'),
  benchmark('BMK-004', 'impressions', 650000, 1100000, 'count', 'Travel paid-social weekly reach panel, 2026 — illustrative placeholder', 'social'),
  benchmark('BMK-005', 'meeting_day_quote_requests', 60, 95, 'count', 'Conference-venue weekly enquiry panel, 2026 — illustrative placeholder', 'web'),
  benchmark('BMK-006', 'breakfast_addons', 3800, 5600, 'count', 'City-hotel ancillary sales panel, 2026 — illustrative placeholder'),
];

export const playbookPatterns: PlaybookPattern[] = [
  {
    id: 'PBP-001',
    title: 'Direct-channel rate offers lift stays more than OTA deals',
    situation: 'A leisure brand needs stays in a shoulder period and has to choose between a direct offer and a featured OTA deal.',
    actions: ['Fund the offer on RT-DIR first', 'Pair it with a direct-only benefit such as breakfast', 'Verify rate parity before any "best rate" wording ships'],
    evidenceCampaignIds: ['CMP-012', 'CMP-011'],
    // Stays uplift (Sales & Commercial): direct promotions PR-2026-01 6.1%, PR-2026-03 7.9%, PR-2026-07 6.6%
    // (mean 6.9%) against 4.2% and 3.1% for the two OTA deals. Uplift is against a stays baseline, not a return on spend.
    liftPct: 6.9,
    createdAt: at(-30, '09:00'),
    updatedAt: at(-5, '09:00'),
  },
  {
    id: 'PBP-002',
    title: 'Quote the venue fact sheet, not adjectives',
    situation: 'A B2B venue page is read by planners who must justify the venue to a buying committee.',
    actions: ['Lead with capacity and meeting-room count from the fact sheet', 'Quote one day rate with what it includes', 'Put allergen information on every menu shown'],
    evidenceCampaignIds: ['CMP-005'],
    // Invented: quote requests per venue-page visit against the previous venue page.
    liftPct: 12.0,
    createdAt: at(-40, '09:00'),
    updatedAt: at(-5, '09:00'),
  },
  {
    id: 'PBP-003',
    title: 'Corporate rates move long stays modestly; accounts move them more',
    situation: 'A serviced-apartment brand wants more long stays from corporate accounts.',
    actions: ['Sell through RT-CRP account agreements, not OTA listings', 'Invoice monthly', 'Brief travel buyers in person'],
    evidenceCampaignIds: ['CMP-006'],
    // Stays uplift of trade promotion PR-2026-05 (Aster corporate rate, RT-CRP): 2.8% (Sales & Commercial).
    liftPct: 2.8,
    createdAt: at(-30, '09:10'),
    updatedAt: at(-5, '09:10'),
  },
];

/* ------------------------------------------------------------------ */
/* 23. Notifications                                                   */
/* ------------------------------------------------------------------ */

const note = (id: string, recipient: string, notifKind: Notification['notifKind'], subjectEntity: Notification['subjectEntity'], subjectId: string, message: string, read: boolean, when: string): Notification => ({
  id,
  recipientStakeholderId: recipient,
  notifKind,
  subjectEntity,
  subjectId,
  message,
  read,
  at: when,
  createdAt: when,
  updatedAt: when,
});

export const notifications: Notification[] = [
  note('NTF-001', 'STK-006', 'asset-expiry', 'Asset', 'AST-002', 'Tidewater wordmark (Spain): trademark TM-002 renewal is due on 2026-12-15, in 39 days. Five content versions embed it, across a Live campaign.', false, at(-2, '09:00')),
  note('NTF-002', 'STK-003', 'asset-expiry', 'Asset', 'AST-013', 'Guest photo permission for tidewater-guest-photo-spa-terrace.jpg expired on 2026-10-31. Two published versions of the early booking page still embed it.', false, at(-5, '00:10')),
  note('NTF-003', 'STK-001', 'crisis', 'CrisisIncident', 'CRI-002', 'CRI-002 declared: partner sites show Lumen and Tidewater rates below the direct rate. The core claim of CMP-001 (the best rate is always direct) contradicts it; its sends are frozen.', true, at(-4, '10:15')),
  note('NTF-004', 'STK-007', 'crisis', 'Campaign', 'CMP-001', 'Lumen Book Direct paused: its best-rate claim conflicts with the rate parity breach under CRI-002.', true, at(-4, '11:10')),
  note('NTF-005', 'STK-002', 'crisis', 'Communication', 'COM-010', 'Early booking ES and DE wave held: the copy says the rate is lower than on booking sites, which conflicts with CRI-002.', false, at(-4, '11:05')),
  note('NTF-006', 'STK-005', 'crisis', 'CrisisIncident', 'CRI-002', 'Rate parity breach (CRI-002): war room open, holding statement published, four sends frozen. Refunds to direct guests who paid more are in progress.', false, at(-4, '15:00')),
  note('NTF-007', 'STK-005', 'sla-breach', 'Approval', 'APR-011', 'Escalated to you: the personalised booking-history e-mail is held under POL-006 (no signed data processing addendum with Vantage Booking Tech, GAP-01). Its SLA has passed.', false, at(-4, '12:05')),
  note('NTF-008', 'STK-003', 'sla-breach', 'Approval', 'APR-015', 'Organic breakfast wording (CLM-2026-003) is past its review SLA: the supplier certificate from Harvest Fresh Foods Ltd has not arrived.', false, at(-3, '17:05')),
  note('NTF-009', 'STK-002', 'approval-due', 'Approval', 'APR-008', 'Spa package page: changes requested under POL-004. Add the thermal circuit hours and the minimum age and resubmit before the 2026-12-01 launch.', true, on('2026-10-12', '15:05')),
  note('NTF-010', 'STK-001', 'approval-due', 'Approval', 'APR-003', 'The spa package launch brief is waiting for your sign-off.', false, at(-2, '09:00')),
  note('NTF-011', 'STK-006', 'approval-due', 'Approval', 'APR-013', 'Business room pilot e-mail (nl-NL) is waiting for brand approval.', false, at(-1, '09:00')),
  note('NTF-012', 'STK-011', 'sla-breach', 'ChannelExecution', 'CHX-041', 'The nl-NL autumn breakfast e-mail failed at the provider on a suppression-list mismatch and was not retried.', true, at(-60, '08:10')),
  note('NTF-013', 'STK-008', 'crisis', 'Content', 'CNT-029', 'Holding statement on partner-site rates approved and published under CRI-002.', true, at(-4, '14:35')),
  note('NTF-014', 'STK-006', 'asset-expiry', 'Asset', 'AST-014', 'Breakfast buffet photography licence ends in 52 days; four content versions embed it.', false, at(-1, '09:30')),
  note('NTF-015', 'STK-002', 'approval-due', 'Approval', 'APR-012', 'Corporate monthly rate page review expired: the rate is at concept and cannot be shown as available (POL-010).', true, at(-12, '10:05')),
  note('NTF-016', 'STK-004', 'crisis', 'CrisisIncident', 'CRI-001', 'CRI-001 resolved: an allergen card now sits on every banquet menu at Meridian Zurich Conference Centre.', true, on('2026-10-24', '16:05')),
  note('NTF-017', 'STK-006', 'assignment', 'Campaign', 'CMP-007', 'You own Aster Corporate Monthly Rate. It cannot launch without a product link while PD-ASR-CORP-RATE is at concept.', false, at(-9, '09:00')),
  note('NTF-018', 'STK-003', 'approval-due', 'Approval', 'APR-028', 'The de-CH event champion e-mail is waiting on the Swiss consent legal review.', false, at(-5, '09:00')),
];

/* ------------------------------------------------------------------ */
/* 24. Audit trail                                                     */
/* ------------------------------------------------------------------ */

const audit = (id: string, actor: string, action: string, entityType: AuditRecord['entityType'], entityId: string, when: string, detail: string): AuditRecord => ({
  id,
  actorStakeholderId: actor,
  action,
  entityType,
  entityId,
  at: when,
  detail,
  createdAt: when,
  updatedAt: when,
});

export const auditRecords: AuditRecord[] = [
  audit('ADT-001', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-001', at(-132, '10:00'), 'Lumen Book Direct approved for launch against the S1 direct-share target of 38.0%. Budget 780,000.'),
  audit('ADT-002', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-002', at(-153, '10:00'), 'Harbourline app push approved, timed to the booking engine upgrade planned for 2026-06-30.'),
  audit('ADT-003', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-004', at(-40, '10:00'), 'Tidewater early booking 2027 approved.'),
  audit('ADT-004', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-005', at(-101, '10:00'), 'Meridian Zurich meeting-day package approved.'),
  audit('ADT-005', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-006', at(-203, '10:00'), 'Aster corporate long-stay programme approved.'),
  audit('ADT-006', 'STK-003', 'approval.rejected', 'Approval', 'APR-009', on('2026-09-28', '16:00'), 'Rejected under POL-002: "carbon-neutral stays" (claim review CLM-2026-002). Wording to be withdrawn from all channels.'),
  audit('ADT-007', 'STK-001', 'campaign.cancelled', 'Campaign', 'CMP-010', at(-31, '11:00'), 'Conscious City Breaks cancelled: its core claim failed claim review CLM-2026-002, and guest complaint case CMP-2026-001514 (2026-10-05) found the wording still on a booking page.'),
  audit('ADT-008', 'STK-003', 'approval.changes-requested', 'Approval', 'APR-008', on('2026-10-12', '15:00'), 'Changes requested under POL-004: add the thermal circuit opening hours and the age limit (CLM-2026-001).'),
  audit('ADT-009', 'STK-002', 'activity.blocked', 'CampaignActivity', 'ACT-005', at(-128, '09:00'), 'Blocked: the booking engine upgrade planned for 2026-06-30 was not delivered.'),
  audit('ADT-010', 'STK-003', 'approval.escalated', 'Approval', 'APR-011', at(-4, '12:00'), 'Escalated: GAP-01 (no signed data processing addendum with Vantage Booking Tech) blocks the personalised send under POL-006.'),
  audit('ADT-011', 'STK-002', 'activity.blocked', 'CampaignActivity', 'ACT-020', at(-6, '16:00'), 'Blocked under POL-006 until the data processing addendum for booking data is signed (LG-0040, due 2026-11-30).'),
  audit('ADT-012', 'STK-006', 'asset.expiry-flagged', 'Asset', 'AST-002', at(-2, '09:00'), 'Tidewater wordmark (Spain) flagged: TM-002 renewal due 2026-12-15.'),
  audit('ADT-013', 'STK-011', 'asset.expired', 'Asset', 'AST-013', at(-5, '00:05'), 'Guest photo permission expired on 2026-10-31; still embedded in two published versions.'),
  audit('ADT-014', 'STK-006', 'asset.rejected', 'Asset', 'AST-017', on('2026-09-28', '16:30'), 'Carbon-neutral badge rejected together with claim review CLM-2026-002.'),
  audit('ADT-015', 'STK-004', 'crisis.declared', 'CrisisIncident', 'CRI-002', at(-4, '10:12'), 'CRI-002 declared: Lumen and Tidewater rates below the direct rate on Stellar Booking Hub and Wayfinder Travel for some November and December dates. First seen in guest complaint case CMP-2026-001655 (2026-10-22).'),
  audit('ADT-016', 'STK-004', 'communication.published', 'Communication', 'COM-030', at(-4, '14:30'), 'Holding statement on partner-site rates published under CRI-002.'),
  audit('ADT-017', 'STK-004', 'communication.paused', 'Communication', 'COM-001', at(-4, '11:00'), 'Frozen under CRI-002: the e-mail promises the lowest rate is always direct, which the parity breach contradicts.'),
  audit('ADT-018', 'STK-004', 'communication.paused', 'Communication', 'COM-002', at(-4, '11:01'), 'Frozen under CRI-002: the social wave repeats the lowest-rate promise.'),
  audit('ADT-019', 'STK-004', 'communication.paused', 'Communication', 'COM-003', at(-4, '11:02'), 'Frozen under CRI-002: the best-rate guarantee page; corrected wording (LGL-003) waits for daily parity checks.'),
  audit('ADT-020', 'STK-004', 'communication.paused', 'Communication', 'COM-010', at(-4, '11:05'), 'Frozen under CRI-002: the ES and DE early booking copy says the rate is lower than on booking sites.'),
  audit('ADT-021', 'STK-001', 'campaign.paused', 'Campaign', 'CMP-001', at(-4, '11:10'), 'Paused under CRI-002: the campaign\'s core claim, that the best rate is always direct, is contradicted by partner sites showing lower rates. It resumes only when parity is verified daily and the wording moves to LGL-003.'),
  audit('ADT-022', 'STK-007', 'journey.paused', 'Journey', 'JRN-001', at(-4, '11:12'), 'Book-direct nurture paused with CMP-001 under CRI-002.'),
  audit('ADT-023', 'STK-004', 'crisis.declared', 'CrisisIncident', 'CRI-001', on('2026-10-18', '21:40'), 'Allergen information missing at a Meridian Zurich gala dinner (complaint case CMP-2026-001402).'),
  audit('ADT-024', 'STK-004', 'crisis.resolved', 'CrisisIncident', 'CRI-001', on('2026-10-24', '16:00'), 'Resolved: allergen cards on every banquet menu; statement issued 2026-10-20.'),
  audit('ADT-025', 'STK-011', 'execution.failed', 'ChannelExecution', 'CHX-041', at(-60, '08:06'), 'nl-NL autumn breakfast e-mail rejected by the provider: suppression list version mismatch.'),
  audit('ADT-026', 'STK-003', 'suppression.added', 'SuppressionEntry', 'SUP-002', at(-15, '16:20'), 'Complaint-linked suppression for a Dutch guest after a rate complaint.'),
  audit('ADT-027', 'STK-003', 'clause.superseded', 'LegalClause', 'LGL-003', at(-3, '09:00'), 'LGL-003 supersedes LGL-002: best available direct rate with a 24-hour rate match, replacing "always our lowest rate".'),
  audit('ADT-028', 'STK-001', 'campaign.approved', 'Campaign', 'CMP-009', at(-8, '10:00'), 'Digital check-in rollout approved after the Lumen Berlin Mitte pilot (PRJ-2026-010).'),
  audit('ADT-029', 'STK-002', 'content.reworked', 'Content', 'CNT-007', at(-10, '10:30'), 'Spa package page reworked: hours and minimum age added next to the price.'),
  audit('ADT-030', 'STK-005', 'strategy.reviewed', 'Strategy', 'STR-001', at(-6, '18:00'), 'October close: S1 Red at 34.6% against 38.0%; the booking engine upgrade is still overdue.'),
];

/* ------------------------------------------------------------------ */
/* 25. Agent execution ledger                                          */
/* ------------------------------------------------------------------ */

/** `[runId, contentId, producedVersionId, dayOffset, start, finish, confidence, requester, outcome]` */
const A4_PRODUCTIONS: readonly [string, string, string, number, string, string, number, string, string][] = [
  ['ARN-001', 'CNT-001', 'CV-002', -125, '10:00', '10:03', 0.84, 'STK-002', 'Localised the best-rate e-mail into nl-NL for Lumen Amsterdam Canal with the breakfast price kept verbatim.'],
  ['ARN-002', 'CNT-004', 'CV-008', -40, '10:00', '10:02', 0.81, 'STK-007', 'Localised the app booking post into de-DE.'],
  ['ARN-003', 'CNT-007', 'CV-013', -10, '10:15', '10:19', 0.77, 'STK-002', 'Added the thermal circuit hours and the minimum age next to the price, as CLM-2026-001 requires.'],
  ['ARN-004', 'CNT-008', 'CV-014', -8, '09:40', '09:44', 0.69, 'STK-002', 'Drafted the es-ES spa package e-mail for the household member persona.'],
  ['ARN-005', 'CNT-009', 'CV-016', -36, '10:00', '10:03', 0.8, 'STK-002', 'Localised the early booking e-mail into es-ES.'],
  ['ARN-006', 'CNT-009', 'CV-017', -36, '10:05', '10:08', 0.79, 'STK-002', 'Localised the early booking e-mail into de-DE.'],
  ['ARN-007', 'CNT-012', 'CV-023', -94, '10:00', '10:04', 0.86, 'STK-006', 'Localised the venue page into de-CH with capacities and the CHF day rate preserved.'],
  ['ARN-008', 'CNT-018', 'CV-032', -12, '09:15', '09:19', 0.66, 'STK-002', 'Wrote a booking-history variant of the long-stay e-mail for the corporate travel buyer persona.'],
];

const a4Productions: AgentRun[] = A4_PRODUCTIONS.map(([id, subjectId, producedId, offset, start, finish, confidence, triggeredBy, outcome]) => ({
  id,
  agentId: 'AGT-A4',
  subjectEntity: 'Content' as const,
  subjectId,
  status: 'succeeded' as const,
  startedAt: at(offset, start),
  finishedAt: at(offset, finish),
  outcomeSummary: outcome,
  confidence,
  ruleSetVersion: 'content-studio-2026.10',
  producedEntity: 'ContentVersion' as const,
  producedId,
  triggeredByStakeholderId: triggeredBy,
  createdAt: at(offset, start),
  updatedAt: at(offset, finish),
}));

export const agentRuns: AgentRun[] = [
  ...a4Productions,
  {
    id: 'ARN-009',
    agentId: 'AGT-A1',
    subjectEntity: 'ContentVersion',
    subjectId: 'CV-038',
    status: 'succeeded',
    startedAt: at(-40, '08:40'),
    finishedAt: at(-40, '08:41'),
    outcomeSummary: 'Flagged one blocking finding: "carbon-neutral stays" is an environmental claim with no substantiation on file (POL-002).',
    confidence: 0.95,
    ruleSetVersion: 'brand-guardrails-2026.09',
    triggeredByStakeholderId: 'STK-002',
    createdAt: at(-40, '08:40'),
    updatedAt: at(-40, '08:41'),
  },
  {
    id: 'ARN-010',
    agentId: 'AGT-A1',
    subjectEntity: 'ContentVersion',
    subjectId: 'CV-012',
    status: 'succeeded',
    startedAt: on('2026-10-11', '09:10'),
    finishedAt: on('2026-10-11', '09:11'),
    outcomeSummary: 'Flagged one blocking finding: the package says the thermal circuit is included but states no opening hours or minimum age (POL-004).',
    confidence: 0.9,
    ruleSetVersion: 'brand-guardrails-2026.09',
    triggeredByStakeholderId: 'STK-002',
    createdAt: on('2026-10-11', '09:10'),
    updatedAt: on('2026-10-11', '09:11'),
  },
  {
    id: 'ARN-011',
    agentId: 'AGT-A2',
    subjectEntity: 'Competitor',
    subjectId: 'CPT-001',
    status: 'succeeded',
    startedAt: at(-9, '06:00'),
    finishedAt: at(-9, '06:04'),
    outcomeSummary: 'Detected a competitor member rate 10% below its OTA rate in Berlin; raised against the Lumen direct-share gap rather than as a price-match prompt.',
    confidence: 0.72,
    ruleSetVersion: 'market-signals-2026.10',
    createdAt: at(-9, '06:00'),
    updatedAt: at(-9, '06:04'),
  },
  {
    id: 'ARN-012',
    agentId: 'AGT-A3',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-007',
    status: 'succeeded',
    startedAt: at(-9, '07:00'),
    finishedAt: at(-9, '07:02'),
    outcomeSummary: 'Proposed a launch plan for the corporate monthly rate tied to its G2 design gate (2027-01); not accepted while the product is at concept.',
    confidence: 0.57,
    ruleSetVersion: 'planning-2026.09',
    triggeredByStakeholderId: 'STK-006',
    createdAt: at(-9, '07:00'),
    updatedAt: at(-9, '07:02'),
  },
  {
    id: 'ARN-013',
    agentId: 'AGT-A5',
    subjectEntity: 'CrisisIncident',
    subjectId: 'CRI-002',
    status: 'succeeded',
    startedAt: at(-4, '10:20'),
    finishedAt: at(-4, '10:31'),
    outcomeSummary: 'Found four scheduled or live sends whose rate claims conflict with the parity breach, and one campaign whose core claim it contradicts. Recommendations went to the crisis lead, who made the freeze decision.',
    confidence: 0.88,
    ruleSetVersion: 'crisis-conflict-2026.10',
    triggeredByStakeholderId: 'STK-004',
    createdAt: at(-4, '10:20'),
    updatedAt: at(-4, '10:31'),
  },
  {
    id: 'ARN-014',
    agentId: 'AGT-A5',
    subjectEntity: 'CrisisIncident',
    subjectId: 'CRI-001',
    status: 'succeeded',
    startedAt: on('2026-10-18', '22:00'),
    finishedAt: on('2026-10-18', '22:06'),
    outcomeSummary: 'Found no scheduled send that repeats a menu or allergen claim; recommended a statement and an allergen card on every banquet menu.',
    confidence: 0.83,
    ruleSetVersion: 'crisis-conflict-2026.10',
    triggeredByStakeholderId: 'STK-004',
    createdAt: on('2026-10-18', '22:00'),
    updatedAt: on('2026-10-18', '22:06'),
  },
  {
    id: 'ARN-015',
    agentId: 'AGT-A6',
    subjectEntity: 'Communication',
    subjectId: 'COM-027',
    status: 'failed',
    startedAt: at(-60, '08:05'),
    finishedAt: at(-60, '08:06'),
    error: 'Suppression list version mismatch: the list resolved at build time did not match the list at send time, and the provider rejected the nl-NL batch.',
    ruleSetVersion: 'orchestration-2026.08',
    createdAt: at(-60, '08:05'),
    updatedAt: at(-60, '08:06'),
  },
  {
    id: 'ARN-016',
    agentId: 'AGT-A7',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-002',
    status: 'succeeded',
    startedAt: at(-2, '06:00'),
    finishedAt: at(-2, '06:03'),
    outcomeSummary: 'Attributed the app bookings shortfall (49% of target) to the overdue booking engine upgrade: the new-engine launch page never went live.',
    ruleSetVersion: 'analytics-2026.10',
    createdAt: at(-2, '06:00'),
    updatedAt: at(-2, '06:03'),
  },
  {
    id: 'ARN-017',
    agentId: 'AGT-A7',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-005',
    status: 'running',
    startedAt: at(0, '06:00'),
    ruleSetVersion: 'analytics-2026.10',
    createdAt: at(0, '06:00'),
    updatedAt: at(0, '06:00'),
  },
  {
    id: 'ARN-018',
    agentId: 'AGT-A8',
    subjectEntity: 'Campaign',
    subjectId: 'CMP-001',
    status: 'queued',
    startedAt: at(0, '08:30'),
    ruleSetVersion: 'copilot-2026.10',
    triggeredByStakeholderId: 'STK-001',
    createdAt: at(0, '08:30'),
    updatedAt: at(0, '08:30'),
  },
];

/* ------------------------------------------------------------------ */
/* 26. Pack-invariant re-exports                                       */
/* ------------------------------------------------------------------ */

export const workflows = [...sharedWorkflows];
export const workflowStages = [...sharedWorkflowStages];
export const lifecycleStages = [...sharedLifecycleStages];
export const marcomAgents = [...sharedMarcomAgents];
export const positioningFrameworks = [...sharedPositioningFrameworks];

/** Runtime-only, seeded empty in every pack. */
export const aiReviews: SeedDB['aiReviews'] = [];

/* ------------------------------------------------------------------ */
/* 27. Pack assembly                                                   */
/* ------------------------------------------------------------------ */

export const hospitalityPack: SeedDB = {
  org: organization,
  businessUnits,
  brands,
  regions,
  stakeholders,
  agencies,
  ideas,
  strategies,
  campaigns,
  campaignActivities,
  briefs,
  communications,
  channelExecutions,
  channels,
  contents,
  contentVersions,
  assets,
  audiences,
  segments,
  workflows,
  workflowStages,
  approvals,
  policies,
  notifications,
  budgets,
  kpis,
  metricResults,
  auditRecords,
  journeys,
  events,
  crisisIncidents,
  mediaContacts,
  coverageItems,
  suppressionEntries,
  consentSummaries,
  customerPersonas,
  competitors,
  marketTrends,
  shareOfVoice,
  aiReviews,
  lifecycleStages,
  marcomAgents,
  agentRuns,
  jurisdictions,
  legalClauses,
  glossaryTerms,
  positioningFrameworks,
  messagingHouses,
  marketSizings,
  budgetScenarios,
  channelConstraints,
  benchmarks,
  playbookPatterns,
};

export default hospitalityPack;
