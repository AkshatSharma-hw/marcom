/**
 * ARCH-002, ARCH-003, ARCH-004 (Meridian). A consumer-goods house of brands: five product
 * brands, each endorsed by the corporate brand, Meridian Consumer Group, and grouped in one
 * portfolio per business unit. Each brand card carries its own job, target segment, target
 * personas and owner, read from the data set's segments and personas (Assumption: the fix
 * list's segment names are matched to the data set's nearest segment, so no new segment is
 * invented).
 */

import { BW, GP, HT, SD, SH } from './base';

/** The rule every card carries; it names the corporate brand, so the map draws the line. */
export const CORPORATE_ENDORSEMENT = 'Endorsed by Meridian Consumer Group on pack backs and formal communications.';

export interface AuthoredBrandCard {
  job: string;
  /** The start of the target segment's name in the data set. */
  segment: string;
  /** Persona names, as the data set spells them. */
  personas: readonly string[];
  /** Owner stakeholder id: the brand's own Brand Manager, else the Head of Brand. */
  owner: string;
}

export const BRAND_CARDS: Readonly<Record<string, AuthoredBrandCard>> = {
  [SD]: {
    job: 'Make Sparkle Dish the first pick for busy family dishwashing in the UK and India.',
    segment: 'Time-pressed household cooks',
    personas: ['Time-pressed household cook', 'Refill subscriber'],
    owner: 'STK-G09',
  },
  [GP]: {
    job: 'Win premium skincare buyers aged 25 to 40 in India and Brazil.',
    segment: 'Daily skincare routine builders',
    personas: ['Premium skincare enthusiast', 'Daily skincare routine builder'],
    owner: 'STK-006',
  },
  [HT]: {
    job: 'Keep Hearth Tea the trusted daily tea for health-aware US club shoppers.',
    segment: 'Ingredient-conscious shoppers',
    personas: ['Ingredient-conscious shopper', 'Household purchaser'],
    owner: 'STK-006',
  },
  [BW]: {
    job: 'Give value laundry shoppers in the UK and India a clean they can count on.',
    segment: 'Value-seeking laundry shoppers',
    personas: ['Value-seeking laundry shopper'],
    owner: 'STK-006',
  },
  [SH]: {
    job: 'Bring salon-quality hair care home for shoppers in India and Brazil.',
    segment: 'Salon-quality hair shoppers',
    personas: ['Salon-quality hair shopper'],
    owner: 'STK-G08',
  },
};

/** Target segments a brand card points at: each is a target. */
export const SEGMENT_BRAND: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(BRAND_CARDS).map(([brandId, card]) => [card.segment, brandId]),
);

/**
 * CRE-015 (as CHAN-011 assigns them). Each consumer segment belongs to the brand of its
 * personas, by the start of its name. A brief, test or positioning picks only its brand's
 * segments. Who funds a channel line against a segment is left as seeded (CHAN-011, keep).
 */
export const SEGMENT_OWNERS: Readonly<Record<string, readonly string[]>> = {
  'Time-pressed household cooks': [SD],
  'Refill pouch pre-pilot list': [SD],
  'Household purchasers': [SD, HT],
  'Ingredient-conscious shoppers': [HT],
  'Daily skincare routine builders': [GP],
  'Premium skincare enthusiasts': [GP],
  'Value-seeking laundry shoppers': [BW],
  'Salon-quality hair shoppers': [SH],
};

/** One portfolio per business unit, each a hybrid of product brands under the corporate name. */
export const PORTFOLIOS: readonly { id: string; name: string; brandIds: string[] }[] = [
  { id: 'PFM-HC', name: 'Home Care', brandIds: [SD, BW] },
  { id: 'PFM-BPC', name: 'Beauty & Personal Care', brandIds: [GP, SH] },
  { id: 'PFM-FR', name: 'Foods & Refreshment', brandIds: [HT] },
];

/** The newest brand, which the open version brings in. It is not in the published one. */
export const NEWEST_BRAND = SH;

/** STP-001. Consumer segment types, by the start of the segment's name. */
export const SEGMENT_TYPES: Readonly<Record<string, 'Demographic' | 'Lifestyle' | 'Behavioural' | 'Need-state'>> = {
  'Time-pressed household cooks': 'Lifestyle',
  'Ingredient-conscious shoppers': 'Need-state',
  'Daily skincare routine builders': 'Behavioural',
  'Household purchasers': 'Demographic',
  'Refill pouch pre-pilot list': 'Behavioural',
  'Premium skincare enthusiasts': 'Lifestyle',
  'Value-seeking laundry shoppers': 'Need-state',
  'Salon-quality hair shoppers': 'Need-state',
};
