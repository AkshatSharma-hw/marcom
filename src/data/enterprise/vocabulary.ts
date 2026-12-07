/**
 * XC-010 (decision of 2 Dec). One table of B2B words and the consumer and trade words a
 * company that sells through retailers reads in their place.
 *
 * The data model keeps its shape: a mixed brand (Meridian's Sparkle Dish) keeps its trade
 * accounts, deals, trade social accounts and the pipeline in the Attribution headline.
 * Only the words change, and only on the pages that still showed B2B words: the brief form
 * (CRE-004), the channel plan header (CHAN-007), Attribution (ATTR-003, ATTR-004) and the
 * social account types (SOC-006). Other companies read every word as it is.
 *
 * Dependency-light on purpose: social.ts and attribution.ts read it at module level.
 */

import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { PACK_PROFILES } from './packProfiles';
import type { BusinessModel, MeasureUnit } from './types';

/** B2B word → the word a retailer-selling company reads. Keys are the words as the pages print them. */
export const RETAIL_TERMS: Readonly<Record<string, string>> = {
  /* XC-010's replacements. */
  Pipeline: 'Sell-in value',
  pipeline: 'sell-in value',
  'Open pipeline': 'Open sell-in value',
  'Win rate': 'Distribution gain',
  Opportunity: 'Listing or promotion deal',
  opportunity: 'listing or promotion deal',
  opportunities: 'listing and promotion deals',
  'Buying committee': 'Customer contacts',
  'Joint success plan': 'Joint business plan',
  Salesforce: 'CRM (retail accounts)',
  'Accounts & ABM': 'Trade accounts',
  'Cost per acquisition': 'Cost per trial',
  /* ATTR-004: the account view reads as trade accounts, the sales channel as the account team. */
  Account: 'Trade account',
  account: 'trade account',
  'Account influence': 'Trade account influence',
  'B2B accounts': 'trade accounts',
  'B2C profiles': 'shoppers',
  'Sales outreach': 'Account team visits',
  /* SOC-006: the trade-facing social accounts stay and read as trade channels. */
  'Professional network': 'Trade network',
  Professional: 'Trade',
  'Industry community': 'Retailer community',
  Community: 'Retailer',
};

/** A company whose accounts are the retailers and distributors it sells through (AUTO-002). */
export const sellsThroughRetail = (pack: DemoPackId = activeDemoPackId()): boolean =>
  Boolean(PACK_PROFILES[pack]?.tradeAccounts);

/** The word this company reads for a B2B word: itself, unless the company sells through retailers. */
export function term(word: string, pack: DemoPackId = activeDemoPackId()): string {
  return sellsThroughRetail(pack) ? (RETAIL_TERMS[word] ?? word) : word;
}

/**
 * CHAN-007, CRE-004. The business model a consumer-facing page shows. A mixed brand of a
 * company that sells through retailers sells to consumers; its B2B side is its trade
 * accounts, which have their own pages. Data and totals still read the stored model.
 */
export function consumerFacingModel(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): BusinessModel {
  return model === 'mixed' && sellsThroughRetail(pack) ? 'B2C' : model;
}

/** ATTR-003. What one unit of a figure is printed as: "purchase" for every brand of a retailer-selling company. */
export const unitWord = (unit: MeasureUnit | '', pack: DemoPackId = activeDemoPackId()): string =>
  unit && sellsThroughRetail(pack) ? 'purchase' : unit;

/**
 * CRE-004. Register channels that reach the trade, not shoppers: a consumer brief does not
 * offer them (trade shows stay in the register as a trade channel, CHAN-007).
 */
export const TRADE_ONLY_CHANNEL_KINDS: readonly string[] = ['trade-show'];
