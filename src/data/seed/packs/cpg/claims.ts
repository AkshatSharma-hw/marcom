/**
 * Meridian's claim library and the claim requests waiting on their three signers
 * (GRD-002, GRD-003, GRD-004). Every other pack builds these from its brands; Meridian's
 * are the data set's own claims, so they are written here.
 *
 * One claim per brand, valid only where the brand is sold: Sparkle Dish everywhere,
 * Glow Pure in India and Brazil, Hearth Tea in the United States, Brightwash in India and
 * the United Kingdom, Silk Hair in India, Brazil and the United States. The corporate
 * claims hold in every market.
 *
 *   CLM-004 "Dermatologist tested" is CL-2026-012: Pending in the claims register until
 *           the clinical study report lands, so it stays in review and no form offers it.
 *   CLM-005 "Zero added sugar" is CL-2026-013: approved for pack in the US with the label
 *           as proof, and under review while CRI-002 (the label complaints) is active.
 *
 * The requests are what the brands have actually asked Legal for. None is a software or
 * security claim: Meridian sells dish liquid, skin care, tea, laundry and hair care.
 */

import type { ClaimRecord } from '@/data/enterprise/guardrails';
import type { ClaimRequest } from '@/data/enterprise/guardrailRequests';
import { ALL_MARKETS, BR, BW, GB, GP, HT, IN, SD, SH, US, d } from './base';

/** The Head of Brand, the brand governance lead who proposes Meridian's claims. */
const HEAD_OF_BRAND = 'STK-006';

/** Where each brand is sold, from the data set's brand master. */
export const BRAND_MARKETS: Readonly<Record<string, readonly string[]>> = {
  [SD]: ALL_MARKETS,
  [GP]: [IN, BR],
  [HT]: [US],
  [BW]: [IN, GB],
  [SH]: [IN, BR, US],
};

/** The claims register in the Legal tab of the data set. */
const CLAIMS_REGISTER = '/company-data?dept=legal';

export const claimLibrary: ClaimRecord[] = [
  {
    id: 'CLM-001',
    wording: 'Meridian Consumer Group is committed to independent verification of its published results.',
    brandId: '',
    ownerScope: 'Enterprise',
    /* A corporate claim no brand may reword (SC-05). */
    overrideAllowed: false,
    status: 'Approved',
    proofLink: '/research?insight=INS-001',
    markets: [...ALL_MARKETS],
    expiresOn: d(321),
    personaIds: [],
  },
  {
    id: 'CLM-002',
    wording: 'Standard legal boilerplate for all external communications.',
    brandId: '',
    ownerScope: 'Enterprise',
    overrideAllowed: true,
    status: 'Approved',
    proofLink: '/governance',
    markets: [...ALL_MARKETS],
    expiresOn: d(505),
    personaIds: [],
  },
  {
    id: 'CLM-003',
    wording: 'Cuts through grease in cold water',
    brandId: SD,
    ownerScope: 'Brand',
    overrideAllowed: false,
    status: 'Approved',
    proofLink: '/research?insight=INS-002',
    markets: [...BRAND_MARKETS[SD]],
    expiresOn: d(230),
    personaIds: ['PER-001'],
    category: 'Product benefits',
  },
  {
    id: 'CLM-004',
    wording: 'Dermatologist tested',
    brandId: GP,
    ownerScope: 'Brand',
    overrideAllowed: false,
    /* CL-2026-012 is Pending: the clinical study report is due 2026-12-31. */
    status: 'In review',
    proofLink: CLAIMS_REGISTER,
    markets: [...BRAND_MARKETS[GP]],
    expiresOn: d(230),
    personaIds: ['PER-001'],
    category: 'Safety',
    sourceRef: 'CL-2026-012',
  },
  {
    id: 'CLM-005',
    wording: 'Zero added sugar',
    brandId: HT,
    ownerScope: 'Brand',
    overrideAllowed: false,
    /* CL-2026-013 is approved for pack; CRI-002 puts it under review. */
    status: 'Under review',
    proofLink: '/assets/AST-009',
    markets: [...BRAND_MARKETS[HT]],
    expiresOn: d(230),
    personaIds: ['PER-001'],
    category: 'Product benefits',
    sourceRef: 'CL-2026-013',
    reviewIncidentId: 'CRI-002',
  },
  {
    id: 'CLM-006',
    wording: 'Keeps colours bright for 30 washes',
    brandId: BW,
    ownerScope: 'Brand',
    overrideAllowed: false,
    status: 'Approved',
    proofLink: '/research?insight=INS-014',
    markets: [...BRAND_MARKETS[BW]],
    expiresOn: d(230),
    personaIds: ['PER-001'],
    category: 'Product benefits',
  },
  {
    id: 'CLM-007',
    wording: '62% less breakage after four weeks of use',
    brandId: SH,
    ownerScope: 'Brand',
    overrideAllowed: false,
    status: 'Approved',
    proofLink: '/research?insight=INS-005',
    markets: [...BRAND_MARKETS[SH]],
    expiresOn: d(230),
    personaIds: ['PER-001'],
    category: 'Product benefits',
  },
  {
    id: 'CLM-008',
    wording: 'Glow Pure is rated first for service in an independent survey.',
    brandId: GP,
    ownerScope: 'Brand',
    overrideAllowed: false,
    /* Past its date, so FR-4.2.02's block has a case. */
    status: 'Expired',
    proofLink: '/research?insight=INS-001',
    markets: [...BRAND_MARKETS[GP]],
    expiresOn: d(-74),
    personaIds: [],
  },
  {
    id: 'CLM-009',
    wording: 'Hearth Tea sustainability claim, withdrawn pending new evidence.',
    brandId: HT,
    ownerScope: 'Brand',
    overrideAllowed: false,
    status: 'Withdrawn',
    proofLink: '/governance',
    markets: [...BRAND_MARKETS[HT]],
    expiresOn: d(171),
    personaIds: [],
  },
];

/**
 * GRD-009. The conditions on the rules that hold the two register claims: Zero added
 * sugar only where the label says it, Dermatologist tested only once substantiated.
 */
export const ruleConditions: Readonly<Record<string, string>> = {
  'CLM-004': "Only after CL-2026-012 is substantiated.",
  'CLM-005': 'Only on Hearth Tea SKUs whose label states it (CL-2026-013).',
};

const request = (
  id: string,
  brandId: string,
  category: ClaimRequest['category'],
  wording: string,
  extra: Partial<ClaimRequest> & { markets: string[] },
): ClaimRequest => ({
  id,
  kind: 'New claim',
  wording,
  brandId,
  category,
  proofLink: CLAIMS_REGISTER,
  personaIds: [],
  expiresOn: d(321),
  requestedByStakeholderId: HEAD_OF_BRAND,
  requestedOn: d(-10),
  status: 'In review',
  ...extra,
});

export const claimRequests: ClaimRequest[] = [
  request('CRQ-001', SD, 'Product benefits', 'Sparkle Dish removes dried-on grease in one wash (in-house soak test, 2026)', {
    productId: 'PRD-SD-LIQ',
    proofLink: '/research?insight=INS-002',
    markets: [...BRAND_MARKETS[SD]],
  }),
  request('CRQ-002', GP, 'Safety', 'Dermatologist tested', {
    productId: 'PRD-GP-SER',
    sourceRef: 'CL-2026-012',
    markets: [IN],
  }),
  request('CRQ-003', HT, 'Product benefits', 'Zero added sugar', {
    sourceRef: 'CL-2026-013',
    proofLink: '/assets/AST-009',
    markets: [US],
  }),
  request('CRQ-004', SD, 'Environmental', 'Sparkle Dish Refill Pouch uses 70% less plastic than the 750 ml bottle', {
    productId: 'PRD-SD-REF',
    markets: [GB],
  }),
];
