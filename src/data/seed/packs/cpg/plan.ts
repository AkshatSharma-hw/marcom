/**
 * CPG pack, part 3: strategy, ideas, sizing, messaging, campaigns, activities, briefs,
 * events and money.
 *
 * The first five strategies are the Strategy tab's five initiatives (STR-006, decided for
 * CAMP-007, is added), each for one brand in one
 * market (PLAN-003: intake links a request only to its own brand's). Campaign activities that
 * carry a trade promotion take its dates, retailer and actual spend from the Sales tab
 * (converted to USD; see `usdFromEurK`). Everything else here is invented in the
 * company's language and dated from the clock.
 */

import type {
  Brief,
  Budget,
  BudgetScenario,
  Campaign,
  CampaignActivity,
  Event,
  Idea,
  MarketSizing,
  MessagingHouse,
  Strategy,
} from '../../../types';
import { HELD_CURRENCY, fmtMoneyIn } from '@/lib/money';
import { BR, BW, GB, GP, HT, IN, SD, SH, US, at, d, usdFromEurK } from './base';

/** CMP-015's planned budget, held in USD. BUDG-004: the base scenario states it in the reporting currency at the company rate. */
const FESTIVE_PRICE_OFF_PLAN_USD = 180000;
const festivePlanEur = fmtMoneyIn(FESTIVE_PRICE_OFF_PLAN_USD, HELD_CURRENCY);

/* ------------------------------------------------------------------ */
/* Strategies: the data set's strategic initiatives                    */
/* ------------------------------------------------------------------ */

export const strategies: Strategy[] = [
  {
    id: 'STR-001',
    planBrandId: GP,
    planRegionId: IN,
    title: 'Premiumisation of Glow Pure in India',
    horizon: '2026-2028',
    objectives: [
      'Hold Glow Pure India gross margin at or above 72.0% (SI-2026-001; Aug-Oct 2026 actual 72.1%, Green)',
      'Launch the lightweight serum (RD-2026-001) once the "Dermatologist tested" claim CL-2026-012 is substantiated; now targeted for 2027-Q1',
      'Keep the premium daily cream supplied through the India plant while the serum is reformulated',
    ],
    kpiIds: ['KPI-009'],
    businessUnitId: 'BU-BPC',
    positioning: 'For premium skincare buyers in India, Glow Pure is the routine whose every benefit comes with the test behind it.',
    valuePropositions: ['Tested results, named tests', 'Premium formulations made in India', 'A routine, not a single product'],
    createdAt: at(-292, '09:00'),
    updatedAt: at(-1, '10:00'),
  },
  {
    id: 'STR-002',
    planBrandId: SD,
    planRegionId: GB,
    title: 'Multi-buy reduction in UK grocery',
    horizon: '2026',
    objectives: [
      'Bring Sparkle Dish UK trade spend to 20.0% of gross sales (SI-2026-002; Aug-Oct 2026 actual 22.6%, Red)',
      'Replace deep multi-buys with shallower price-offs at the discount chain',
      'Protect Sparkle Dish UK value share (21.1% in October, down 0.4 points)',
    ],
    kpiIds: ['KPI-010'],
    businessUnitId: 'BU-HC',
    positioning: 'In UK grocery, Sparkle Dish wins on everyday value rather than on the depth of its next deal.',
    valuePropositions: ['Everyday shelf price you can plan around', 'Plant-based surfactants, certified', 'Fewer, clearer promotions'],
    createdAt: at(-292, '09:10'),
    updatedAt: at(-2, '10:00'),
  },
  {
    id: 'STR-003',
    planBrandId: HT,
    planRegionId: US,
    title: 'Hearth Tea club trade discipline in US',
    horizon: '2026-2027',
    objectives: [
      'Bring Hearth Tea US trade spend to 25.0% of gross sales (SI-2026-003; Aug-Oct 2026 actual 26.9%, Amber)',
      'Lead the club range on label honesty: "Zero added sugar" (CL-2026-013) only as the label states it',
      'Keep club sell-in in step with sell-out so stock does not build ahead of demand',
    ],
    kpiIds: ['KPI-011'],
    businessUnitId: 'BU-FR',
    positioning: 'For club shoppers, Hearth Tea is the everyday tea whose label you can take at its word.',
    valuePropositions: ['Club value per cup', 'Zero added sugar, laboratory tested', 'A label that says what is in the box'],
    createdAt: at(-292, '09:20'),
    updatedAt: at(0, '09:00'),
  },
  {
    id: 'STR-004',
    planBrandId: SH,
    planRegionId: IN,
    title: 'Silk Hair India growth',
    horizon: '2026',
    objectives: [
      'Beat the Silk Hair India net sales budget (SI-2026-004; October 2026 actual 6.8% above budget, Green)',
      'Grow repeat purchase among salon-quality hair shoppers',
      'Prepare the scalp-care shampoo concept (RD-2026-005) without using the scalp-safe claim before it is substantiated',
    ],
    kpiIds: ['KPI-002'],
    businessUnitId: 'BU-BPC',
    positioning: 'For salon-goers in India, Silk Hair is the at-home routine that keeps the salon result.',
    valuePropositions: ['Salon routine at home', 'Repair shampoo and conditioner made to be used together', 'Honest results language'],
    createdAt: at(-292, '09:30'),
    updatedAt: at(-3, '10:00'),
  },
  {
    id: 'STR-005',
    planBrandId: BW,
    planRegionId: GB,
    title: 'Brightwash UK margin recovery',
    horizon: '2026-2027',
    objectives: [
      'Lift Brightwash UK gross margin to 43.0% (SI-2026-005; Aug-Oct 2026 actual 41.2%, Red)',
      'Recover the colour care line OEE (LN-GB-001-B, 72.5% in October against an 85% target)',
      'Hold the eco concentrate claim until the packaging weight study (CL-2026-015) is done',
    ],
    kpiIds: ['KPI-012'],
    businessUnitId: 'BU-HC',
    positioning: 'In UK laundry, Brightwash keeps colours bright for a price per wash you can see on the shelf.',
    valuePropositions: ['Colour care that is wash-tested', 'Value per wash in big packs', 'Concentrates only when the study says so'],
    createdAt: at(-292, '09:40'),
    updatedAt: at(-5, '10:00'),
  },
  /*
   * CAMP-007 (decided 1 Dec): the focus area CMP-001 serves. The data set names no India
   * multi-buy initiative, so this strategy is added for it, measured by Sparkle Dish India
   * trade spend from the Finance tab (KPI-021; Aug-Oct 2026 actual 20.5%). The 20.0%
   * target is illustrative. Listed last so the five data-set strategies keep their focus
   * areas and goals.
   */
  {
    id: 'STR-006',
    planBrandId: SD,
    planRegionId: IN,
    title: 'Multi-buy reduction in India modern trade',
    horizon: '2026',
    objectives: [
      'Bring Sparkle Dish India trade spend to 20.0% of gross sales (Aug-Oct 2026 actual 20.5%; target illustrative)',
      'Run a multi-buy at every India modern trade chain each festive season',
    ],
    kpiIds: ['KPI-021', 'KPI-014'],
    businessUnitId: 'BU-HC',
    positioning: 'In India modern trade, Sparkle Dish wins on fewer, better-judged multi-buys rather than on deal depth.',
    valuePropositions: ['Two for less only where it lifts the basket', 'Plant-based surfactants, certified', 'Fewer, clearer promotions'],
    createdAt: at(-14, '09:50'),
    updatedAt: at(-1, '10:00'),
  },
];

/* ------------------------------------------------------------------ */
/* Ideas                                                               */
/* ------------------------------------------------------------------ */

function idea(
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
): Idea {
  return {
    id, title, description, source, score, status, brandId, businessUnitId, regionId,
    ...(promotedToCampaignId ? { promotedToCampaignId } : {}),
    createdAt: at(created, '10:00'),
    updatedAt: at(updated, '15:00'),
  };
}

/** The R&D pipeline, the Strategy pipeline and the channel pilots, as ideas. */
export const ideas: Idea[] = [
  idea('IDE-001', 'Lead Hearth Tea\'s autumn with the zero-added-sugar claim', 'Ingredient-conscious shoppers (PS-002) choose zero-added-sugar variants. Lead the US autumn with the substantiated "Zero added sugar" claim (CL-2026-013), as the label states it.', 'customer-feedback', 78, 'Promoted', HT, 'BU-FR', US, -90, -50, 'CMP-005'),
  idea('IDE-002', 'Launch the Glow Pure lightweight serum in India', 'The lightweight serum project (RD-2026-001): a 30 ml airless pump serum for premium skincare enthusiasts. Missed its 2026-Q3 date after failed stability; now 2027-Q1.', 'workshop', 74, 'Promoted', GP, 'BU-BPC', IN, -260, -120, 'CMP-002'),
  idea('IDE-003', 'Silk Hair salon partners in Brazil', 'Salon-quality hair shoppers buy repair products after salon visits (PS-008). Partner with salons in São Paulo, in Portuguese.', 'field', 69, 'Promoted', SH, 'BU-BPC', BR, -120, -30, 'CMP-008'),
  idea('IDE-004', 'Sparkle Dish refill pouch with a subscription', 'The 500 ml refill pouch project (RD-2026-002), with a refill subscription for the pre-pilot list of refill subscribers (PS-005). Now due 2027-Q1.', 'workshop', 72, 'Promoted', SD, 'BU-HC', GB, -200, -25, 'CMP-009'),
  idea('IDE-005', 'Glow Pure SPF moisturiser for Brazil', 'The SPF moisturiser project (RD-2026-004) is at G1, concept screening. No price until G3 Development.', 'workshop', 61, 'Scored', GP, 'BU-BPC', BR, -70, -40),
  idea('IDE-006', 'Silk Hair scalp-care shampoo', 'The scalp-care shampoo project (RD-2026-005) is at G2, concept testing with the India team. The "scalp-safe" claim (CL-2026-014) has no evidence yet, so the test copy may not use it.', 'workshop', 66, 'Promoted', SH, 'BU-BPC', IN, -45, -6, 'CMP-016'),
  idea('IDE-007', 'Brightwash eco concentrate', 'The eco concentrate project (RD-2026-006) is at G1: a concentrate format to cut packaging. The "Less packaging" claim needs the packaging weight and dosing study (CL-2026-015) first.', 'workshop', 58, 'Scored', BW, 'BU-HC', GB, -40, -20),
  idea('IDE-008', 'Ready-to-drink tea entry in Brazil', 'The ready-to-drink tea opportunity (OP-2026-002): market entry, business case in review, 70% probability, expected 2027-Q1.', 'workshop', 55, 'Scored', HT, 'BU-FR', BR, -60, -14),
  idea('IDE-009', 'Swap UK grocery multi-buys for shallower price-offs', 'The trade intensity initiative (SI-2026-002) is Red at 22.6% against 20%. A 10% price-off at the discount chain lifted October sell-out by 12.6% for less spend than plan.', 'workshop', 81, 'Approved', SD, 'BU-HC', GB, -80, -4),
  idea('IDE-010', 'Retailer media test with Bazaar Square', 'Use Retail media, the retailer media network channel (CH-001), to reach Sparkle Dish and Brightwash shoppers at the shelf in India.', 'ai-suggested', 63, 'Draft', SD, 'BU-HC', IN, -9, -2),
  idea('IDE-011', 'Hearth Tea podcast sponsorship pilot', 'The podcast channel (CH-008) is in pilot. Parked while the label complaint is open: a host read of the claim is the last thing to add now.', 'field', 49, 'Parked', HT, 'BU-FR', US, -75, -3),
  idea('IDE-012', 'Sparkle Dish refill pouch pilot in 2026-Q2', 'The original refill pilot. Superseded when the pouch launch moved past 2026-Q2; the pilot campaign was cancelled.', 'workshop', 64, 'Archived', SD, 'BU-HC', GB, -300, -150, 'CMP-012'),
];

/* ------------------------------------------------------------------ */
/* Market sizing                                                       */
/* ------------------------------------------------------------------ */

const SIZING_CAVEAT =
  'Illustrative placeholder: derived from the data set\'s net sales and value shares, not from a licensed market estimate. Net sales are invoiced values and shares are retail values, so the category size is indicative only.';

/**
 * SOM is the business unit's October 2026 net sales run-rate (Finance tab, x 12). SAM
 * divides each brand-market's October net sales by its value share (Strategy tab) and
 * sums them. TAM, the same categories across the group's roughly 30 countries, is
 * invented. Amounts in EUR, the data set's reporting currency.
 */
export const marketSizings: MarketSizing[] = [
  {
    id: 'MSZ-001',
    businessUnitId: 'BU-HC',
    tam: 6000000000,
    sam: 988900000,
    som: 140340000,
    currency: 'EUR',
    methodology: 'SOM is Home Care October 2026 net sales (EUR 11,695K) x 12. SAM sums Sparkle Dish and Brightwash October net sales in India and the UK divided by their value shares, x 12.',
    assumptions: [SIZING_CAVEAT, 'Value shares: Sparkle Dish 18.4% India, 21.1% UK; Brightwash 9.6% India, 7.9% UK (October 2026)', 'TAM is a placeholder for the same categories group-wide'],
    sourceLabel: `Finance and Strategy tabs, October 2026 - ${SIZING_CAVEAT}`,
    confidence: 0.35,
    createdAt: at(-20, '09:00'),
    updatedAt: at(-1, '09:00'),
  },
  {
    id: 'MSZ-002',
    businessUnitId: 'BU-BPC',
    tam: 14000000000,
    sam: 2500600000,
    som: 81240000,
    currency: 'EUR',
    methodology: 'SOM is Beauty & Personal Care October 2026 net sales (EUR 6,770K) x 12. SAM sums Glow Pure and Silk Hair October net sales by market divided by their value shares, x 12.',
    assumptions: [SIZING_CAVEAT, 'Value shares: Glow Pure 6.5% India, 2.8% Brazil; Silk Hair 4.2% India, 3.1% Brazil, 1.4% US (October 2026)', 'TAM is a placeholder for the same categories group-wide'],
    sourceLabel: `Finance and Strategy tabs, October 2026 - ${SIZING_CAVEAT}`,
    confidence: 0.3,
    createdAt: at(-20, '09:10'),
    updatedAt: at(-1, '09:10'),
  },
  {
    id: 'MSZ-003',
    businessUnitId: 'BU-FR',
    tam: 5500000000,
    sam: 950300000,
    som: 35160000,
    currency: 'EUR',
    methodology: 'SOM is Hearth Tea US October 2026 net sales (EUR 2,930K) x 12. SAM is that figure divided by Hearth Tea\'s 3.7% value share of US hot tea, x 12.',
    assumptions: [SIZING_CAVEAT, 'Value share: Hearth Tea 3.7% of US hot tea, down 0.2 points in October 2026', 'TAM is a placeholder for hot tea group-wide'],
    sourceLabel: `Finance and Strategy tabs, October 2026 - ${SIZING_CAVEAT}`,
    confidence: 0.35,
    createdAt: at(-20, '09:20'),
    updatedAt: at(-1, '09:20'),
  },
];

/* ------------------------------------------------------------------ */
/* Messaging houses                                                    */
/* ------------------------------------------------------------------ */

export const messagingHouses: MessagingHouse[] = [
  {
    id: 'MSH-001',
    strategyId: 'STR-001',
    primaryMessage: 'Premium skincare that names the test behind every benefit.',
    pillars: [
      { title: 'Evidence first', proofPoints: ['Claims only from the substantiated register', '"Dermatologist tested" waits for the 60-participant study report, due 2026-12-31', 'Stability results published per formulation'] },
      { title: 'Made for India', proofPoints: ['Formulated and filled at the India Beauty Plant', 'Daily cream FM-GP-IN-020 approved, 11 ingredients', 'Priced in rupees from the 2026 price list'] },
      { title: 'A routine, not a product', proofPoints: ['Cream today, serum in 2027-Q1', 'Routine content for daily skincare routine builders', 'Replenishment every two months, as the persona buys'] },
    ],
    objections: [
      { objection: 'Why is the serum late?', response: 'It failed a stability test (colour drift at week 8) and is being reformulated. We would rather launch late than launch a product that changes on the shelf.' },
      { objection: 'Is it dermatologist tested?', response: 'The study has run; the report is due by the end of December. Until it is in, we do not say so.' },
    ],
    createdAt: at(-120, '10:00'),
    updatedAt: at(-6, '10:00'),
  },
  {
    id: 'MSH-002',
    strategyId: 'STR-003',
    primaryMessage: 'Club value, and a label you can take at its word.',
    pillars: [
      { title: 'Label honesty', proofPoints: ['"Zero added sugar" substantiated by laboratory analysis, valid to 2027-09-30', 'Approved for pack on 2026-02-10, with a state-by-state labelling review', 'The ad says what the label says, word for word'] },
      { title: 'Club value', proofPoints: ['12-pack club box at USD 10.99', 'Club pack discount lifted August sell-out 11.1%', 'Shared across the household'] },
      { title: 'Trade discipline', proofPoints: ['Trade intensity down to 26.6% in October from 27.1% in August', 'Sell-in kept in step with sell-out', 'Fewer, better-timed club promotions'] },
    ],
    objections: [
      { objection: 'Consumers say the label does not match what is in the box.', response: 'We take that seriously. Complaint case CS-2026-0412 is with Legal (matter LT-2026-006), and every send that leads with the claim is held until Legal clears it again.' },
      { objection: 'Why so many promotions?', response: 'There are fewer this year, and each one is measured against its plan.' },
    ],
    createdAt: at(-100, '10:00'),
    updatedAt: at(-3, '17:00'),
  },
];

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

function campaign(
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
  startDate: string,
  endDate: string,
  kpiIds: string[],
  created: number,
  updated: number,
  links: { strategyId?: string; ideaId?: string } = {},
): Campaign {
  return {
    id, name, campaignType, status, classification, ...links, brandId, businessUnitId, regionIds, budgetAllocation,
    ownerStakeholderId, startDate, endDate, kpiIds, workflowId: 'WF-002',
    createdAt: at(created, '09:00'), updatedAt: at(updated, '16:00'),
  };
}

/**
 * CMP-005 is the sharpest record. Its whole case is "Zero added sugar"; CRI-002 is a
 * spike of US complaints that the Hearth Tea label does not match the product. The
 * campaign is Paused, its three activities are Blocked, its sends are Paused, and the
 * audit trail names the incident and the contradiction.
 */
/**
 * PLAN-008. Store records name the retailer they run at by its trade account id (Master
 * Data retailers): the multi-buys, the sampling days and the in-store activation are at
 * Bazaar Square; the UK multi-pack at Daily Fresh Grocers.
 */
const CHAIN_A = 'RT-IN-001';
const GROUP_B = 'RT-GB-001';

/** PLAN-008. The seeded intake request raised from a store idea (REQ-010, from IDE-010). */
export const STORE_OF_IDEA: Readonly<Record<string, string>> = { 'IDE-010': CHAIN_A };

/**
 * PLAN-007. The Local Promotions Coordinator's own budget line, which its requests charge
 * to. **Assumption**: the data set holds no local promotions budget, so the amount (EUR 60
 * thousand, held in USD) is a proposal until Finance sets one.
 */
export const OWN_BUDGET_LINES = [
  { id: 'OBL-001', name: 'India local promotions FY2026', ownerRole: 'Local Promotions Coordinator', regionId: IN, fiscalYear: 'FY2026', amount: usdFromEurK(60) },
] as const;

/**
 * CAMP-007. Owners follow the brand: Sparkle Dish campaigns belong to Brand Manager, Home
 * Care (STK-G09), Silk Hair campaigns to Brand Manager, Beauty & Personal Care (STK-G08),
 * the other brands' to the Campaign Manager; the PR Manager owns PR activities only.
 * Silk Hair Winter Repair — US (CMP-013) is this winter's plan line, Nov 16, 2026 – Jan 31, 2027.
 */
export const campaigns: Campaign[] = [
  { ...campaign('CMP-001', 'Sparkle Dish Multi-buy Season — India', 'seasonal', 'Live', 'Public', SD, 'BU-HC', [IN], 520000, 'STK-G09', d(-91), d(15), ['KPI-014'], -120, -1, { strategyId: 'STR-006' }), storeId: CHAIN_A },
  campaign('CMP-002', 'Glow Pure Lightweight Serum Launch — India', 'product-launch', 'In Approval', 'Confidential', GP, 'BU-BPC', [IN], 320000, 'STK-007', d(72), d(181), [], -110, -2, { strategyId: 'STR-001', ideaId: 'IDE-002' }),
  campaign('CMP-003', 'Hearth Tea Club Pack Value — US', 'always-on', 'Live', 'Public', HT, 'BU-FR', [US], 450000, 'STK-007', d(-152), d(92), [], -180, -1, { strategyId: 'STR-003' }),
  campaign('CMP-004', 'Brightwash Colour Care Multi-pack — UK', 'seasonal', 'Completed', 'Public', BW, 'BU-HC', [GB], 125000, 'STK-007', d(-68), d(-20), [], -100, -18, { strategyId: 'STR-005' }),
  campaign('CMP-005', 'Hearth Tea Zero Added Sugar — US', 'always-on', 'Paused', 'Public', HT, 'BU-FR', [US], 260000, 'STK-007', d(-47), d(50), ['KPI-013'], -80, -4, { strategyId: 'STR-003', ideaId: 'IDE-001' }),
  campaign('CMP-006', 'Silk Hair Repair Ritual — India', 'always-on', 'Live', 'Public', SH, 'BU-BPC', [IN], 230000, 'STK-G08', d(-122), d(61), ['KPI-001'], -150, -1, { strategyId: 'STR-004' }),
  campaign('CMP-007', 'Silk Hair Gift with Purchase — US', 'seasonal', 'Live', 'Public', SH, 'BU-BPC', [US], 100000, 'STK-G08', d(-33), d(15), [], -60, -1),
  campaign('CMP-008', 'Silk Hair Salon Partners — Brazil', 'seasonal', 'Approved', 'Public', SH, 'BU-BPC', [BR], 190000, 'STK-G08', d(9), d(118), [], -90, -6, { ideaId: 'IDE-003' }),
  campaign('CMP-009', 'Sparkle Dish Refill Pouch Launch — UK', 'product-launch', 'Planned', 'Internal', SD, 'BU-HC', [GB], 240000, 'STK-G09', d(72), d(212), ['KPI-003'], -70, -10, { strategyId: 'STR-002', ideaId: 'IDE-004' }),
  campaign('CMP-010', 'Glow Pure Gift with Purchase — Brazil', 'seasonal', 'Completed', 'Public', GP, 'BU-BPC', [BR], 95000, 'STK-007', '2026-09-01', '2026-09-30', [], -90, -28),
  campaign('CMP-011', 'Hearth Tea Cold-Brew Sachet Launch — US', 'product-launch', 'Draft', 'Confidential', HT, 'BU-FR', [US], 280000, 'STK-007', d(93), d(212), [], -20, -4),
  campaign('CMP-012', 'Sparkle Dish Refill Pouch Pilot — UK', 'product-launch', 'Cancelled', 'Internal', SD, 'BU-HC', [GB], 60000, 'STK-G09', d(-208), d(-123), [], -240, -150, { ideaId: 'IDE-012' }),
  campaign('CMP-013', 'Silk Hair Winter Repair — US', 'seasonal', 'Planned', 'Public', SH, 'BU-BPC', [US], 75000, 'STK-G08', '2026-11-16', '2027-01-31', [], -380, -5),
  campaign('CMP-014', 'Brightwash Big Pack Value — India', 'always-on', 'Live', 'Public', BW, 'BU-HC', [IN], 110000, 'STK-007', d(-60), d(61), ['KPI-004'], -75, -2),
  campaign('CMP-015', 'Sparkle Dish Festive Price-off — UK', 'seasonal', 'Live', 'Public', SD, 'BU-HC', [GB], FESTIVE_PRICE_OFF_PLAN_USD, 'STK-G09', '2026-10-05', d(54), [], -45, -1, { strategyId: 'STR-002', ideaId: 'IDE-009' }),
  campaign('CMP-016', 'Silk Hair Scalp-Care Concept Test — India', 'product-launch', 'Draft', 'Confidential', SH, 'BU-BPC', [IN], 80000, 'STK-G08', d(16), d(76), [], -6, -2, { strategyId: 'STR-004', ideaId: 'IDE-006' }),
];

/* ------------------------------------------------------------------ */
/* Campaign activities                                                 */
/* ------------------------------------------------------------------ */

function activity(
  id: string,
  name: string,
  campaignId: string,
  channelId: string,
  startDate: string,
  endDate: string,
  status: CampaignActivity['status'],
  spendAllocated: number,
  ownerStakeholderId: string,
  created: number,
  updated: number,
  agencyId?: string,
): CampaignActivity {
  return {
    id, name, campaignId, channelId, startDate, endDate, ...(agencyId ? { agencyId } : {}), status, spendAllocated,
    ownerStakeholderId, createdAt: at(created, '09:10'), updatedAt: at(updated, '16:10'),
  };
}

/**
 * The seven trade promotions are activities on the in-store and trade events channel,
 * with the Sales tab's dates, retailer and actual spend (EUR thousands to USD).
 */
export const campaignActivities: CampaignActivity[] = [
  { ...activity('ACT-001', 'Multi-buy at Bazaar Square (PR-IN-2026-021)', 'CMP-001', 'CHN-006', '2026-08-04', '2026-08-18', 'Completed', usdFromEurK(118), 'STK-007', -110, -74), storeId: CHAIN_A },
  { ...activity('ACT-002', 'Festive multi-buy at Bazaar Square (PR-IN-2026-023)', 'CMP-001', 'CHN-006', '2026-10-01', '2026-10-24', 'Completed', usdFromEurK(162), 'STK-007', -60, -7), storeId: CHAIN_A },
  activity('ACT-003', 'Multi-buy season social', 'CMP-001', 'CHN-002', d(-91), d(15), 'In Progress', 140000, 'STK-007', -110, -1, 'AGY-001'),
  activity('ACT-004', 'Household recipe email', 'CMP-001', 'CHN-001', d(-46), d(15), 'In Progress', 24000, 'STK-002', -60, -2),
  activity('ACT-005', 'Serum launch page and claims panel', 'CMP-002', 'CHN-003', d(72), d(181), 'Blocked', 60000, 'STK-002', -100, -9),
  activity('ACT-006', 'Creator trial seeding for premium skincare enthusiasts', 'CMP-002', 'CHN-002', d(72), d(151), 'Planned', 180000, 'STK-007', -100, -12, 'AGY-001'),
  activity('ACT-007', 'Serum launch email to routine builders', 'CMP-002', 'CHN-001', d(79), d(120), 'Planned', 30000, 'STK-002', -95, -12),
  activity('ACT-008', 'Club pack discount at Costwise Club (PR-US-2026-006)', 'CMP-003', 'CHN-006', '2026-08-01', '2026-08-31', 'Completed', usdFromEurK(214), 'STK-008', -120, -61),
  activity('ACT-009', 'Club member email programme', 'CMP-003', 'CHN-001', d(-152), d(92), 'In Progress', 60000, 'STK-008', -175, -4),
  activity('ACT-010', 'Club pack social', 'CMP-003', 'CHN-002', d(-152), d(92), 'In Progress', 90000, 'STK-008', -175, -2),
  { ...activity('ACT-011', 'Multi-pack at Daily Fresh Grocers (PR-GB-2026-011)', 'CMP-004', 'CHN-006', '2026-09-07', '2026-09-27', 'Completed', usdFromEurK(74), 'STK-007', -90, -34), storeId: GROUP_B },
  activity('ACT-012', 'Colour care social', 'CMP-004', 'CHN-002', d(-68), d(-20), 'Completed', 38000, 'STK-010', -90, -20, 'AGY-001'),
  activity('ACT-013', 'Zero added sugar product page', 'CMP-005', 'CHN-003', d(-47), d(50), 'Blocked', 65000, 'STK-008', -75, -4),
  activity('ACT-014', 'Zero added sugar social burst', 'CMP-005', 'CHN-002', d(-19), d(50), 'Blocked', 150000, 'STK-008', -60, -4),
  activity('ACT-015', 'Zero added sugar email to ingredient-conscious shoppers', 'CMP-005', 'CHN-001', d(-12), d(50), 'Blocked', 25000, 'STK-002', -40, -4),
  activity('ACT-016', 'Repair routine social', 'CMP-006', 'CHN-002', d(-122), d(61), 'In Progress', 120000, 'STK-007', -150, -1),
  activity('ACT-017', 'Repair routine email series', 'CMP-006', 'CHN-001', d(-122), d(61), 'In Progress', 30000, 'STK-002', -150, -3),
  { ...activity('ACT-018', 'In-store sampling at Bazaar Square', 'CMP-006', 'CHN-006', d(9), d(36), 'Planned', 45000, 'STK-007', -40, -5), storeId: CHAIN_A },
  activity('ACT-019', 'Gift with purchase at Costwise Club (PR-US-2026-008)', 'CMP-007', 'CHN-006', '2026-10-05', '2026-10-31', 'In Progress', usdFromEurK(57), 'STK-008', -50, 0),
  activity('ACT-020', 'Gift with purchase social', 'CMP-007', 'CHN-002', d(-33), d(15), 'In Progress', 30000, 'STK-008', -50, -1),
  activity('ACT-021', 'Salon partner launch, São Paulo', 'CMP-008', 'CHN-006', d(18), d(19), 'Planned', 70000, 'STK-007', -80, -6, 'AGY-002'),
  activity('ACT-022', 'Salon partners social (pt-BR)', 'CMP-008', 'CHN-002', d(9), d(118), 'Planned', 90000, 'STK-007', -80, -6, 'AGY-002'),
  activity('ACT-023', 'Refill subscriber pre-launch email', 'CMP-009', 'CHN-001', d(72), d(120), 'Planned', 25000, 'STK-002', -60, -10),
  activity('ACT-024', 'Refill pouch launch page', 'CMP-009', 'CHN-003', d(72), d(212), 'Planned', 60000, 'STK-002', -60, -10),
  activity('ACT-025', 'Gift with purchase at Mercado Ipê (PR-BR-2026-004)', 'CMP-010', 'CHN-006', '2026-09-01', '2026-09-30', 'Completed', usdFromEurK(71), 'STK-007', -85, -31),
  activity('ACT-026', 'Gift with purchase social (pt-BR)', 'CMP-010', 'CHN-002', '2026-09-01', '2026-09-30', 'Completed', 14000, 'STK-007', -85, -31, 'AGY-002'),
  activity('ACT-027', 'Cold-brew sachet launch page', 'CMP-011', 'CHN-003', d(93), d(212), 'Planned', 50000, 'STK-008', -20, -4),
  activity('ACT-028', 'Refill pilot sign-up page', 'CMP-012', 'CHN-003', d(-208), d(-169), 'Completed', 12000, 'STK-002', -230, -150),
  activity('ACT-029', 'Winter repair social', 'CMP-013', 'CHN-002', '2026-11-16', '2027-01-31', 'Planned', 62000, 'STK-008', -370, -5),
  activity('ACT-030', 'Winter repair email', 'CMP-013', 'CHN-001', '2026-11-23', '2027-01-31', 'Planned', 9000, 'STK-002', -370, -5),
  activity('ACT-031', 'Big pack value social', 'CMP-014', 'CHN-002', d(-60), d(61), 'In Progress', 55000, 'STK-007', -70, -2),
  activity('ACT-032', 'Distributor outlet point-of-sale kit (Shree Ganesh Distributors)', 'CMP-014', 'CHN-006', d(-46), d(45), 'In Progress', 35000, 'STK-007', -60, -3),
  activity('ACT-033', 'Price-off 10% at ValuePoint Discount (PR-GB-2026-010)', 'CMP-015', 'CHN-006', '2026-10-05', '2026-10-25', 'Completed', usdFromEurK(88), 'STK-007', -40, -6),
  activity('ACT-034', 'Festive stock-up social', 'CMP-015', 'CHN-002', '2026-10-05', d(54), 'In Progress', 60000, 'STK-010', -40, -1, 'AGY-001'),
  activity('ACT-035', 'Scalp-care concept test invitations', 'CMP-016', 'CHN-001', d(16), d(76), 'Planned', 25000, 'STK-002', -6, -2),
];

/* ------------------------------------------------------------------ */
/* Briefs                                                              */
/* ------------------------------------------------------------------ */

function brief(
  id: string,
  title: string,
  objective: string,
  keyMessages: string[],
  campaignId: string,
  campaignActivityId: string | undefined,
  author: string,
  approvalId: string | undefined,
  status: Brief['status'],
  created: number,
  updated: number,
): Brief {
  return {
    id, title, objective, keyMessages, campaignId, ...(campaignActivityId ? { campaignActivityId } : {}),
    authorStakeholderId: author, ...(approvalId ? { approvalId } : {}), status,
    createdAt: at(created, '09:00'), updatedAt: at(updated, '14:00'),
  };
}

export const briefs: Brief[] = [
  brief('BRF-001', 'Sparkle Dish multi-buy season, India', 'Run two multi-buys at Bazaar Square, in August and for the festive season, and keep the uplift above 15% without adding depth.',
    ['Two for less, on the 750 ml bottle at MRP 199', 'Clean plates after the festive dinner', 'At Bazaar Square while stocks last'], 'CMP-001', 'ACT-002', 'STK-007', 'APR-001', 'Approved', -115, -100),
  brief('BRF-002', 'Glow Pure lightweight serum, launch narrative', 'Introduce the serum as the next step in the Glow Pure routine, with only substantiated claims. "Dermatologist tested" is not available until CL-2026-012 is substantiated.',
    ['The lightweight step in your routine', 'Airless pump keeps the formula as made', 'Every claim with its test named'], 'CMP-002', 'ACT-005', 'STK-007', 'APR-002', 'In Review', -100, -2),
  brief('BRF-003', 'Hearth Tea club value', 'Make the club pack the obvious household choice at Costwise Club while trade intensity comes down toward 25%.',
    ['Club value per cup', 'Shared across the household', 'What the label says, and only that'], 'CMP-003', 'ACT-009', 'STK-008', 'APR-003', 'Approved', -175, -160),
  brief('BRF-004', 'Hearth Tea zero added sugar', 'Lead the US autumn with "Zero added sugar" (CL-2026-013), exactly as approved for pack, for ingredient-conscious shoppers.',
    ['Zero added sugar, laboratory tested', 'Read the label: it says the same', 'The tea you already like, nothing added'], 'CMP-005', 'ACT-014', 'STK-008', 'APR-004', 'Approved', -75, -62),
  brief('BRF-005', 'Silk Hair repair ritual, India', 'Grow repeat purchase among salon-quality hair shoppers with a shampoo-and-conditioner routine.',
    ['The salon result, kept at home', 'Shampoo and conditioner, made to be used together', 'Real reviews from real salon-goers'], 'CMP-006', 'ACT-016', 'STK-007', 'APR-005', 'Approved', -145, -130),
  brief('BRF-006', 'Silk Hair salon partners, Brazil', 'Launch salon partnerships in São Paulo, in Portuguese, with gifted product disclosed on every post.',
    ['A rotina do salão em casa', 'Parceria com salões em São Paulo', 'Reparação que você vê'], 'CMP-008', 'ACT-021', 'STK-007', 'APR-006', 'Approved', -85, -40),
  brief('BRF-007', 'Sparkle Dish refill pouch launch, UK', 'Turn the pre-pilot list into first subscribers when the 500 ml pouch launches in 2027-Q1, without a packaging claim the study has not made.',
    ['The refill that fits the bottle you have', 'Plant-based surfactants, certified', 'A subscription you can pause'], 'CMP-009', 'ACT-023', 'STK-002', undefined, 'Draft', -50, -10),
  brief('BRF-008', 'Sparkle Dish festive price-off, UK', 'Test a shallower 10% price-off at ValuePoint Discount in place of a multi-buy, toward the 20% trade intensity target.',
    ['10% off Sparkle Dish 500 ml', 'At ValuePoint Discount, 5 to 25 October', 'Plant-based surfactants'], 'CMP-015', 'ACT-033', 'STK-007', 'APR-008', 'In Review', -42, -1),
];

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function event(id: string, name: string, eventType: Event['eventType'], venue: string, startDate: string, endDate: string, regionId: string, owner: string, created: number, updated: number, campaignId?: string): Event {
  return { id, name, eventType, venue, startDate, endDate, ...(campaignId ? { campaignId } : {}), regionId, ownerStakeholderId: owner, createdAt: at(created, '09:00'), updatedAt: at(updated, '16:00') };
}

/* EVT-004: the Trade Events Manager owns the trade events; the field team leads the
   sampling days on site; the trade events name the accounts they meet. */
const TRADE_EVENTS_MANAGER = 'STK-O35';
const FIELD_TEAM = 'STK-G05';

export const events: Event[] = [
  event('EVT-001', 'Silk Hair salon partner launch', 'launch', 'Partner salon academy, São Paulo', d(18), d(19), BR, 'STK-007', -80, -6, 'CMP-008'),
  { ...event('EVT-002', 'Festive in-store activation', 'activation', 'Bazaar Square flagship, Mumbai', d(-21), d(-19), IN, TRADE_EVENTS_MANAGER, -60, -19, 'CMP-001'), storeId: CHAIN_A, accountNames: ['Bazaar Square'] },
  { ...event('EVT-003', 'Retail trade show', 'tradeshow', 'Exhibition centre, Birmingham', d(95), d(97), GB, TRADE_EVENTS_MANAGER, -30, -5), accountNames: ['Daily Fresh Grocers', 'ValuePoint Discount'] },
  event('EVT-004', 'US town hall on the Q3 engagement results', 'internal', 'US Foods Plant canteen and online', d(12), d(12), US, 'STK-009', -10, -2),
  {
    ...event('EVT-005', 'Silk Hair sampling days', 'sampling', 'Bazaar Square stores, Mumbai and Pune', d(14), d(15), IN, TRADE_EVENTS_MANAGER, -40, -5, 'CMP-006'),
    storeId: CHAIN_A,
    staff: [{ stakeholderId: FIELD_TEAM, role: 'On-site lead' }],
  },
  event('EVT-006', 'Claims and labelling briefing for marketers', 'internal', 'Online', d(5), d(5), US, 'STK-003', -3, -1),
];

/* ------------------------------------------------------------------ */
/* Money                                                               */
/* ------------------------------------------------------------------ */

function budget(id: string, name: string, businessUnitId: string, amountPlanned: number, campaignIds: string[], created: number, updated: number): Budget {
  const allocation = (campaignId: string): number => campaigns.find((c) => c.id === campaignId)?.budgetAllocation ?? 0;
  return {
    id, name, fiscalYear: 'FY2026', businessUnitId, amountPlanned,
    allocations: campaignIds.map((campaignId) => ({ campaignId, amount: allocation(campaignId) })),
    createdAt: at(created, '09:00'), updatedAt: at(updated, '11:00'),
  };
}

/** Marketing budgets are invented: the data set's Finance tab holds net sales budgets only. */
export const budgets: Budget[] = [
  budget('BUD-001', 'Home Care marketing FY2026', 'BU-HC', 1650000, ['CMP-001', 'CMP-004', 'CMP-009', 'CMP-012', 'CMP-014', 'CMP-015'], -300, -10),
  budget('BUD-002', 'Beauty & Personal Care marketing FY2026', 'BU-BPC', 1350000, ['CMP-002', 'CMP-006', 'CMP-007', 'CMP-008', 'CMP-010', 'CMP-013', 'CMP-016'], -300, -10),
  budget('BUD-003', 'Foods & Refreshment marketing FY2026', 'BU-FR', 1150000, ['CMP-003', 'CMP-005', 'CMP-011'], -300, -4),
];

function scenario(id: string, campaignId: string, kind: BudgetScenario['kind'], spend: number, expectedConversions: number, expectedRoi: number, assumptions: string[]): BudgetScenario {
  return { id, campaignId, kind, spend, expectedConversions, expectedRoi, assumptions, createdAt: at(-44, '10:00'), updatedAt: at(-8, '10:00') };
}

/** Uplifts come from the Sales tab's promotions; the rest is planning assumption. */
export const budgetScenarios: BudgetScenario[] = [
  scenario('BSC-001', 'CMP-015', 'conservative', 120000, 88000, 1.6, ['Price-off only, no social support', 'Uplift as the October price-off: 12.6%', 'Trade intensity holds near 22.4%']),
  scenario('BSC-002', 'CMP-015', 'base', 154248, 112000, 1.9, ['Price-off at ValuePoint Discount plus festive social', `Uplift 12.6%, spend below the ${festivePlanEur} plan`, 'Moves Sparkle Dish UK toward the 20% trade intensity target']),
  scenario('BSC-003', 'CMP-015', 'aggressive', 230000, 141000, 1.4, ['A second multi-buy at Daily Fresh Grocers as well', 'Uplift nearer the India multi-buys (17.2% to 21.4%)', 'Works against the multi-buy reduction initiative']),
  scenario('BSC-004', 'CMP-006', 'conservative', 150000, 41000, 2.2, ['Social and email only; sampling deferred', 'Repeat purchase held at the current rate']),
  scenario('BSC-005', 'CMP-006', 'base', 195000, 52000, 2.6, ['Social, email and November sampling at Bazaar Square', 'Builds on October net sales 6.8% above budget']),
  scenario('BSC-006', 'CMP-006', 'aggressive', 260000, 61000, 2.3, ['Adds retailer media at Bazaar Square', 'Hair care line LN-IN-001-C at 70.3% OEE limits extra volume']),
];
