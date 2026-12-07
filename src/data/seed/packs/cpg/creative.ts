/**
 * CRE-005. Meridian's briefs and concepts in consumer terms. The creative seed is built
 * from the campaign briefs for every company; these texts replace the generated ones
 * where the generic wording reads as software sales.
 *
 * Plain data, so the builder in src/data/enterprise/creative.ts imports no pack module
 * logic. The store name is the seeded account's ("Bazaar Square").
 */

export interface CreativeBriefText {
  side?: 'B2B' | 'B2C';
  audience?: string;
  callToAction?: string;
}

export interface CreativeConceptText {
  headline: string;
  rationale: string;
}

export const creativeBriefTexts: Readonly<Record<string, CreativeBriefText>> = {
  'BRF-001': {
    side: 'B2C',
    audience: 'Time-pressed household cooks, India',
    callToAction: 'Pick up the two-pack at Bazaar Square',
  },
  'BRF-008': { audience: 'Household purchasers, UK' },
};

export const creativeConceptTexts: Readonly<Record<string, CreativeConceptText>> = {
  'CON-001': {
    headline: 'Sparkle Dish Liquid: two for less this festive season',
    rationale: 'Leads with the multi-buy saving, the reason shoppers pick up a second bottle. Call to action: grab the two-for-less offer.',
  },
  'CON-002': {
    headline: 'Sparkle Dish Liquid: one squeeze, a sink full of plates',
    rationale: 'Shows how far one bottle goes, so the price per wash feels small.',
  },
  'CON-003': {
    headline: 'Sparkle Dish Liquid: tough on grease, kind to hands',
    rationale: 'Pairs the cleaning promise with the gentleness families ask about.',
  },
  'CON-004': {
    headline: 'Sparkle Dish Liquid: the festive dinner, done in one sink',
    rationale: 'Puts the product in the busiest kitchen moment of the season.',
  },
  'CON-005': {
    headline: 'Sparkle Dish Liquid: cuts grease even in cold water',
    rationale: 'Leads with the approved cold-water claim, so the proof is the promise.',
  },
};
