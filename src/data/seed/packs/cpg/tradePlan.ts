/**
 * CHAN-008 (Assumption, approved 2 Dec: "add the missing KPIs and data"). Meridian's trade
 * plans: one per market, each split by retailer into retailer promotions, listing fees,
 * shelf and display, and retail media, for the next quarter.
 *
 * Retailers are the data set's (Master Data, retailers and distributors): Bazaar Square
 * (RT-IN-001, with its online store), Shree Ganesh Distributors (DS-IN-001), Daily Fresh
 * Grocers (RT-GB-001), ValuePoint Discount (RT-GB-002) and Costwise Club (RT-US-001), each
 * with the brands it lists. PR-IN-2026-031 and the refill pouch listing are the data set's;
 * every other line and every amount is invented, in EUR thousands, held in USD at the
 * October rate like the rest of the pack.
 */

import type { TradeChannelLine, TradePlan } from '@/data/enterprise/tradePlan';
import { BW, GB, GP, HT, IN, SD, SH, US, usdFromEurK } from './base';

const QUARTER = 'Nov 2026 to Jan 2027';

export const TRADE_PLANS: readonly TradePlan[] = [
  { id: 'TPL-IN', name: 'India modern trade plan', regionId: IN, period: QUARTER, segmentName: 'Modern trade shoppers, India', ownerRole: 'Trade Marketing Specialist' },
  { id: 'TPL-GB', name: 'UK grocery and discount trade plan', regionId: GB, period: QUARTER, segmentName: 'Modern trade shoppers, UK', ownerRole: 'Trade Marketer' },
  { id: 'TPL-US', name: 'US club trade plan', regionId: US, period: QUARTER, segmentName: 'Club shoppers, US', ownerRole: 'Trade Marketer' },
];

const line = (
  id: string,
  planId: string,
  retailerId: string,
  retailerName: string,
  retailChannel: string,
  brandId: string,
  kind: TradeChannelLine['kind'],
  description: string,
  eurK: number,
  status: TradeChannelLine['status'],
): TradeChannelLine => ({ id, planId, retailerId, retailerName, retailChannel, brandId, kind, description, amount: usdFromEurK(eurK), status });

export const TRADE_LINES: readonly TradeChannelLine[] = [
  line('TRL-001', 'TPL-IN', 'RT-IN-001', 'Bazaar Square', 'Modern trade', SD, 'Retailer promotion', 'Year-end multi-buy, Sparkle Dish 750 ml (PR-IN-2026-031)', 120, 'Planned'),
  line('TRL-002', 'TPL-IN', 'RT-IN-001', 'Bazaar Square', 'Modern trade', SD, 'Shelf and display', 'Festive gondola ends in 40 stores', 35, 'Agreed'),
  line('TRL-003', 'TPL-IN', 'RT-IN-001', 'Bazaar Square', 'Modern trade', SH, 'Listing fee', 'Silk Hair Repair Ritual range, two SKUs', 28, 'Agreed'),
  line('TRL-004', 'TPL-IN', 'RT-IN-001', 'Bazaar Square', 'Modern trade', GP, 'Retail media', 'Sponsored search on the Bazaar Square app, Glow Pure serum', 22, 'Planned'),
  line('TRL-005', 'TPL-IN', 'RT-IN-001-ONL', 'Bazaar Square Online', 'E-commerce', SD, 'Retail media', 'Homepage banner and sponsored listings', 18, 'Agreed'),
  line('TRL-006', 'TPL-IN', 'RT-IN-001-ONL', 'Bazaar Square Online', 'E-commerce', SH, 'Retailer promotion', 'Shampoo and conditioner bundle offer', 15, 'Planned'),
  line('TRL-007', 'TPL-IN', 'DS-IN-001', 'Shree Ganesh Distributors', 'Traditional trade (distributor)', SD, 'Retailer promotion', 'Outlet scheme for neighbourhood stores', 40, 'Committed'),
  line('TRL-008', 'TPL-IN', 'DS-IN-001', 'Shree Ganesh Distributors', 'Traditional trade (distributor)', BW, 'Shelf and display', 'Counter display units in 300 outlets', 12, 'Planned'),
  line('TRL-009', 'TPL-GB', 'RT-GB-001', 'Daily Fresh Grocers', 'Modern trade', SD, 'Retailer promotion', 'Half-price fortnight, Sparkle Dish 500 ml', 90, 'Agreed'),
  line('TRL-010', 'TPL-GB', 'RT-GB-001', 'Daily Fresh Grocers', 'Modern trade', SD, 'Listing fee', 'Refill pouch listing for 2027-Q1 (SKU-SD-GB-REF500)', 30, 'Planned'),
  line('TRL-011', 'TPL-GB', 'RT-GB-002', 'ValuePoint Discount', 'Discount', BW, 'Shelf and display', 'Pallet displays in the laundry aisle', 20, 'Planned'),
  line('TRL-012', 'TPL-GB', 'RT-GB-002', 'ValuePoint Discount', 'Discount', BW, 'Retailer promotion', 'Two-for-one on the 1 L pack', 45, 'Agreed'),
  line('TRL-013', 'TPL-US', 'RT-US-001', 'Costwise Club', 'Club', HT, 'Retailer promotion', 'Club pack instant savings', 110, 'Committed'),
  line('TRL-014', 'TPL-US', 'RT-US-001', 'Costwise Club', 'Club', SH, 'Retail media', 'Sponsored placements in the Costwise Club app', 25, 'Planned'),
];
