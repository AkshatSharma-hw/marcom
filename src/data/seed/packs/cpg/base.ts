/**
 * CPG pack, part 1: the clock, the keys, the organisation, its people and its rulebook.
 *
 * See `../cpg.ts` for the rules the whole pack holds itself to.
 */

import type {
  Agency,
  Brand,
  BusinessUnit,
  GlossaryTerm,
  Jurisdiction,
  LegalClause,
  Organization,
  Policy,
  Region,
  Stakeholder,
} from '../../../types';
import { DEMO_PACKS, PACK_CLOCKS } from '@/lib/demoPack';
import { CHANNEL_IDS, sharedChannelConstraints, sharedChannels } from '../_shared';

/* ------------------------------------------------------------------ */
/* Clock                                                               */
/* ------------------------------------------------------------------ */

/**
 * The data set's as-of date, 31 October 2026. Dates the data set states are written as
 * they are; every date this pack invents is an offset from here, so it sits the same
 * distance from the as-of date the data set describes.
 */
export const CPG_CLOCK: string = PACK_CLOCKS.cpg;

const CLOCK_MS = Date.parse(`${CPG_CLOCK}T00:00:00Z`);
const DAY_MS = 86_400_000;

/** ISO date `offset` days from the as-of date. */
export function d(offset: number): string {
  return new Date(CLOCK_MS + offset * DAY_MS).toISOString().slice(0, 10);
}

/** ISO timestamp `offset` days from the as-of date, at `hhmm` UTC. */
export function at(offset: number, hhmm = '09:00'): string {
  return `${d(offset)}T${hhmm}:00Z`;
}

/** An ISO timestamp on a date the data set states. */
export function on(date: string, hhmm = '09:00'): string {
  return `${date}T${hhmm}:00Z`;
}

/* ------------------------------------------------------------------ */
/* Money                                                               */
/* ------------------------------------------------------------------ */

/**
 * The app reads money in USD; the data set reports in EUR. Its Marketing Tool Demo tab
 * asks for USD equivalents at the Finance tab's rates, so every amount this pack takes
 * from the data set is converted at the October 2026 rate, 1.0710 USD per EUR.
 */
export const USD_PER_EUR_OCT_2026 = DEMO_PACKS.cpg.money.usdPerUnit.EUR;

/** USD for an amount the data set gives in EUR thousands. */
export function usdFromEurK(eurK: number): number {
  return Math.round(eurK * 1000 * USD_PER_EUR_OCT_2026);
}

/* ------------------------------------------------------------------ */
/* Keys: the app's ids against the data set's                          */
/* ------------------------------------------------------------------ */

/** App brand id to the data set's brand id (Master Data). */
export const DATASET_BRAND_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'BRD-001': 'SD-001',
  'BRD-002': 'GP-001',
  'BRD-003': 'HT-001',
  'BRD-004': 'BW-001',
  'BRD-005': 'SH-001',
});

/** App region id to the data set's market code (Master Data). */
export const DATASET_MARKET_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'REG-IN': 'IN',
  'REG-GB': 'GB',
  'REG-US': 'US',
  'REG-BR': 'BR',
});

/** App persona id to the data set's persona id (Marketing Tool Demo). */
export const DATASET_PERSONA_KEYS: Readonly<Record<string, string>> = Object.freeze({
  'PER-001': 'PS-001',
  'PER-002': 'PS-002',
  'PER-003': 'PS-003',
  'PER-004': 'PS-004',
  'PER-005': 'PS-005',
  'PER-006': 'PS-006',
  'PER-007': 'PS-007',
  'PER-008': 'PS-008',
});

export const SD = 'BRD-001';
export const GP = 'BRD-002';
export const HT = 'BRD-003';
export const BW = 'BRD-004';
export const SH = 'BRD-005';
export const ALL_BRANDS = [SD, GP, HT, BW, SH];

export const IN = 'REG-IN';
export const GB = 'REG-GB';
export const US = 'REG-US';
export const BR = 'REG-BR';
export const ALL_MARKETS = [IN, GB, US, BR];

/* ------------------------------------------------------------------ */
/* 1. Organisation, business units, brands, markets                    */
/* ------------------------------------------------------------------ */

export const organization: Organization = {
  id: 'ORG-001',
  name: 'Meridian Consumer Group',
  createdAt: at(-1400, '09:00'),
  updatedAt: at(-30, '10:00'),
};

/** The three business groups, keyed as Master Data keys them. */
export const businessUnits: BusinessUnit[] = [
  { id: 'BU-HC', name: 'Home Care', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-30, '10:00') },
  { id: 'BU-BPC', name: 'Beauty & Personal Care', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-30, '10:00') },
  { id: 'BU-FR', name: 'Foods & Refreshment', organizationId: 'ORG-001', createdAt: at(-1400, '09:15'), updatedAt: at(-30, '10:00') },
];

/**
 * The five demo-scope brands, in Master Data order. Category, tier, scope, business model
 * and markets are the data set's; voice, palette and the visual rules are written for this
 * pack, because the data set carries no brand book. No brand is a sub-brand of another.
 */
export const brands: Brand[] = [
  {
    id: SD,
    name: 'Sparkle Dish',
    organizationId: 'ORG-001',
    tone: 'Cheerful and practical. Dishwash, Mass tier, sold globally to households and through retailer trade accounts. Talks about the sink after dinner, not about chemistry.',
    guardrailPolicyIds: ['POL-001', 'POL-003', 'POL-004', 'POL-007', 'POL-009'],
    logoDescription: 'Rounded lower-case wordmark "sparkle dish" with a single bubble sitting on the dot of the "i".',
    colorPalette: [
      { name: 'Lemon Fresh', value: '#f4c400', cmyk: '0 / 15 / 100 / 0', pantone: 'PANTONE 7406 C' },
      { name: 'Rinse Blue', value: '#1e6fd9', cmyk: '86 / 50 / 0 / 0', pantone: 'PANTONE 2387 C' },
      { name: 'Suds White', value: '#ffffff', cmyk: '0 / 0 / 0 / 0' },
    ],
    typography: 'A rounded geometric sans for headlines; a plain humanist sans for pack copy and terms.',
    imageryGuidelines: 'Real kitchens mid-wash, plates stacked, hands in frame. No sparkle effects added in post, no glossy studio sinks.',
    clearSpaceRule: 'Clear space equals the bubble diameter on all sides.',
    minSizeRule: 'Digital: 28px height. Pack and print: 12mm.',
    createdAt: at(-1400, '09:30'),
    updatedAt: at(-26, '11:00'),
  },
  {
    id: GP,
    name: 'Glow Pure',
    organizationId: 'ORG-001',
    tone: 'Calm, expert and exact. Premium Skin Care, sold regionally in India and Brazil. Every benefit is a tested result with the test named; nothing is promised about how skin will feel next month.',
    guardrailPolicyIds: ['POL-001', 'POL-005', 'POL-009', 'POL-011'],
    logoDescription: 'Light serif wordmark "Glow Pure" with a thin arc over the "o" suggesting a rising sun.',
    colorPalette: [
      { name: 'Dawn Rose', value: '#e8b4a8', cmyk: '0 / 30 / 25 / 5', pantone: 'PANTONE 7598 C' },
      { name: 'Clay', value: '#8a5a44', cmyk: '20 / 60 / 70 / 30', pantone: 'PANTONE 7568 C' },
      { name: 'Porcelain', value: '#faf6f2', cmyk: '1 / 3 / 4 / 0' },
    ],
    typography: 'A light didone serif for headlines; a neutral sans for ingredient lists and claims panels.',
    imageryGuidelines: 'Unretouched skin in daylight, product shown at its real size. No before-and-after pairs unless the claim behind them is substantiated.',
    clearSpaceRule: 'Clear space equals the height of the arc on all sides.',
    minSizeRule: 'Digital: 24px height. Jar lid: 10mm.',
    createdAt: at(-1100, '09:30'),
    updatedAt: at(-10, '15:00'),
  },
  {
    id: HT,
    name: 'Hearth Tea',
    organizationId: 'ORG-001',
    tone: 'Warm and plain-spoken. Hot Tea, Mid tier, sold in the United States, mostly through the club channel. Says what is in the box and what is not, and never more than the label says.',
    guardrailPolicyIds: ['POL-001', 'POL-002', 'POL-003', 'POL-008'],
    logoDescription: 'Hand-drawn wordmark "Hearth Tea" set above a small kettle line drawing.',
    colorPalette: [
      { name: 'Ember', value: '#b5482c', cmyk: '15 / 80 / 90 / 5', pantone: 'PANTONE 7599 C' },
      { name: 'Oat', value: '#efe3cf', cmyk: '4 / 9 / 20 / 0', pantone: 'PANTONE 7527 C' },
      { name: 'Steep Brown', value: '#4a3426', cmyk: '40 / 65 / 75 / 55', pantone: 'PANTONE 4625 C' },
    ],
    typography: 'A friendly slab serif for headlines; a clear sans for the nutrition panel and claims.',
    imageryGuidelines: 'Mugs on real tables, steam caught in available light. The box is always shown with its front panel legible, so the claim in the picture is the claim on the label.',
    clearSpaceRule: 'Clear space equals the height of the kettle drawing.',
    minSizeRule: 'Digital: 32px height. Box front: 15mm.',
    createdAt: at(-1250, '09:30'),
    updatedAt: at(-4, '16:20'),
  },
  {
    id: BW,
    name: 'Brightwash',
    organizationId: 'ORG-001',
    tone: 'Confident and value-minded. Laundry, Mass tier, sold in India and the United Kingdom. Talks price per wash and colour kept, and proves both.',
    guardrailPolicyIds: ['POL-001', 'POL-004', 'POL-007'],
    logoDescription: 'Bold italic wordmark "Brightwash" with a swoosh under the "w".',
    colorPalette: [
      { name: 'Bright Teal', value: '#00a3a1', cmyk: '80 / 0 / 40 / 0', pantone: 'PANTONE 3272 C' },
      { name: 'Colour Care Violet', value: '#6b3fa0', cmyk: '65 / 85 / 0 / 0', pantone: 'PANTONE 2602 C' },
      { name: 'Linen', value: '#f7f7f2', cmyk: '2 / 1 / 4 / 0' },
    ],
    typography: 'A condensed bold sans for price and pack-size callouts; a regular sans for dosing instructions.',
    imageryGuidelines: 'Everyday washing loads and family clothes. Colour comparisons only from the stated wash test, never from adjusted photography.',
    clearSpaceRule: 'Clear space equals the height of the "B" on all sides.',
    minSizeRule: 'Digital: 28px height. Bottle: 14mm.',
    createdAt: at(-1300, '09:30'),
    updatedAt: at(-38, '10:10'),
  },
  {
    id: SH,
    name: 'Silk Hair',
    organizationId: 'ORG-001',
    tone: 'Polished and reassuring. Hair Care, Mid tier, sold globally in India, Brazil and the United States. Speaks like a good stylist: specific about the routine, honest about results.',
    guardrailPolicyIds: ['POL-001', 'POL-005', 'POL-007', 'POL-008', 'POL-011'],
    logoDescription: 'Script wordmark "Silk Hair" with a single flowing underline.',
    colorPalette: [
      { name: 'Silk Plum', value: '#5c2a52', cmyk: '50 / 90 / 30 / 30', pantone: 'PANTONE 7650 C' },
      { name: 'Champagne', value: '#e9d8b4', cmyk: '5 / 12 / 30 / 0', pantone: 'PANTONE 7500 C' },
      { name: 'Ink', value: '#1d1b20', cmyk: '70 / 70 / 60 / 80' },
    ],
    typography: 'A high-contrast script for the wordmark only; a modern sans for everything else.',
    imageryGuidelines: 'Real hair, natural movement, salon and bathroom settings. Shine and repair results only where the routine shown is the routine used.',
    clearSpaceRule: 'Clear space equals the cap height of the "S" on all sides.',
    minSizeRule: 'Digital: 30px height. Bottle: 14mm.',
    createdAt: at(-1350, '09:30'),
    updatedAt: at(-12, '09:40'),
  },
];

/**
 * The four demo-scope markets, as Master Data keys them. The data set places each in a
 * wider region (South Asia, Europe, North America, Latin America); the scope switcher
 * works market by market, which is how every other tab of the data set reports.
 */
export const regions: Region[] = [
  { id: IN, name: 'India', code: 'IN', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
  { id: GB, name: 'United Kingdom', code: 'GB', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
  { id: US, name: 'United States', code: 'US', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
  { id: BR, name: 'Brazil', code: 'BR', createdAt: at(-1400, '09:45'), updatedAt: at(-1400, '09:45') },
];

/* ------------------------------------------------------------------ */
/* 2. People                                                           */
/* ------------------------------------------------------------------ */

const DOMAIN = 'meridian-consumer.example';

function person(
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
  domain = DOMAIN,
): Stakeholder {
  return {
    id,
    name,
    role,
    businessUnitId,
    regionId,
    brandIds,
    email: `${mailbox}@${domain}`,
    avatar,
    ...(agencyId ? { agencyId } : {}),
    createdAt: at(created, '08:00'),
    updatedAt: at(updated, '09:00'),
  };
}

/**
 * One person per role, as every pack seeds. The data set holds employees as IDs only and
 * names nobody, so people here carry role-based names rather than invented personal ones.
 * The Brand Manager role is the group's head of brand and holds every brand; the data
 * set's two brand managers (Silk Hair, Brightwash) are one-brand people, and the access
 * overlay seats them.
 *
 * The data set has three business units and no corporate one. Enterprise functions
 * (Enterprise Marketing, Legal, R&D cost centres) sit outside the business units there;
 * here each enterprise role is filed under the business unit it mostly works with.
 */
export const stakeholders: Stakeholder[] = [
  person('STK-001', 'Chief Marketing Officer, Meridian', 'CMO', 'BU-HC', GB, ALL_BRANDS, 'cmo', 'CM', -1300, -2),
  person('STK-002', 'Content Lead, Enterprise Marketing', 'Content Manager', 'BU-BPC', IN, [SD, GP, BW, SH], 'content.lead', 'CL', -1200, -1),
  person('STK-003', 'Claims Counsel, Enterprise Legal', 'Legal/Compliance Reviewer', 'BU-FR', US, ALL_BRANDS, 'claims.counsel', 'CC', -1200, -1),
  person('STK-004', 'Corporate Communications Lead, Meridian', 'Corporate Comms Manager', 'BU-FR', GB, ALL_BRANDS, 'corporate.communications', 'CO', -1200, 0),
  person('STK-005', 'Chief Executive, Meridian Consumer Group', 'Executive', 'BU-HC', GB, ALL_BRANDS, 'chief.executive', 'CE', -1300, -9),
  person('STK-006', 'Head of Brand, Meridian', 'Brand Manager', 'BU-BPC', IN, ALL_BRANDS, 'head.of.brand', 'HB', -1200, -3),
  person('STK-007', 'Campaign Manager, Meridian Marketing', 'Campaign Manager', 'BU-HC', IN, ALL_BRANDS, 'campaign.manager', 'CA', -1100, -1),
  person('STK-008', 'PR Manager, United States', 'PR Manager', 'BU-FR', US, [HT, SH], 'pr.us', 'PR', -900, 0),
  person('STK-009', 'Internal Communications Manager, Meridian', 'Internal Comms Manager', 'BU-BPC', IN, ALL_BRANDS, 'internal.communications', 'IC', -1000, -5),
  person('STK-010', 'Account Director, Saltmarsh Creative', 'Agency User', 'BU-HC', GB, [SD, BW], 'account.director', 'AD', -600, -12, 'AGY-001', 'saltmarshcreative.example'),
  person('STK-011', 'Marketing Technology Admin, Meridian', 'Platform Admin', 'BU-BPC', IN, ALL_BRANDS, 'martech.admin', 'MA', -1300, -20),
];

/** Both agencies are invented for this pack; the data set names none. */
export const agencies: Agency[] = [
  {
    id: 'AGY-001',
    name: 'Saltmarsh Creative',
    capabilities: ['creative', 'retail-activation', 'social'],
    regionIds: [GB, IN],
    createdAt: at(-620, '09:00'),
    updatedAt: at(-40, '11:00'),
  },
  {
    id: 'AGY-002',
    name: 'Rio Verde Comunicação',
    capabilities: ['portuguese-localisation', 'media-relations', 'events'],
    regionIds: [BR],
    createdAt: at(-420, '09:00'),
    updatedAt: at(-18, '13:40'),
  },
];

/* ------------------------------------------------------------------ */
/* 3. Channels                                                         */
/* ------------------------------------------------------------------ */

/**
 * The six shared channels, named for the Marketing Tool Demo channels they carry. The
 * data set lists fourteen channels; the other eight (retail media, sampling, affiliate,
 * podcast, out-of-home, direct mail, loyalty SMS, creator partnerships) have no shared
 * channel kind and are kept in the Company data page's Marketing Tool Demo tab.
 */
const CHANNEL_NAMES: Readonly<Record<string, string>> = {
  [CHANNEL_IDS.email]: 'Lifecycle email',
  [CHANNEL_IDS.social]: 'Paid and organic social',
  [CHANNEL_IDS.web]: 'Brand website',
  [CHANNEL_IDS.press]: 'Press relations',
  [CHANNEL_IDS.intranet]: 'Employee intranet',
  [CHANNEL_IDS.event]: 'In-store and trade events',
};

export const channels = sharedChannels(
  {
    [CHANNEL_IDS.email]: 'STK-002',
    [CHANNEL_IDS.social]: 'STK-007',
    [CHANNEL_IDS.web]: 'STK-002',
    [CHANNEL_IDS.press]: 'STK-004',
    [CHANNEL_IDS.intranet]: 'STK-009',
    [CHANNEL_IDS.event]: 'STK-007',
  },
  ALL_MARKETS,
).map((channel) => ({ ...channel, name: CHANNEL_NAMES[channel.id] ?? channel.name }));

export const channelConstraints = [...sharedChannelConstraints];

/* ------------------------------------------------------------------ */
/* 4. Policies                                                         */
/* ------------------------------------------------------------------ */

function policy(
  id: string,
  name: string,
  policyKind: Policy['policyKind'],
  enforcement: Policy['enforcement'],
  ruleText: string,
  created: number,
  updated: number,
): Policy {
  return { id, name, policyKind, ruleText, enforcement, createdAt: at(created, '09:00'), updatedAt: at(updated, '11:00') };
}

/**
 * The rulebook. Each rule is written against something the data set records: the claims
 * register (R&D and Legal), the price list (Sales), the trademark register (Legal), the
 * consent regime notes (Marketing Tool Demo).
 */
export const policies: Policy[] = [
  policy('POL-001', 'Product claims need a substantiated, legally approved record', 'legal', 'block',
    'A product claim ships only where the claims register holds it as Substantiated, Legal has approved it for pack, and it is inside its valid-until date, for the brand and the market the copy runs in. A claim still pending its evidence (for example a study report not yet due) does not appear in any copy, draft headlines included, until both records change.',
    -700, -30),
  policy('POL-002', 'Sugar and nutrition claims (United States)', 'regulatory', 'block',
    '"Zero added sugar" and every other nutrition claim must match the label word for word and must carry the state-by-state labelling review the claim approval requires. When consumers report that the label does not match the product, every send that leads with the claim is held until Legal clears it again; the hold names the complaint, not a preference.',
    -600, -4),
  policy('POL-003', 'Promotion mechanics and price claims', 'legal', 'block',
    'A promotion states its mechanic, the retailer, and the start and end dates in the same field of view as the offer. A price in copy must match the 2026 price list in local currency for that SKU and market; a price the list marks as illustrative, or a SKU with no price yet, is never published.',
    -700, -60),
  policy('POL-004', 'Environmental and packaging claims', 'regulatory', 'block',
    'Claims such as "less packaging", "concentrated" or "plant-based" need the study or certificate behind them on file before they appear, and must say what is compared with what. In the United Kingdom they are read against the green claims guidance; a planned study is not evidence.',
    -650, -45),
  { ...policy('POL-005', 'Cosmetic claims: skin and hair', 'regulatory', 'block',
    'Claims such as "dermatologist tested" or "scalp-safe" may appear only once the clinical or panel study is complete, reported and substantiated in the claims register. Cosmetic copy never makes a medical claim: it may describe how a product looks and feels, not that it treats a condition.',
    -650, -10), brandIds: [GP, SH] },
  policy('POL-006', 'Consent by market', 'legal', 'block',
    'Outbound sends resolve consent at send time under the regime of the market the person is in: the India DPDP Act 2023, UK GDPR and PECR, US state privacy laws, or LGPD in Brazil. Every one of these regimes still needs legal review, so no new market list goes live without Legal\'s sign-off.',
    -700, -21),
  policy('POL-007', 'Trademark marks by market', 'legal', 'block',
    'Use ® only where the trademark register shows the mark registered in that market, and ™ elsewhere. Where an application is still under examination, or a clearance review is open, the brand name appears without a registered mark and no new sub-brand name is introduced.',
    -700, -18),
  policy('POL-008', 'Creator and gifted-product disclosure', 'regulatory', 'block',
    'Creator and partner content discloses the commercial relationship at the start, in the language of the post, in every market. Gift-with-purchase and gifted product count as a relationship.',
    -600, -50),
  policy('POL-009', 'Accessibility: alt text, captions and legibility', 'accessibility', 'warn',
    'Every meaningful image carries alt text describing what it shows; every video carries captions. Pack shots in digital copy keep the front panel legible, so the claim on screen can be read as it is printed.',
    -700, -100),
  policy('POL-010', 'Brand voice: no superlatives without a test', 'brand', 'warn',
    'Superlatives ("best", "most", "number one") appear only with the test, the date and the market they were measured in. Otherwise the copy describes what the product does.',
    -700, -90),
  policy('POL-011', 'Portuguese-language obligations (Brazil)', 'regulatory', 'block',
    'Consumer-facing copy in Brazil is written in Portuguese, with product information, offer terms and any claim in Portuguese on the same surface. An English line on a Brazilian surface is a defect, not a style choice.',
    -420, -15),
  /* GOV-004: a brand rule marketing may waive (GR-07 blocks waivers of legal and regulatory
     rules only), so a waiver on a Sparkle Dish campaign reaches the Head of Brand. */
  { ...policy('POL-012', 'Sparkle Dish pack and logo on promotional material', 'brand', 'block',
    'Promotional material shows a current Sparkle Dish pack (750 ml, 500 ml or the refill pouch) and the logo from the brand centre at its minimum size or larger. A retired pack or a redrawn logo needs the Head of Brand\'s waiver before it runs.',
    -300, -12), brandIds: [SD] },
];

/* ------------------------------------------------------------------ */
/* 5. Jurisdictions, legal clauses, glossary                           */
/* ------------------------------------------------------------------ */

/** The four markets' regimes as the Marketing Tool Demo tab notes them, plus a group floor. */
export const jurisdictions: Jurisdiction[] = [
  {
    id: 'JUR-001',
    code: 'GLOBAL',
    name: 'Group baseline',
    regionIds: [...ALL_MARKETS],
    notes: 'The floor every market meets: claims only from the substantiated register, promotions with their dates and mechanic, prices from the price list. Nothing here is optional anywhere.',
    createdAt: at(-700, '09:00'),
    updatedAt: at(-30, '09:00'),
  },
  {
    id: 'JUR-002',
    code: 'IN',
    name: 'India',
    regionIds: [IN],
    notes: 'Consent regime: India DPDP Act 2023; legal review required. Cosmetic claims are read strictly, and price copy states the maximum retail price.',
    createdAt: at(-700, '09:05'),
    updatedAt: at(-30, '09:05'),
  },
  {
    id: 'JUR-003',
    code: 'UK',
    name: 'United Kingdom',
    regionIds: [GB],
    notes: 'Consent regime: UK GDPR and PECR; legal review required. Environmental and packaging claims are read against the green claims guidance.',
    createdAt: at(-700, '09:10'),
    updatedAt: at(-30, '09:10'),
  },
  {
    id: 'JUR-004',
    code: 'US',
    name: 'United States',
    regionIds: [US],
    notes: 'Consent regime: US state privacy laws; legal review required. Nutrition claims need the state-by-state labelling review before launch.',
    createdAt: at(-700, '09:15'),
    updatedAt: at(-4, '09:15'),
  },
  {
    id: 'JUR-005',
    code: 'BR',
    name: 'Brazil',
    regionIds: [BR],
    notes: 'Consent regime: LGPD; legal review required. Consumer information and offer terms are given in Portuguese.',
    createdAt: at(-420, '09:20'),
    updatedAt: at(-15, '09:20'),
  },
];

function clause(
  id: string,
  kind: LegalClause['kind'],
  jurisdictionId: string,
  locale: string,
  channelKinds: LegalClause['channelKinds'],
  text: string,
  version: number,
  effectiveOffset: number,
  extra: Partial<Pick<LegalClause, 'productCategory' | 'supersedesId'>> = {},
): LegalClause {
  return {
    id,
    kind,
    jurisdictionId,
    locale,
    channelKinds,
    text,
    version,
    effectiveFrom: d(effectiveOffset),
    ...extra,
    createdAt: at(effectiveOffset, '09:00'),
    updatedAt: at(effectiveOffset, '09:00'),
  };
}

/** Superseded, never edited: LGL-004 replaces LGL-003, LGL-012 replaces LGL-011. */
export const legalClauses: LegalClause[] = [
  clause('LGL-001', 'disclaimer', 'JUR-001', 'en-GB', ['web', 'email', 'social'],
    'Offer available at participating retailers while stocks last, between the dates shown. Mechanic and terms as stated on pack.', 2, -300),
  clause('LGL-002', 'trademark', 'JUR-001', 'en-GB', ['web', 'press', 'email'],
    'Sparkle Dish, Glow Pure, Hearth Tea, Brightwash and Silk Hair are trade marks of Meridian Consumer Group.', 1, -500),
  clause('LGL-003', 'regulatory', 'JUR-004', 'en-US', ['web', 'email', 'social'],
    'Zero added sugar. Not a low-calorie food.', 1, -260, { productCategory: 'Hot Tea' }),
  clause('LGL-004', 'regulatory', 'JUR-004', 'en-US', ['web', 'email', 'social'],
    'Zero added sugar. Not a low-calorie food. See the nutrition panel for sugar content.', 2, -60, { productCategory: 'Hot Tea', supersedesId: 'LGL-003' }),
  clause('LGL-005', 'disclaimer', 'JUR-004', 'en-US', ['web', 'email', 'social'],
    'Offer valid at participating club locations for members only, while supplies last. Limit and terms as posted in club.', 1, -200),
  clause('LGL-006', 'regulatory', 'JUR-002', 'en-IN', ['web', 'social', 'email'],
    'MRP inclusive of all taxes. Offer valid at participating stores till stocks last.', 1, -240),
  clause('LGL-007', 'regulatory', 'JUR-002', 'en-IN', ['web', 'social'],
    'For external use only. Results may vary. Patch test before first use.', 1, -220, { productCategory: 'Premium Skin Care' }),
  clause('LGL-008', 'disclaimer', 'JUR-003', 'en-GB', ['web', 'email', 'social'],
    'Price-off and multi-pack offers apply at participating stores on the dates shown. Subject to availability.', 1, -180),
  clause('LGL-009', 'regulatory', 'JUR-003', 'en-GB', ['web', 'social', 'press'],
    'Plant-based surfactants: supplier certificate and analytical test on file, valid to 30 June 2027.', 1, -280, { productCategory: 'Dishwash' }),
  clause('LGL-010', 'regulatory', 'JUR-005', 'pt-BR', ['web', 'social', 'email'],
    'Promoção válida nas lojas participantes enquanto durarem os estoques, no período indicado. Consulte o regulamento.', 1, -120),
  clause('LGL-011', 'regulatory', 'JUR-005', 'pt-BR', ['web', 'social'],
    'Uso externo. Os resultados podem variar.', 1, -200, { productCategory: 'Premium Skin Care' }),
  clause('LGL-012', 'regulatory', 'JUR-005', 'pt-BR', ['web', 'social'],
    'Uso externo. Os resultados podem variar. Em caso de irritação, suspenda o uso.', 2, -40, { productCategory: 'Premium Skin Care', supersedesId: 'LGL-011' }),
  clause('LGL-013', 'trademark', 'JUR-005', 'pt-BR', ['web', 'press'],
    'Silk Hair e Glow Pure são marcas da Meridian Consumer Group.', 1, -150),
  clause('LGL-014', 'disclaimer', 'JUR-001', 'en-US', ['social'],
    'Paid partnership. Product provided by the brand.', 1, -160),
];

function term(id: string, termText: string, approved: string, avoid: string[], locale: string, created: number, brandId?: string): GlossaryTerm {
  return { id, term: termText, approved, avoid, locale, createdAt: at(created, '09:00'), updatedAt: at(created, '09:00'), ...(brandId ? { brandId } : {}) };
}

export const glossaryTerms: GlossaryTerm[] = [
  term('GLS-001', 'Sparkle Dish', 'Sparkle Dish', ['SparkleDish', 'Sparkle-Dish'], 'en-GB', -500),
  term('GLS-002', 'Brightwash', 'Brightwash', ['Bright Wash', 'BrightWash'], 'en-GB', -500),
  term('GLS-003', 'zero added sugar', 'zero added sugar', ['sugar-free', 'no sugar', 'sugarless'], 'en-US', -260),
  term('GLS-004', 'club pack', 'club pack', ['bulk box', 'mega pack'], 'en-US', -300),
  /* Glow Pure's pending claim CL-2026-012 (POL-005). Its brand is named so no other brand inherits it. */
  term('GLS-005', 'dermatologist tested', 'dermatologist tested (only once CL-2026-012 is substantiated)', ['dermatologist approved', 'clinically proven', 'recommended by dermatologists'], 'en-IN', -220, 'BRD-002'),
  term('GLS-006', 'plant-based surfactants', 'plant-based surfactants', ['natural formula', 'chemical-free', 'eco-friendly'], 'en-GB', -280),
  term('GLS-007', 'refill pouch', 'refill pouch', ['zero-waste pouch', 'plastic-free refill'], 'en-GB', -200),
  term('GLS-008', 'colour care', 'colour care', ['color care (in UK copy)', 'colour-proof'], 'en-GB', -400),
  term('GLS-009', 'concentrated formula', 'concentrated formula', ['eco concentrate (until the study is complete)', 'less packaging (until the study is complete)'], 'en-GB', -60),
  term('GLS-010', 'multi-buy', 'multi-buy', ['free', 'giveaway'], 'en-IN', -240),
  term('GLS-011', 'reparação', 'reparação', ['conserto', 'tratamento médico'], 'pt-BR', -150),
  term('GLS-012', 'brinde na compra', 'brinde na compra', ['grátis', 'de graça'], 'pt-BR', -120),
  term('GLS-013', 'creme diário', 'creme diário', ['creme milagroso', 'creme anti-idade garantido'], 'pt-BR', -200),
  /* Silk Hair's claim CL-2026-014, not yet submitted (POL-005). */
  term('GLS-014', 'scalp-safe', 'scalp-safe (only once CL-2026-014 is substantiated)', ['dermatologist safe', 'medicated'], 'en-IN', -30, 'BRD-005'),
];
