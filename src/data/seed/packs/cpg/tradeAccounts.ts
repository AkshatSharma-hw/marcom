/**
 * ACC-001. Meridian's accounts are retailer and distributor trade accounts, so each one
 * carries what a trade or key-account role works: its channel, the SKUs listed against
 * the target range, numeric distribution, trade terms, promotions and sell-in orders.
 *
 * Taken from the data set (31 October 2026), for Sparkle Dish, the brand the accounts sit on:
 *   channel           Master Data, retailers and distributors (RT-IN-001, RT-GB-001, RT-GB-002, DS-IN-001)
 *   listings          Marketing Tool Demo SKU table: SKU-SD-IN-750, SKU-SD-GB-500 (Active) and
 *                     SKU-SD-GB-REF500, the refill pouch planned for 2027-Q1
 *   distribution      Sales, "Distribution, October 2026": Sparkle Dish 75% in India, 96% in the UK.
 *                     The data set holds it per market, not per account, so each account shows its market's.
 *   trade terms       Legal, contract register: CT-2026-0101, CT-2026-0102, CT-2026-0105, CT-2026-0112
 *   orders            Sales, "Sell-in to retailers and distributors", August to October 2026
 *   past promotions   Sales, "Trade promotions": PR-IN-2026-021, PR-IN-2026-023, PR-GB-2026-010
 *
 * Invented, because the data set has none: the two banner accounts (Chain A Online, Group B
 * Convenience) and their figures, the planned and agreed volume and trade spend for the next
 * quarter, and the promotions still to run (status Proposed or Agreed).
 *
 * Money is in EUR thousands in the data set and held here in USD at the October rate.
 */

import type { TradeAccountRow } from '@/data/enterprise/accounts';
import { usdFromEurK } from './base';

const NEXT_QUARTER = 'Nov 2026 to Jan 2027';

const order = (period: string, units: number, eurK: number) => ({ period, units, valueUsd: usdFromEurK(eurK) });

export const TRADE_ACCOUNTS: readonly TradeAccountRow[] = [
  {
    accountName: 'Bazaar Square',
    partnerRef: 'RT-IN-001',
    channel: 'Modern trade',
    distributor: false,
    numericDistributionPct: 75,
    listings: [{ sku: 'SKU-SD-IN-750', product: 'Sparkle Dish Liquid, 750 ml', status: 'Listed' }],
    terms: {
      contractRef: 'CT-2026-0102',
      kind: 'Customer supply and promotion terms',
      expiry: '2026-12-31',
      status: 'Renewal in progress',
      annualValueUsd: usdFromEurK(11_500),
      period: NEXT_QUARTER,
      plannedUnits: 700_000,
      agreedUnits: null,
      plannedSpendUsd: usdFromEurK(180),
      agreedSpendUsd: null,
    },
    promotions: [
      { id: 'PR-IN-2026-021', mechanic: 'Multi-buy', start: '2026-08-04', end: '2026-08-18', status: 'Run', plannedSpendUsd: usdFromEurK(110), actualSpendUsd: usdFromEurK(118), upliftPct: 17.2 },
      { id: 'PR-IN-2026-023', mechanic: 'Multi-buy festive', start: '2026-10-01', end: '2026-10-24', status: 'Run', plannedSpendUsd: usdFromEurK(150), actualSpendUsd: usdFromEurK(162), upliftPct: 21.4 },
      { id: 'PR-IN-2026-031', mechanic: 'Year-end multi-buy', start: '2026-12-01', end: '2026-12-21', status: 'Proposed', plannedSpendUsd: usdFromEurK(120), actualSpendUsd: null, upliftPct: null },
    ],
    orders: [order('2026-08', 216_300, 457.4), order('2026-09', 200_900, 422.6), order('2026-10', 232_050, 485.1)],
  },
  {
    accountName: 'Daily Fresh Grocers',
    partnerRef: 'RT-GB-001',
    channel: 'Modern trade',
    distributor: false,
    numericDistributionPct: 96,
    listings: [
      { sku: 'SKU-SD-GB-500', product: 'Sparkle Dish Liquid, 500 ml', status: 'Listed' },
      { sku: 'SKU-SD-GB-REF500', product: 'Sparkle Dish Refill Pouch, 500 ml', status: 'Proposed' },
    ],
    terms: {
      contractRef: 'CT-2026-0101',
      kind: 'Customer supply and promotion terms',
      expiry: '2027-03-31',
      status: 'Active',
      annualValueUsd: usdFromEurK(12_400),
      period: NEXT_QUARTER,
      plannedUnits: 380_000,
      agreedUnits: 372_000,
      plannedSpendUsd: usdFromEurK(120),
      agreedSpendUsd: usdFromEurK(115),
    },
    promotions: [
      { id: 'PR-GB-2026-015', mechanic: 'Christmas price-off 10%', start: '2026-12-04', end: '2026-12-24', status: 'Agreed', plannedSpendUsd: usdFromEurK(80), actualSpendUsd: null, upliftPct: null },
    ],
    orders: [order('2026-08', 120_360, 538.6), order('2026-09', 110_580, 492.5), order('2026-10', 128_960, 571.9)],
  },
  {
    accountName: 'ValuePoint Discount',
    partnerRef: 'RT-GB-002',
    channel: 'Discount',
    distributor: false,
    numericDistributionPct: 96,
    listings: [
      { sku: 'SKU-SD-GB-500', product: 'Sparkle Dish Liquid, 500 ml', status: 'Listed' },
      { sku: 'SKU-SD-GB-REF500', product: 'Sparkle Dish Refill Pouch, 500 ml', status: 'Proposed' },
    ],
    terms: {
      contractRef: 'CT-2026-0112',
      kind: 'Customer supply and promotion terms',
      expiry: '2027-10-31',
      status: 'Active',
      annualValueUsd: usdFromEurK(9_100),
      period: NEXT_QUARTER,
      plannedUnits: 310_000,
      agreedUnits: 305_000,
      plannedSpendUsd: usdFromEurK(95),
      agreedSpendUsd: usdFromEurK(90),
    },
    promotions: [
      { id: 'PR-GB-2026-010', mechanic: 'Price-off 10%', start: '2026-10-05', end: '2026-10-25', status: 'Run', plannedSpendUsd: usdFromEurK(95), actualSpendUsd: usdFromEurK(88), upliftPct: 12.6 },
    ],
    orders: [order('2026-08', 98_880, 407.5), order('2026-09', 92_070, 377.6), order('2026-10', 103_950, 424.5)],
  },
  {
    accountName: 'Bazaar Square Online',
    partnerRef: 'RT-IN-001',
    channel: 'E-commerce',
    distributor: false,
    numericDistributionPct: 75,
    listings: [{ sku: 'SKU-SD-IN-750', product: 'Sparkle Dish Liquid, 750 ml', status: 'Listed' }],
    terms: {
      contractRef: 'CT-2026-0102',
      kind: "Parent account's supply and promotion terms",
      expiry: '2026-12-31',
      status: 'Renewal in progress',
      annualValueUsd: null,
      period: NEXT_QUARTER,
      plannedUnits: 60_000,
      agreedUnits: 55_000,
      plannedSpendUsd: usdFromEurK(15),
      agreedSpendUsd: usdFromEurK(14),
    },
    promotions: [],
    orders: [],
  },
  {
    accountName: 'Daily Fresh Express',
    partnerRef: 'RT-GB-001',
    channel: 'Convenience',
    distributor: false,
    numericDistributionPct: 96,
    listings: [
      { sku: 'SKU-SD-GB-500', product: 'Sparkle Dish Liquid, 500 ml', status: 'Listed' },
      { sku: 'SKU-SD-GB-REF500', product: 'Sparkle Dish Refill Pouch, 500 ml', status: 'Not listed' },
    ],
    terms: {
      contractRef: 'CT-2026-0101',
      kind: "Parent account's supply and promotion terms",
      expiry: '2027-03-31',
      status: 'Active',
      annualValueUsd: null,
      period: NEXT_QUARTER,
      plannedUnits: 45_000,
      agreedUnits: 45_000,
      plannedSpendUsd: usdFromEurK(10),
      agreedSpendUsd: usdFromEurK(10),
    },
    promotions: [],
    orders: [],
  },
  {
    accountName: 'Shree Ganesh Distributors',
    partnerRef: 'DS-IN-001',
    channel: 'Traditional trade (distributor)',
    distributor: true,
    numericDistributionPct: 75,
    listings: [{ sku: 'SKU-SD-IN-750', product: 'Sparkle Dish Liquid, 750 ml', status: 'Listed' }],
    terms: {
      contractRef: 'CT-2026-0105',
      kind: 'Distribution agreement',
      expiry: '2026-03-31',
      status: 'Expired, operating without a signed contract',
      annualValueUsd: usdFromEurK(2_400),
      period: NEXT_QUARTER,
      plannedUnits: 190_000,
      agreedUnits: null,
      plannedSpendUsd: usdFromEurK(20),
      agreedSpendUsd: null,
    },
    promotions: [
      { id: 'PR-IN-2026-033', mechanic: 'Distributor stock-up scheme', start: '2026-11-15', end: '2026-12-15', status: 'Proposed', plannedSpendUsd: usdFromEurK(18), actualSpendUsd: null, upliftPct: null },
    ],
    orders: [order('2026-08', 62_000, 98.8), order('2026-09', 58_000, 92), order('2026-10', 66_000, 104)],
  },
];
