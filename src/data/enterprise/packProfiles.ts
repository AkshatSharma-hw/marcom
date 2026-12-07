/**
 * The authored half of the enterprise layer: each pack's brands tagged by
 * business model (SC-01) and its product hierarchy (SC-03), in that pack's own
 * language.
 *
 * Each pack deliberately leaves one not-yet-live product launch without a
 * product link, so the SC-03 activation gate can be shown on seeded data:
 *   default       CMP-017 Volt Buds Pro Teaser
 *   renewable     CMP-002 Al-Qasr Solar Bid Support
 *   cloud         CMP-002 Intelligence Model Garden GA
 *   lifesciences  CMP-002 Al-Nakheel National Immunisation Programme Bid
 */

import type { DemoPackId } from '@/lib/demoPack';
import { CPG_KPI_DEFINITIONS, PIPELINE_KPI_IDS } from './catalogues';
import type { PackProfile } from './types';

export const PACK_PROFILES: Record<DemoPackId, PackProfile> = {
  default: {
    brands: [
      { brandId: 'BRD-001', businessModel: 'mixed', reportingCurrency: 'USD' },
      { brandId: 'BRD-002', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-003', businessModel: 'B2C', reportingCurrency: 'USD' },
      { brandId: 'BRD-004', businessModel: 'B2B', reportingCurrency: 'USD' },
    ],
    productLines: [
      {
        id: 'PL-001',
        brandId: 'BRD-003',
        name: 'Volt smartphones',
        products: [
          {
            id: 'PRD-001',
            name: 'Volt5 5G',
            offers: [
              { name: 'Volt5 128 GB', sku: 'VLT5-128' },
              { name: 'Volt5 256 GB', sku: 'VLT5-256' },
            ],
          },
        ],
      },
      {
        id: 'PL-002',
        brandId: 'BRD-003',
        name: 'Volt audio',
        products: [
          {
            id: 'PRD-002',
            name: 'Volt Buds Pro',
            status: 'In development',
            offers: [{ name: 'Volt Buds Pro launch bundle', sku: 'VBP-LCH' }],
          },
        ],
      },
      {
        id: 'PL-003',
        brandId: 'BRD-002',
        name: 'Solara kitchen',
        products: [
          {
            id: 'PRD-003',
            name: 'Solara Kitchen Companion',
            offers: [{ name: 'Kitchen Companion starter set', sku: 'SKC-STR' }],
          },
        ],
      },
      {
        id: 'PL-004',
        brandId: 'BRD-002',
        name: 'Solara home',
        products: [
          {
            id: 'PRD-004',
            name: 'Solara Home Hub',
            offers: [{ name: 'Home Hub annual plan', sku: 'SHH-ANN' }],
          },
        ],
      },
      {
        id: 'PL-005',
        brandId: 'BRD-004',
        name: 'GridWorks cloud',
        products: [
          {
            id: 'PRD-005',
            name: 'GridWorks Sovereign Cloud',
            offers: [{ name: 'Sovereign Cloud EMEA tier', sku: 'GWS-EMEA' }],
          },
        ],
      },
      {
        id: 'PL-006',
        brandId: 'BRD-004',
        name: 'GridWorks connect',
        products: [
          {
            id: 'PRD-006',
            name: 'GridWorks Private 5G',
            offers: [{ name: 'Private 5G site licence', sku: 'GWP-SITE' }],
          },
        ],
      },
    ],
    campaignProducts: {
      'CMP-003': 'PRD-001',
      'CMP-014': 'PRD-001',
      'CMP-018': 'PRD-005',
      'CMP-019': 'PRD-003',
    },
  },

  renewable: {
    brands: [
      { brandId: 'BRD-001', businessModel: 'mixed', reportingCurrency: 'USD' },
      { brandId: 'BRD-002', businessModel: 'B2B', reportingCurrency: 'USD' },
      { brandId: 'BRD-003', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-004', businessModel: 'B2B', reportingCurrency: 'USD' },
    ],
    productLines: [
      {
        id: 'PL-001',
        brandId: 'BRD-003',
        name: 'Home storage',
        products: [
          {
            id: 'PRD-001',
            name: 'Sunhaven Home Battery',
            offers: [{ name: 'Home Battery 10 kWh', sku: 'SHB-10' }],
          },
        ],
      },
      {
        id: 'PL-002',
        brandId: 'BRD-003',
        name: 'Rooftop solar',
        products: [
          {
            id: 'PRD-002',
            name: 'Sunhaven Rooftop',
            offers: [{ name: 'Rooftop lease plan', sku: 'SHR-LSE' }],
          },
        ],
      },
      {
        id: 'PL-003',
        brandId: 'BRD-002',
        name: 'Utility solar',
        products: [
          {
            id: 'PRD-003',
            name: 'Terra Solar Farms',
            offers: [{ name: 'Terra EPC bid package', sku: 'TSF-EPC' }],
          },
        ],
      },
      {
        id: 'PL-004',
        brandId: 'BRD-004',
        name: 'Grid storage',
        products: [
          {
            id: 'PRD-004',
            name: 'Corevolt Grid Block',
            offers: [{ name: 'Grid Block 4 MWh', sku: 'CGB-4' }],
          },
        ],
      },
    ],
    campaignProducts: { 'CMP-004': 'PRD-001' },
  },

  cloud: {
    brands: [
      { brandId: 'BRD-001', businessModel: 'B2B', reportingCurrency: 'USD' },
      { brandId: 'BRD-002', businessModel: 'mixed', reportingCurrency: 'USD' },
      { brandId: 'BRD-003', businessModel: 'B2B', reportingCurrency: 'USD' },
      { brandId: 'BRD-004', businessModel: 'B2B', reportingCurrency: 'EUR' },
    ],
    productLines: [
      {
        id: 'PL-001',
        brandId: 'BRD-002',
        name: 'Compute',
        products: [
          {
            id: 'PRD-001',
            name: 'Compute Instances',
            offers: [{ name: 'Free tier', sku: 'KCI-FREE' }],
          },
          {
            id: 'PRD-002',
            name: 'Edge Runtime',
            status: 'In development',
            offers: [{ name: 'Edge Runtime preview', sku: 'KER-PRV' }],
          },
        ],
      },
      {
        id: 'PL-002',
        brandId: 'BRD-003',
        name: 'AI platform',
        products: [
          {
            id: 'PRD-003',
            name: 'Model Garden',
            offers: [{ name: 'Model Garden enterprise seat', sku: 'KMG-ENT' }],
          },
        ],
      },
      {
        id: 'PL-003',
        brandId: 'BRD-004',
        name: 'Sovereign regions',
        products: [
          {
            id: 'PRD-004',
            name: 'Sovereign Region Riyadh',
            offers: [{ name: 'Riyadh reserved capacity', sku: 'KSR-RUH' }],
          },
        ],
      },
    ],
    campaignProducts: { 'CMP-003': 'PRD-004', 'CMP-010': 'PRD-002' },
  },

  lifesciences: {
    brands: [
      { brandId: 'BRD-001', businessModel: 'mixed', reportingCurrency: 'USD' },
      { brandId: 'BRD-002', businessModel: 'B2B', reportingCurrency: 'USD' },
      { brandId: 'BRD-003', businessModel: 'B2B', reportingCurrency: 'EUR' },
      { brandId: 'BRD-004', businessModel: 'B2C', reportingCurrency: 'EUR' },
    ],
    productLines: [
      {
        id: 'PL-001',
        brandId: 'BRD-002',
        name: 'Oncology therapies',
        products: [
          {
            id: 'PRD-001',
            name: 'Calvexa',
            offers: [{ name: 'Calvexa second-line pack', sku: 'CLV-2L' }],
          },
        ],
      },
      {
        id: 'PL-002',
        brandId: 'BRD-003',
        name: 'Immunisation programmes',
        products: [
          {
            id: 'PRD-002',
            name: 'National programme supply',
            offers: [{ name: 'Programme tender supply', sku: 'CVX-TND' }],
          },
        ],
      },
      {
        id: 'PL-003',
        brandId: 'BRD-004',
        name: 'Over-the-counter wellness',
        products: [
          {
            id: 'PRD-003',
            name: 'Vitalis Winter Range',
            offers: [{ name: 'Winter Range family pack', sku: 'VWR-FAM' }],
          },
        ],
      },
    ],
    campaignProducts: { 'CMP-004': 'PRD-001' },
  },
  /*
   * Meridian Consumer Group: the Marketing Tool Demo tab's brands (Sparkle Dish mixed, the
   * rest B2C; group reporting currency EUR) and its product hierarchy, with each SKU as an
   * offer. The data set's product statuses Idea and Concept read as In development here,
   * the nearest status this layer has. CMP-011, the Hearth Tea cold-brew sachet launch, is
   * left without a product link for the SC-03 gate: its SKU has no price until G4.
   */
  cpg: {
    brands: [
      { brandId: 'BRD-001', businessModel: 'mixed', reportingCurrency: 'EUR' },
      { brandId: 'BRD-002', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-003', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-004', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-005', businessModel: 'B2C', reportingCurrency: 'EUR' },
    ],
    productLines: [
      {
        id: 'PL-SD-LIQ',
        brandId: 'BRD-001',
        name: 'Dishwash liquid',
        products: [
          {
            id: 'PRD-SD-LIQ',
            name: 'Sparkle Dish Liquid',
            /* ATTR-002. A supermarket dish liquid: about €2.50 a bottle, not the illustrative hundreds. */
            averagePrice: 2.49,
            offers: [
              { name: 'Sparkle Dish 750 ml, India', sku: 'SKU-SD-IN-750' },
              { name: 'Sparkle Dish 500 ml, UK', sku: 'SKU-SD-GB-500' },
            ],
          },
          {
            id: 'PRD-SD-REF',
            name: 'Sparkle Dish Refill Pouch',
            status: 'In development',
            offers: [{ name: 'Sparkle Dish 500 ml refill pouch, UK', sku: 'SKU-SD-GB-REF500' }],
          },
        ],
      },
      {
        id: 'PL-GP-SKN',
        brandId: 'BRD-002',
        name: 'Daily skincare',
        products: [
          {
            id: 'PRD-GP-CRM',
            name: 'Glow Pure Daily Cream',
            offers: [
              { name: 'Glow Pure Daily Cream 50 g, India', sku: 'SKU-GP-IN-50G' },
              { name: 'Glow Pure Daily Cream 50 g, Brazil', sku: 'SKU-GP-BR-50G' },
            ],
          },
          {
            id: 'PRD-GP-SER',
            name: 'Glow Pure Lightweight Serum',
            status: 'In development',
            offers: [{ name: 'Glow Pure Serum 30 ml airless pump, India', sku: 'SKU-GP-IN-SER30' }],
          },
          {
            id: 'PRD-GP-SPF',
            name: 'Glow Pure SPF Moisturiser',
            status: 'In development',
            offers: [{ name: 'Glow Pure SPF Moisturiser 50 ml, Brazil', sku: 'SKU-GP-BR-SPF' }],
          },
        ],
      },
      {
        id: 'PL-HT-TEA',
        brandId: 'BRD-003',
        name: 'Hot tea',
        products: [
          {
            id: 'PRD-HT-CLS',
            name: 'Hearth Tea Classic',
            offers: [{ name: 'Hearth Tea 25-count tea bag box', sku: 'SKU-HT-US-25' }],
          },
          {
            id: 'PRD-HT-CLB',
            name: 'Hearth Tea Club Pack',
            offers: [{ name: 'Hearth Tea 12-pack club', sku: 'SKU-HT-US-12C' }],
          },
          {
            id: 'PRD-HT-CB',
            name: 'Hearth Tea Cold-Brew Sachet',
            status: 'In development',
            offers: [{ name: 'Hearth Tea cold-brew sachet', sku: 'SKU-HT-US-CB' }],
          },
        ],
      },
      {
        id: 'PL-BW-LDY',
        brandId: 'BRD-004',
        name: 'Laundry liquid',
        products: [
          {
            id: 'PRD-BW-LIQ',
            name: 'Brightwash Liquid Detergent',
            offers: [
              { name: 'Brightwash 1.5 L, India', sku: 'SKU-BW-IN-1L5' },
              { name: 'Brightwash 1 L, UK', sku: 'SKU-BW-GB-1L' },
            ],
          },
          {
            id: 'PRD-BW-COL',
            name: 'Brightwash Colour Care Liquid',
            offers: [{ name: 'Brightwash 1 L colour care, UK', sku: 'SKU-BW-GB-COL' }],
          },
          {
            id: 'PRD-BW-ECO',
            name: 'Brightwash Eco Concentrate',
            status: 'In development',
            offers: [],
          },
        ],
      },
      {
        id: 'PL-SH-HAIR',
        brandId: 'BRD-005',
        name: 'Hair care',
        products: [
          {
            id: 'PRD-SH-SHP',
            name: 'Silk Hair Repair Shampoo',
            offers: [
              { name: 'Silk Hair Repair Shampoo 250 ml, India', sku: 'SKU-SH-IN-250' },
              { name: 'Silk Hair Repair Shampoo 300 ml, Brazil', sku: 'SKU-SH-BR-300' },
              { name: 'Silk Hair Repair Shampoo 12 fl oz, US', sku: 'SKU-SH-US-355' },
            ],
          },
          {
            id: 'PRD-SH-CON',
            name: 'Silk Hair Repair Conditioner',
            offers: [{ name: 'Silk Hair Repair Conditioner 250 ml, India', sku: 'SKU-SH-IN-CON' }],
          },
          {
            id: 'PRD-SH-SCP',
            name: 'Silk Hair Scalp-Care Shampoo',
            status: 'In development',
            offers: [],
          },
        ],
      },
    ],
    campaignProducts: {
      'CMP-001': 'PRD-SD-LIQ',
      'CMP-002': 'PRD-GP-SER',
      'CMP-003': 'PRD-HT-CLB',
      'CMP-004': 'PRD-BW-COL',
      'CMP-005': 'PRD-HT-CLS',
      'CMP-006': 'PRD-SH-SHP',
      'CMP-007': 'PRD-SH-SHP',
      'CMP-009': 'PRD-SD-REF',
      'CMP-010': 'PRD-GP-CRM',
      'CMP-012': 'PRD-SD-REF',
      'CMP-014': 'PRD-BW-LIQ',
      'CMP-015': 'PRD-SD-LIQ',
      'CMP-016': 'PRD-SH-SCP',
    },
    /*
     * ADT-003. Paid media is planned on its own channels: programmatic display, retail
     * media and paid social.
     * Out-of-home leads awareness and affiliate leads conversion, so the plan still
     * holds a channel above the reserve limit waiting on the CMO.
     */
    channelMix: {
      extraChannels: [
        { id: 'CHP-021', name: 'Programmatic display', kind: 'programmatic', peso: 'Paid', applies: 'both', status: 'Active' },
      ],
      stageKinds: {
        awareness: ['out-of-home', 'social', 'programmatic', 'influencer', 'press', 'podcast'],
        conversion: ['affiliate', 'retail-media', 'social', 'direct-mail', 'abm'],
      },
      mediaKinds: ['programmatic', 'retail-media', 'social'],
      /* CHAN-007. Meridian sells to consumers: its register has no account-based marketing,
         webinars or analyst relations; trade shows stay, as a trade channel. */
      dropChannels: ['CHP-007', 'CHP-008', 'CHP-010'],
      channelApplies: { 'CHP-009': 'both' },
      /*
       * WF-010 / ADT-005. Planning books more media on four campaigns than the weighted
       * plan holds on their channels, so the plan approves more there (the AdTech lines
       * take at most 80% of a channel): Multi-buy India (CMP-001) and Sparkle Dish
       * retail media (CMP-015), Glow Pure (CMP-002), and Hearth Tea (CMP-003), whose
       * booking is held by social and retail media lines approved in two more segments
       * (its first segment has no room; out-of-home stays above the reserve limit).
       */
      approvedMedia: [
        { brandId: 'BRD-001', segmentId: 'TSG-001', kind: 'programmatic', amount: 11_700 },
        { brandId: 'BRD-001', segmentId: 'TSG-001', kind: 'retail-media', amount: 12_600 },
        { brandId: 'BRD-002', segmentId: 'TSG-001', kind: 'programmatic', amount: 4_700 },
        { brandId: 'BRD-002', segmentId: 'TSG-001', kind: 'retail-media', amount: 3_900 },
        { brandId: 'BRD-003', segmentId: 'TSG-003', kind: 'social', amount: 22_000 },
        { brandId: 'BRD-003', segmentId: 'TSG-006', kind: 'retail-media', amount: 28_500 },
      ],
    },
    /* AUTO-002. Meridian's accounts are retail chains; its funnel is shoppers and loyalty members. */
    tradeAccounts: { loyaltyTiers: ['Gold', 'Silver', 'Bronze'], refillProductIds: ['PRD-SD-REF', 'PRD-HT-CLB'] },
    /**
     * STRAT-005 and XC-B2B: no CRM pipeline measures, and the two P&L measures the
     * strategies are set on. KPI-009 to KPI-012 are each strategy's gross margin or
     * trade spend, measured weekly in src/data/seed/packs/cpg/measure.ts.
     */
    kpiDictionary: {
      remove: [...PIPELINE_KPI_IDS],
      add: CPG_KPI_DEFINITIONS,
      seedMeasures: {
        'KPI-001': 'KPD-005',
        'KPI-002': 'KPD-006',
        'KPI-009': 'KPD-011',
        'KPI-010': 'KPD-012',
        'KPI-011': 'KPD-012',
        'KPI-012': 'KPD-011',
        /* SCORE-005 (decided 1 Dec): every seed KPI that reports a dictionary measure, so the
           campaign KPI picker offers those and nothing else. */
        'KPI-003': 'KPD-007',
        'KPI-004': 'KPD-008',
        'KPI-006': 'KPD-015',
        'KPI-021': 'KPD-012',
      },
      /* SCORE-007: only Sparkle Dish has a subscription offer (the refill pouch subscription,
         IDE-004 and CMP-009, KPI-003), so subscription churn is not a Silk Hair measure. */
      onlyFor: { 'KPD-007': ['BRD-001'] },
    },
  },

  /*
   * Harbourline Hospitality Group (data set, Master Data and Marketing Tool Demo). A
   * hotel's products are its rooms, packages and venues: the nine Product Development
   * products keep the data set's ids (PD-) and SKUs (SKU-), with the price list in the
   * offer name. The data set's four product lines are shared across brands; here a line
   * belongs to one brand, so "Rooms and apartments" and "Packages and add-ons" appear once
   * per brand (seven lines). Stage: Live and In redesign are Active (still sold); Pilot
   * (spa package, G4 launch 2026-12) and Concept (corporate monthly rate, G1) are In
   * development. Brand reporting currency is the group's, EUR. CMP-007, the corporate
   * monthly rate launch, is left without a link so the SC-03 gate blocks it.
   */
  hospitality: {
    brands: [
      { brandId: 'BRD-LUM', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-TDW', businessModel: 'B2C', reportingCurrency: 'EUR' },
      { brandId: 'BRD-ASR', businessModel: 'mixed', reportingCurrency: 'EUR' },
      { brandId: 'BRD-MRD', businessModel: 'B2B', reportingCurrency: 'EUR' },
    ],
    productLines: [
      {
        id: 'PL-001',
        brandId: 'BRD-LUM',
        name: 'Rooms and apartments',
        products: [
          { id: 'PD-LUM-ROOM-STD', name: 'Standard room', offers: [{ name: 'Standard room, per night (DE, EUR 129.00)', sku: 'SKU-LUM-STD' }] },
          { id: 'PD-LUM-ROOM-BIZ', name: 'Business room', offers: [{ name: 'Business room, per night (NL, EUR 149.00)', sku: 'SKU-LUM-BIZ' }] },
        ],
      },
      {
        id: 'PL-002',
        brandId: 'BRD-LUM',
        name: 'Packages and add-ons',
        products: [
          { id: 'PD-LUM-PKG-BRK', name: 'Breakfast add-on', offers: [{ name: 'Breakfast add-on, per guest per day (DE, EUR 19.50)', sku: 'SKU-LUM-BRK' }] },
        ],
      },
      {
        id: 'PL-003',
        brandId: 'BRD-TDW',
        name: 'Rooms and apartments',
        products: [
          { id: 'PD-TDW-ROOM-SEA', name: 'Sea-view room', offers: [{ name: 'Sea-view room, per night (ES, EUR 239.00)', sku: 'SKU-TDW-SEA' }] },
        ],
      },
      {
        id: 'PL-004',
        brandId: 'BRD-TDW',
        name: 'Packages and add-ons',
        products: [
          {
            id: 'PD-TDW-PKG-SPA',
            name: 'Spa package, three nights',
            status: 'In development',
            offers: [{ name: 'Spa package, three nights (ES, EUR 690.00)', sku: 'SKU-TDW-SPA' }],
          },
        ],
      },
      {
        id: 'PL-005',
        brandId: 'BRD-ASR',
        name: 'Rooms and apartments',
        products: [
          { id: 'PD-ASR-APT-1BR', name: 'One-bedroom apartment', offers: [{ name: 'One-bedroom apartment, per night (UK, GBP 165.00; EUR 191.20)', sku: 'SKU-ASR-1BR' }] },
        ],
      },
      {
        id: 'PL-006',
        brandId: 'BRD-ASR',
        name: 'Corporate rates',
        products: [
          {
            id: 'PD-ASR-CORP-RATE',
            name: 'Corporate monthly rate',
            status: 'In development',
            offers: [{ name: 'Corporate monthly rate, one-bedroom (UK, GBP 3,900.00; EUR 4,519.32)', sku: 'SKU-ASR-CORP' }],
          },
        ],
      },
      {
        id: 'PL-007',
        brandId: 'BRD-MRD',
        name: 'Meetings and events',
        products: [
          { id: 'PD-MRD-MEET-DAY', name: 'Meeting room day rate', offers: [{ name: 'Meeting room day rate (CH, CHF 1,240.00; EUR 1,295.68)', sku: 'SKU-MRD-DAY' }] },
          { id: 'PD-MRD-FB-GALA', name: 'Gala dinner, per guest', offers: [{ name: 'Gala dinner, per guest (CH, CHF 118.00; EUR 123.30)', sku: 'SKU-MRD-GALA' }] },
        ],
      },
    ],
    campaignProducts: {
      'CMP-001': 'PD-LUM-ROOM-STD',
      'CMP-003': 'PD-TDW-PKG-SPA',
      'CMP-004': 'PD-TDW-ROOM-SEA',
      'CMP-005': 'PD-MRD-MEET-DAY',
      'CMP-008': 'PD-LUM-ROOM-BIZ',
      'CMP-011': 'PD-LUM-PKG-BRK',
      'CMP-012': 'PD-LUM-ROOM-STD',
    },
  },

  /*
   * Halvern Technologies Group (data set, Master Data and Marketing Tool Demo). Product
   * lines PLN-01 to PLN-04, products PD- and SKUs SKU- keep the data set's own ids.
   * Products are released through stage gates G0 to G5: G5 (live) is Active, G0 to G4
   * are In development, and each name carries its gate. Offers carry the price list
   * (EUR list for DE, FR, NL; GBP list for the UK). CMP-001 (PD-HM-01, G4) and CMP-004
   * (PD-HC-02, G2) are left without a link, so the SC-03 gate blocks both, as the data
   * set blocks them for not being live at G5.
   */
  itservices: {
    brands: [
      { brandId: 'BRD-001', businessModel: 'B2B', reportingCurrency: 'EUR' },
      { brandId: 'BRD-002', businessModel: 'B2B', reportingCurrency: 'EUR' },
      { brandId: 'BRD-003', businessModel: 'B2B', reportingCurrency: 'EUR' },
      { brandId: 'BRD-004', businessModel: 'mixed', reportingCurrency: 'EUR' },
    ],
    productLines: [
      {
        id: 'PLN-01',
        brandId: 'BRD-001',
        name: 'Managed services',
        products: [
          {
            id: 'PD-HM-01',
            name: 'Managed Core Service (G4)',
            status: 'In development',
            offers: [{ name: 'Managed Core Service, per managed endpoint per month, EUR 18.50 / GBP 16.00', sku: 'SKU-HM-001' }],
          },
          {
            id: 'PD-HM-02',
            name: 'Managed Service Desk Premium (G3)',
            status: 'In development',
            offers: [{ name: 'Managed Service Desk Premium, per user per month, EUR 9.80 / GBP 8.50', sku: 'SKU-HM-002' }],
          },
        ],
      },
      {
        id: 'PLN-02',
        brandId: 'BRD-002',
        name: 'Cloud',
        products: [
          {
            id: 'PD-HC-01',
            name: 'Cloud Migration Assessment (G5)',
            offers: [{ name: 'Cloud Migration Assessment, fixed fee per project, EUR 42,000 / GBP 36,000', sku: 'SKU-HC-001' }],
          },
          {
            id: 'PD-HC-02',
            name: 'Cloud Platform Operations (G2)',
            status: 'In development',
            offers: [{ name: 'Cloud Platform Operations, per workload per month, EUR 310 / GBP 265', sku: 'SKU-HC-002' }],
          },
        ],
      },
      {
        id: 'PLN-03',
        brandId: 'BRD-003',
        name: 'Security',
        products: [
          {
            id: 'PD-HS-01',
            name: 'Managed Detection and Response (G5)',
            offers: [{ name: 'Managed Detection and Response, per endpoint per month, EUR 14.20 / GBP 12.30', sku: 'SKU-HS-001' }],
          },
          {
            id: 'PD-HS-02',
            name: 'Compliance Pack ISO 27001 (G4)',
            status: 'In development',
            offers: [{ name: 'Compliance Pack ISO 27001, per annual subscription, EUR 58,000 / GBP 50,000', sku: 'SKU-HS-002' }],
          },
        ],
      },
      {
        id: 'PLN-04',
        brandId: 'BRD-004',
        name: 'Home connectivity',
        products: [
          {
            id: 'PD-TM-01',
            name: 'Home Connect Plus (G5)',
            offers: [{ name: 'Home Connect Plus, per home per month, EUR 29.90 / GBP 25.00', sku: 'SKU-TM-001' }],
          },
          {
            id: 'PD-TM-02',
            name: 'Small Business Connect (G1)',
            status: 'In development',
            offers: [{ name: 'Small Business Connect, per site per month, EUR 49.00 / GBP 42.00', sku: 'SKU-TM-002' }],
          },
        ],
      },
    ],
    campaignProducts: {
      'CMP-002': 'PD-HS-01',
      'CMP-003': 'PD-TM-01',
      'CMP-005': 'PD-TM-01',
      'CMP-007': 'PD-HC-01',
      'CMP-009': 'PD-HC-01',
      'CMP-012': 'PD-TM-01',
    },
  },

};
