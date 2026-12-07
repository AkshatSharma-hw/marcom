/**
 * Halvern pack: campaigns, activities, briefs, events, budgets and budget scenarios.
 *
 * From the data set (Marketing Tool Demo, Sales & Commercial, Strategy):
 *  - CMP-001 to CMP-004 are the data set's CMP-01 to CMP-04, with their brand, market,
 *    product and state: CMP-01 and CMP-04 are blocked because their products are not
 *    live at G5, CMP-02 is ready, CMP-03 is live with no uptime claims.
 *  - The brand performance budgets (BR-01 6,000; BR-02 4,300; BR-03 2,500; BR-04 1,700;
 *    enterprise test reserve 1,900; total 16,400, in EUR thousands) and the October
 *    committed and actual figures. Activity spend is laid out so that, per business
 *    unit, all activity spend (what the Budget page calls committed) is the data set's
 *    committed figure (5,540; 3,600; 2,210; 1,410), so utilisation reads 92.3%, 83.7%,
 *    88.4% and 82.9%; and the spend of activities already started is the data set's
 *    actual (4,760; 3,370; 2,020; 1,305). Planned and blocked activities are the open
 *    purchase orders between the two.
 *  - The trade promotions behind CMP-005 (TP-04), CMP-007 (TP-02, planned 300, actual
 *    240) and CMP-008 (TP-05), and their windows.
 *
 * Invented: CMP-005 to CMP-012 (each tied to something the data set records), every
 * activity, brief and event, and the budget scenarios.
 *
 * The app's SC-03 gate blocks a product launch that has no product link. CMP-001 and
 * CMP-004 are left without one in `PACK_PROFILES`, so the gate shows on them; their
 * products (PD-HM-01 at G4, PD-HC-02 at G2) are named in the campaign records.
 */

import type { Brief, Budget, BudgetScenario, Campaign, CampaignActivity, CampaignActivityStatus, Event } from '../../../types';
import { BRAND, REGION, at, on } from './clock';

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

const campaign = (row: Omit<Campaign, 'workflowId' | 'createdAt' | 'updatedAt'> & { created: string; updated: string }): Campaign => {
  const { created, updated, ...rest } = row;
  return { ...rest, workflowId: 'WF-002', createdAt: created, updatedAt: updated };
};

export const campaigns: Campaign[] = [
  campaign({
    id: 'CMP-001',
    name: 'Managed Core Service pilot, Germany',
    campaignType: 'product-launch',
    status: 'Planned',
    classification: 'Internal',
    strategyId: 'STR-001',
    ideaId: 'IDE-001',
    brandId: BRAND.managed,
    businessUnitId: 'BU-001',
    regionIds: [REGION.de],
    budgetAllocation: 700_000,
    ownerStakeholderId: 'STK-006',
    startDate: '2026-12-14',
    endDate: '2027-03-31',
    kpiIds: ['KPI-007', 'KPI-001'],
    created: at(-40, '09:00'),
    updated: at(-2, '11:00'),
  }),
  campaign({
    id: 'CMP-002',
    name: 'Managed Detection and Response, Germany and Netherlands',
    campaignType: 'product-launch',
    status: 'Approved',
    classification: 'Internal',
    strategyId: 'STR-003',
    ideaId: 'IDE-002',
    brandId: BRAND.secure,
    businessUnitId: 'BU-003',
    regionIds: [REGION.de, REGION.nl],
    budgetAllocation: 250_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-11-16',
    endDate: '2027-02-26',
    kpiIds: ['KPI-008', 'KPI-003'],
    created: at(-30, '09:00'),
    updated: at(-3, '16:00'),
  }),
  campaign({
    id: 'CMP-003',
    name: 'Home Connect Plus retention, UK',
    campaignType: 'always-on',
    status: 'Live',
    classification: 'Internal',
    strategyId: 'STR-005',
    ideaId: 'IDE-003',
    brandId: BRAND.tidemark,
    businessUnitId: 'BU-004',
    regionIds: [REGION.uk],
    budgetAllocation: 600_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-07-01',
    endDate: '2026-12-31',
    kpiIds: ['KPI-011', 'KPI-005'],
    created: at(-140, '09:00'),
    updated: at(-9, '10:05'),
  }),
  campaign({
    id: 'CMP-004',
    name: 'Cloud Platform Operations, France',
    campaignType: 'product-launch',
    status: 'Draft',
    classification: 'Confidential',
    strategyId: 'STR-002',
    brandId: BRAND.cloud,
    businessUnitId: 'BU-002',
    regionIds: [REGION.fr],
    budgetAllocation: 400_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2027-04-12',
    endDate: '2027-06-30',
    kpiIds: ['KPI-009', 'KPI-002'],
    created: at(-20, '09:00'),
    updated: at(-14, '15:00'),
  }),
  campaign({
    id: 'CMP-005',
    name: 'Winter broadband offer with Thames Retail Group, UK',
    campaignType: 'seasonal',
    status: 'Paused',
    classification: 'Internal',
    strategyId: 'STR-005',
    ideaId: 'IDE-004',
    brandId: BRAND.tidemark,
    businessUnitId: 'BU-004',
    regionIds: [REGION.uk],
    budgetAllocation: 400_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-10-01',
    endDate: '2026-12-15',
    kpiIds: ['KPI-006'],
    created: at(-70, '09:00'),
    updated: at(-9, '09:40'),
  }),
  campaign({
    id: 'CMP-006',
    name: 'ISO 27001 compliance for regulated sectors',
    campaignType: 'thought-leadership',
    status: 'Live',
    classification: 'Public',
    strategyId: 'STR-003',
    brandId: BRAND.secure,
    businessUnitId: 'BU-003',
    regionIds: [REGION.de, REGION.nl, REGION.uk],
    budgetAllocation: 2_250_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-06-01',
    endDate: '2027-01-31',
    kpiIds: ['KPI-012', 'KPI-003'],
    created: at(-180, '09:00'),
    updated: at(-35, '12:00'),
  }),
  campaign({
    id: 'CMP-007',
    name: 'Cloud migration credit with Brightpath, Germany',
    campaignType: 'seasonal',
    status: 'Completed',
    classification: 'Internal',
    strategyId: 'STR-002',
    brandId: BRAND.cloud,
    businessUnitId: 'BU-002',
    regionIds: [REGION.de],
    budgetAllocation: 300_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-10-01',
    endDate: '2026-10-31',
    kpiIds: ['KPI-002'],
    created: at(-60, '09:00'),
    updated: at(-4, '17:00'),
  }),
  campaign({
    id: 'CMP-008',
    name: 'Managed Services renewal and attach, France',
    campaignType: 'always-on',
    status: 'Live',
    classification: 'Internal',
    strategyId: 'STR-001',
    brandId: BRAND.managed,
    businessUnitId: 'BU-001',
    regionIds: [REGION.fr],
    budgetAllocation: 4_620_000,
    ownerStakeholderId: 'STK-006',
    startDate: '2026-02-02',
    endDate: '2026-12-31',
    kpiIds: ['KPI-013', 'KPI-001'],
    created: at(-290, '09:00'),
    updated: at(-30, '10:00'),
  }),
  campaign({
    id: 'CMP-009',
    name: 'Cloud Migration Assessment, France and Netherlands',
    campaignType: 'product-launch',
    status: 'Live',
    classification: 'Internal',
    strategyId: 'STR-002',
    brandId: BRAND.cloud,
    businessUnitId: 'BU-002',
    regionIds: [REGION.fr, REGION.nl],
    budgetAllocation: 3_130_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-03-02',
    endDate: '2026-12-18',
    kpiIds: ['KPI-010', 'KPI-002'],
    created: at(-260, '09:00'),
    updated: at(-36, '09:00'),
  }),
  campaign({
    id: 'CMP-010',
    name: 'Tidemark preference centre relaunch, UK',
    campaignType: 'always-on',
    status: 'In Approval',
    classification: 'Internal',
    strategyId: 'STR-005',
    brandId: BRAND.tidemark,
    businessUnitId: 'BU-004',
    regionIds: [REGION.uk],
    budgetAllocation: 120_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-11-23',
    endDate: '2027-03-31',
    kpiIds: ['KPI-005'],
    created: at(-12, '09:00'),
    updated: at(-1, '14:00'),
  }),
  campaign({
    id: 'CMP-011',
    name: 'Zeeland Health reference programme, Netherlands',
    campaignType: 'thought-leadership',
    status: 'Cancelled',
    classification: 'Confidential',
    strategyId: 'STR-001',
    brandId: BRAND.managed,
    businessUnitId: 'BU-001',
    regionIds: [REGION.nl],
    budgetAllocation: 250_000,
    ownerStakeholderId: 'STK-006',
    startDate: '2026-09-01',
    endDate: '2026-12-18',
    kpiIds: ['KPI-001'],
    created: at(-75, '09:00'),
    updated: at(-25, '16:00'),
  }),
  campaign({
    id: 'CMP-012',
    name: 'Spring broadband switch offer, UK',
    campaignType: 'seasonal',
    status: 'Archived',
    classification: 'Internal',
    strategyId: 'STR-005',
    brandId: BRAND.tidemark,
    businessUnitId: 'BU-004',
    regionIds: [REGION.uk],
    budgetAllocation: 420_000,
    ownerStakeholderId: 'STK-007',
    startDate: '2026-03-02',
    endDate: '2026-05-29',
    kpiIds: ['KPI-005'],
    created: at(-280, '09:00'),
    updated: at(-120, '10:00'),
  }),
];

/* ------------------------------------------------------------------ */
/* Activities                                                          */
/* ------------------------------------------------------------------ */

/**
 * `[id, campaignId, name, channelId, start, end, status, spend, owner, agencyId?]`
 *
 * Per business unit: started (In Progress and Completed) spend equals the data set's
 * October actual, and all spend equals its committed figure.
 */
const ACTIVITY_ROWS: readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  CampaignActivityStatus,
  number,
  string,
  string?,
][] = [
  // CMP-001: blocked while PD-HM-01 sits at G4.
  ['ACT-001', 'CMP-001', 'Pilot announcement email to customer IT champions', 'CHN-001', '2026-12-14', '2027-01-29', 'Blocked', 200_000, 'STK-006'],
  ['ACT-002', 'CMP-001', 'Managed Core Service pilot webinar, Hamburg', 'CHN-006', '2027-01-18', '2027-02-26', 'Planned', 500_000, 'STK-007'],
  // CMP-002: ready, channels CH-01 Email, CH-02 Account-based ads, CH-03 Webinars.
  ['ACT-003', 'CMP-002', 'MDR launch email, DE and NL security buyers', 'CHN-001', '2026-11-16', '2027-01-29', 'Planned', 60_000, 'STK-007'],
  ['ACT-004', 'CMP-002', 'Account-based ads to regulated-sector accounts', 'CHN-002', '2026-11-23', '2027-02-26', 'Planned', 90_000, 'STK-007'],
  ['ACT-005', 'CMP-002', 'MDR detection results webinar', 'CHN-006', '2026-12-02', '2027-02-12', 'Planned', 40_000, 'STK-007'],
  // CMP-003.
  ['ACT-006', 'CMP-003', 'Trial-to-subscription email journey, first wave', 'CHN-001', '2026-07-01', '2026-09-30', 'Completed', 220_000, 'STK-007', 'AGY-002'],
  ['ACT-007', 'CMP-003', 'Retention paid social, UK', 'CHN-002', '2026-08-07', '2026-12-05', 'In Progress', 150_000, 'STK-007', 'AGY-002'],
  ['ACT-008', 'CMP-003', 'Subscriptions page refresh', 'CHN-003', '2026-08-03', '2026-09-11', 'Completed', 50_000, 'STK-007'],
  ['ACT-009', 'CMP-003', 'Retention email programme, second half', 'CHN-001', '2026-08-07', '2026-12-05', 'In Progress', 135_000, 'STK-007', 'AGY-002'],
  // CMP-004: blocked while PD-HC-02 sits at G2 and TST-003 awaits its retest.
  ['ACT-010', 'CMP-004', 'Launch email to platform teams, France', 'CHN-001', '2027-04-12', '2027-06-30', 'Planned', 90_000, 'STK-007'],
  ['ACT-011', 'CMP-004', 'Cloud Platform Operations launch webinar, Lyon', 'CHN-006', '2027-04-19', '2027-05-28', 'Blocked', 140_000, 'STK-007'],
  // CMP-005.
  ['ACT-012', 'CMP-005', 'Winter offer email to UK households', 'CHN-001', '2026-10-06', '2026-11-15', 'In Progress', 110_000, 'STK-007'],
  ['ACT-013', 'CMP-005', 'Retail media with Thames Retail Group (TP-04)', 'CHN-003', '2026-10-06', '2026-11-15', 'In Progress', 140_000, 'STK-007'],
  ['ACT-014', 'CMP-005', 'Winter offer paid social, October flight', 'CHN-002', '2026-10-01', '2026-10-31', 'Completed', 100_000, 'STK-007'],
  // CMP-006.
  ['ACT-015', 'CMP-006', 'ISO 27001 compliance hub and sheet', 'CHN-003', '2026-06-01', '2026-08-28', 'Completed', 600_000, 'STK-007'],
  ['ACT-016', 'CMP-006', 'Threat-blocking social ads, DE and NL', 'CHN-002', '2026-06-15', '2026-09-30', 'Completed', 420_000, 'STK-007'],
  ['ACT-017', 'CMP-006', 'Security trade fair, Nuremberg', 'CHN-006', '2026-10-06', '2026-10-08', 'Completed', 480_000, 'STK-007'],
  ['ACT-018', 'CMP-006', 'Compliance webinar series for regulated sectors', 'CHN-006', '2026-07-07', '2026-10-20', 'Completed', 400_000, 'STK-007'],
  ['ACT-019', 'CMP-006', 'Regulated-sector account-based ads', 'CHN-002', '2026-08-07', '2026-12-05', 'In Progress', 120_000, 'STK-007'],
  // CMP-007: TP-02, planned 300, actual 240.
  ['ACT-020', 'CMP-007', 'Cloud migration credit partner email (Brightpath)', 'CHN-001', '2026-10-01', '2026-10-31', 'Completed', 90_000, 'STK-007'],
  ['ACT-021', 'CMP-007', 'Brightpath partner webinar', 'CHN-006', '2026-10-14', '2026-10-14', 'Completed', 150_000, 'STK-007'],
  // CMP-008.
  ['ACT-022', 'CMP-008', 'Renewal email programme, France', 'CHN-001', '2026-02-02', '2026-06-30', 'Completed', 1_100_000, 'STK-006'],
  ['ACT-023', 'CMP-008', 'Partner renewal events with Rivage Channel', 'CHN-006', '2026-03-10', '2026-09-30', 'Completed', 1_200_000, 'STK-006'],
  ['ACT-024', 'CMP-008', 'Managed Services web hub, France', 'CHN-003', '2026-02-02', '2026-08-31', 'Completed', 900_000, 'STK-006'],
  ['ACT-025', 'CMP-008', 'Attach offers on paid social, France', 'CHN-002', '2026-05-04', '2026-09-30', 'Completed', 1_220_000, 'STK-007'],
  ['ACT-026', 'CMP-008', 'Distributor volume rebate push (TP-05)', 'CHN-001', '2026-10-06', '2026-12-05', 'In Progress', 200_000, 'STK-006'],
  // CMP-009.
  ['ACT-027', 'CMP-009', 'Migration assessment web hub and white paper', 'CHN-003', '2026-03-02', '2026-06-30', 'Completed', 1_200_000, 'STK-007'],
  ['ACT-028', 'CMP-009', 'Assessment offer email, FR and NL', 'CHN-001', '2026-04-06', '2026-09-30', 'Completed', 820_000, 'STK-007'],
  ['ACT-029', 'CMP-009', 'Cloud migration roadshow, Lyon and Utrecht', 'CHN-006', '2026-09-15', '2026-09-24', 'Completed', 800_000, 'STK-007'],
  ['ACT-030', 'CMP-009', 'Assessment account-based ads', 'CHN-002', '2026-10-06', '2026-12-05', 'In Progress', 310_000, 'STK-007'],
  // CMP-010: in approval; planned spend only.
  ['ACT-031', 'CMP-010', 'Preference centre relaunch email', 'CHN-001', '2026-11-23', '2027-01-29', 'Planned', 45_000, 'STK-007'],
  ['ACT-032', 'CMP-010', 'Preference centre web pages', 'CHN-003', '2026-11-23', '2027-03-31', 'Planned', 60_000, 'STK-007'],
  // CMP-011: cancelled after the case study was produced.
  ['ACT-033', 'CMP-011', 'Zeeland Health case study production', 'CHN-003', '2026-09-01', '2026-10-09', 'Completed', 140_000, 'STK-006'],
  ['ACT-034', 'CMP-011', 'Case study launch webinar', 'CHN-006', '2026-11-25', '2026-11-25', 'Planned', 80_000, 'STK-006'],
  // CMP-012: archived spring offer.
  ['ACT-035', 'CMP-012', 'Spring switch offer email', 'CHN-001', '2026-03-02', '2026-05-29', 'Completed', 160_000, 'STK-007'],
  ['ACT-036', 'CMP-012', 'Spring switch retail media', 'CHN-003', '2026-03-09', '2026-05-22', 'Completed', 240_000, 'STK-007', 'AGY-001'],
];

const latest = (...stamps: string[]): string => stamps.reduce((a, b) => (b > a ? b : a));
const earliest = (...stamps: string[]): string => stamps.reduce((a, b) => (b < a ? b : a));

/**
 * Created three weeks before the activity starts, never before its campaign and never
 * after yesterday. A completed activity was last touched when it ended; anything else
 * yesterday evening.
 */
export const campaignActivities: CampaignActivity[] = ACTIVITY_ROWS.map(
  ([id, campaignId, name, channelId, startDate, endDate, status, spendAllocated, ownerStakeholderId, agencyId]) => {
    const parent = campaigns.find((c) => c.id === campaignId);
    const proposed = `${new Date(Date.parse(`${startDate}T00:00:00Z`) - 21 * 86_400_000).toISOString().slice(0, 10)}T09:00:00Z`;
    const createdAt = latest(parent?.createdAt ?? proposed, earliest(proposed, at(-1, '09:00')));
    const touched = status === 'Completed' ? earliest(`${endDate}T18:00:00Z`, at(-1, '18:00')) : at(-1, '18:00');
    const updatedAt = latest(createdAt, touched);
    return {
      id,
      name,
      campaignId,
      channelId,
      startDate,
      endDate,
      ...(agencyId ? { agencyId } : {}),
      status,
      spendAllocated,
      ownerStakeholderId,
      createdAt,
      updatedAt,
    };
  },
);

/* ------------------------------------------------------------------ */
/* Briefs                                                              */
/* ------------------------------------------------------------------ */

const brief = (
  id: string,
  title: string,
  objective: string,
  keyMessages: string[],
  campaignId: string,
  authorStakeholderId: string,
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
  authorStakeholderId,
  ...(approvalId ? { approvalId } : {}),
  status,
  createdAt: at(created, '09:00'),
  updatedAt: at(updated, '16:00'),
});

export const briefs: Brief[] = [
  brief('BRF-001', 'Managed Core Service pilot brief', 'Sign two pilot sites in Germany to contract once PD-HM-01 passes its G5 decision.', ['Per managed endpoint, EUR 18.50 a month', 'Measured service levels for a stated period, never a promise for every incident', 'No response-time claim until CLM-003 clears LR-001'], 'CMP-001', 'STK-006', 'Approved', -38, -30, 'APR-001'),
  brief('BRF-002', 'MDR launch brief, Germany and Netherlands', 'Open qualified opportunities for Managed Detection and Response with regulated-sector accounts in DE and NL.', ['Live at G5 and launch eligible', 'Detection rate 92% against a 90% target in TST-002, tested scenarios only', 'ISO 27001 certified security services (CLM-001)'], 'CMP-002', 'STK-007', 'Approved', -28, -20, 'APR-002'),
  brief('BRF-003', 'Home Connect Plus retention brief', 'Bring monthly churn back to 2.5% or lower for UK subscribers.', ['GBP 25.00 a month, EUR value on hover', 'No uptime claims while CLM-005 is blocked', 'Emails only to households with recorded Tidemark consent'], 'CMP-003', 'STK-007', 'Approved', -138, -128, 'APR-003'),
  brief('BRF-004', 'Winter broadband offer brief', 'Convert UK households to Home Connect Plus through Thames Retail Group and email during the TP-04 window.', ['Offer runs 2026-10-01 to 2026-12-15', 'Plain monthly price in GBP', 'No speed or uptime figures'], 'CMP-005', 'STK-007', 'Approved', -68, -40, 'APR-004'),
  brief('BRF-005', 'ISO 27001 compliance programme brief', 'Make Halvern Secure the reference for audited security operations in regulated sectors.', ['Certificate CERT-ISO27001-2025, scope managed security operations, valid to 2028-06-29', 'Detection results cite TST-002 only', 'Never "blocks 99% of threats" (CLM-006 expired)'], 'CMP-006', 'STK-002', 'Approved', -178, -36, 'APR-005'),
  brief('BRF-006', 'Cloud Migration Assessment brief', 'Book fixed-fee migration assessments with French and Dutch accounts.', ['EUR 42,000 per project, GBP 36,000 in the UK', 'SOC 2 Type II report for the period 2025-07-01 to 2026-06-30', 'No cost-reduction percentage (CLM-004 withdrawn)'], 'CMP-009', 'STK-007', 'Approved', -258, -250),
  brief('BRF-007', 'Preference centre relaunch brief', 'Give UK households one place to set consent per brand and channel, and cut withdrawals below 212 a month.', ['Consent per brand and per channel', 'Every send checks consent at the moment of sending'], 'CMP-010', 'STK-007', 'In Review', -11, -2, 'APR-006'),
  brief('BRF-008', 'Cloud Platform Operations launch brief', 'Prepare a French launch for Cloud Platform Operations once it reaches G5.', ['Per workload, EUR 310 a month', 'Only after the TST-003 load test passes on retest'], 'CMP-004', 'STK-007', 'Draft', -18, -14),
];

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

const event = (
  id: string,
  name: string,
  eventType: Event['eventType'],
  venue: string,
  startDate: string,
  endDate: string,
  regionId: string,
  ownerStakeholderId: string,
  created: number,
  campaignId?: string,
): Event => ({
  id,
  name,
  eventType,
  venue,
  startDate,
  endDate,
  ...(campaignId ? { campaignId } : {}),
  regionId,
  ownerStakeholderId,
  createdAt: at(created, '09:00'),
  updatedAt: at(Math.max(created, -5), '12:00'),
});

export const events: Event[] = [
  event('EVT-001', 'MDR detection results webinar', 'webinar', 'Online, German and Dutch sessions', '2026-12-09', '2026-12-09', REGION.de, 'STK-007', -25, 'CMP-002'),
  event('EVT-002', 'Managed Core Service pilot webinar', 'webinar', 'Hamburg Delivery Centre and online', '2027-01-21', '2027-01-21', REGION.de, 'STK-006', -30, 'CMP-001'),
  event('EVT-003', 'Security trade fair, Nuremberg', 'conference', 'Nuremberg exhibition centre, hall 7', '2026-10-06', '2026-10-08', REGION.de, 'STK-007', -160, 'CMP-006'),
  event('EVT-004', 'Cloud migration roadshow', 'conference', 'Lyon Delivery Centre and Utrecht Delivery Centre', '2026-09-15', '2026-09-24', REGION.fr, 'STK-007', -120, 'CMP-009'),
  event('EVT-005', 'Brightpath partner webinar: cloud migration credit', 'webinar', 'Online', '2026-10-14', '2026-10-14', REGION.de, 'STK-007', -45, 'CMP-007'),
  event('EVT-006', 'All-hands townhall: October engagement survey', 'townhall', 'Hamburg headquarters and online', '2026-11-12', '2026-11-12', REGION.de, 'STK-009', -10),
];

/* ------------------------------------------------------------------ */
/* Budgets                                                             */
/* ------------------------------------------------------------------ */

/** FY2026, EUR. The data set's figures are in EUR thousands. */
export const budgets: Budget[] = [
  {
    id: 'BUD-001',
    name: 'FY2026 Halvern Managed performance budget',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-001',
    amountPlanned: 6_000_000,
    allocations: [
      { campaignId: 'CMP-001', amount: 700_000 },
      { campaignId: 'CMP-008', amount: 4_620_000 },
      { campaignId: 'CMP-011', amount: 250_000 },
    ],
    createdAt: on('2025-12-15', '09:00'),
    updatedAt: on('2026-10-31', '18:00'),
  },
  {
    id: 'BUD-002',
    name: 'FY2026 Halvern Cloud performance budget',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-002',
    amountPlanned: 4_300_000,
    allocations: [
      { campaignId: 'CMP-004', amount: 400_000 },
      { campaignId: 'CMP-007', amount: 300_000 },
      { campaignId: 'CMP-009', amount: 3_130_000 },
    ],
    createdAt: on('2025-12-15', '09:00'),
    updatedAt: on('2026-10-31', '18:00'),
  },
  {
    id: 'BUD-003',
    name: 'FY2026 Halvern Secure performance budget (BL-BR03-PERF)',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-003',
    amountPlanned: 2_500_000,
    allocations: [
      { campaignId: 'CMP-002', amount: 250_000 },
      { campaignId: 'CMP-006', amount: 2_250_000 },
    ],
    createdAt: on('2025-12-15', '09:00'),
    updatedAt: on('2026-10-31', '18:00'),
  },
  {
    id: 'BUD-004',
    name: 'FY2026 Tidemark Home Connect performance budget',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-004',
    amountPlanned: 1_700_000,
    allocations: [
      { campaignId: 'CMP-003', amount: 600_000 },
      { campaignId: 'CMP-005', amount: 400_000 },
      { campaignId: 'CMP-010', amount: 120_000 },
      { campaignId: 'CMP-012', amount: 420_000 },
    ],
    createdAt: on('2025-12-15', '09:00'),
    updatedAt: on('2026-10-31', '18:00'),
  },
  {
    id: 'BUD-005',
    name: 'FY2026 enterprise test reserve (FR-X8.01)',
    fiscalYear: 'FY2026',
    businessUnitId: 'BU-005',
    amountPlanned: 1_900_000,
    allocations: [],
    createdAt: on('2025-12-15', '09:00'),
    updatedAt: on('2026-10-31', '18:00'),
  },
];

const scenario = (
  id: string,
  campaignId: string,
  kind: BudgetScenario['kind'],
  spend: number,
  expectedConversions: number,
  expectedRoi: number,
  assumptions: string[],
): BudgetScenario => ({
  id,
  campaignId,
  kind,
  spend,
  expectedConversions,
  expectedRoi,
  assumptions,
  createdAt: at(-22, '10:00'),
  updatedAt: at(-6, '10:00'),
});

export const budgetScenarios: BudgetScenario[] = [
  scenario('BSC-001', 'CMP-002', 'conservative', 180_000, 24, 2.1, ['Email and webinar only; no account-based ads.', 'Qualified opportunities from existing Halvern Secure contacts in DE and NL (40 contacts in scope).']),
  scenario('BSC-002', 'CMP-002', 'base', 250_000, 40, 3.2, ['All three planned channels.', 'MDR at EUR 14.20 per endpoint a month; average deal of 2,500 endpoints.']),
  scenario('BSC-003', 'CMP-002', 'aggressive', 400_000, 58, 2.8, ['Adds a second webinar wave and wider account lists.', 'Needs 150,000 moved from the Halvern Cloud line, which would need enterprise approval.']),
  scenario('BSC-004', 'CMP-003', 'conservative', 450_000, 1_400, 1.6, ['Email journey only; paid social stops at the end of October.', 'Churn held at 2.9% a month.']),
  scenario('BSC-005', 'CMP-003', 'base', 600_000, 2_100, 2.4, ['Current plan: journey, paid social and the subscriptions page.', 'Churn back to 2.5% a month by year end.']),
  scenario('BSC-006', 'CMP-003', 'aggressive', 900_000, 2_600, 2.0, ['Adds the 300 from reallocation REA-01 (BR-02 to BR-04), pending enterprise approval.', 'Retention offer extended to small business sites.']),
];
