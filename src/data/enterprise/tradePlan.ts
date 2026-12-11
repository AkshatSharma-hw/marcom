/**
 * CHAN-008. The trade view of Channel strategy: what a company that sells through retailers
 * spends with each retailer (retailer promotions, listing fees, shelf and display, retail
 * media), per market plan. Trade lines are channel lines that name their retailer. They
 * are planned as amounts against the retailer, so they stay out of the mix planner's
 * segment allocation, which would otherwise spread them by weight.
 *
 * The view is read-only. It is shown to the trade roles and the people they report to,
 * on a company that has trade plans; everyone else keeps the five tabs they have.
 */

import type { AppRole } from '@/data/types';
import { TRADE_LINES as CPG_TRADE_LINES, TRADE_PLANS as CPG_TRADE_PLANS } from '@/data/seed/packs/cpg/tradePlan';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';

/** The four kinds of trade spend, in the order the view shows them. */
export const TRADE_SPEND_KINDS = ['Retailer promotion', 'Listing fee', 'Shelf and display', 'Retail media'] as const;
export type TradeSpendKind = (typeof TRADE_SPEND_KINDS)[number];

export interface TradePlan {
  id: string;
  name: string;
  /** The market the plan is for. A region-limited role sees its own market's plan. */
  regionId: string;
  period: string;
  /** The trade segment the plan works: the shoppers of the retailers in it. */
  segmentName: string;
  /** The role whose holder owns the plan. */
  ownerRole: AppRole;
}

export interface TradeChannelLine {
  id: string;
  planId: string;
  /** The retailer or distributor the money is spent with (the data set's retailer id). */
  retailerId: string;
  retailerName: string;
  /** Modern trade, E-commerce, Discount, Club, Traditional trade (distributor). */
  retailChannel: string;
  brandId: string;
  kind: TradeSpendKind;
  description: string;
  /** Held in USD, as every amount; shown in the company's currency. */
  amount: number;
  status: 'Planned' | 'Agreed' | 'Committed';
}

export interface TradePlanSeed {
  plans: TradePlan[];
  lines: TradeChannelLine[];
}

/** CHAN-008. Who opens the Trade tab: the trade roles, the VP of Retail they report to, and the CMO. */
export const TRADE_VIEW_ROLES: readonly AppRole[] = ['CMO', 'VP of Retail', 'Trade Marketer', 'Trade Marketing Specialist'];
/** The roles whose page opens on the Trade tab. */
export const TRADE_HOME_ROLES: readonly AppRole[] = ['Trade Marketer', 'Trade Marketing Specialist'];

export const canSeeTradeView = (role: AppRole, seed: TradePlanSeed = getTradePlanSeed()): boolean =>
  seed.plans.length > 0 && TRADE_VIEW_ROLES.includes(role);

export function getTradePlanSeed(pack: DemoPackId = activeDemoPackId()): TradePlanSeed {
  if (pack !== 'cpg') return { plans: [], lines: [] };
  return { plans: [...CPG_TRADE_PLANS], lines: [...CPG_TRADE_LINES] };
}

/** The plans this person reaches: every plan, or their own regions' plans for a region-limited role. */
export function tradePlansInReach(plans: readonly TradePlan[], regionIds: readonly string[] | undefined): TradePlan[] {
  return plans.filter((p) => !regionIds || regionIds.length === 0 || regionIds.includes(p.regionId));
}

export interface RetailerRow {
  id: string;
  retailerName: string;
  retailChannel: string;
  byKind: Record<TradeSpendKind, number>;
  total: number;
  lines: number;
}

/** CHAN-008. The plan's lines on the held brands, one row per retailer, largest spend first. */
export function tradeByRetailer(lines: readonly TradeChannelLine[]): RetailerRow[] {
  const rows = new Map<string, RetailerRow>();
  for (const line of lines) {
    const row = rows.get(line.retailerId) ?? {
      id: line.retailerId,
      retailerName: line.retailerName,
      retailChannel: line.retailChannel,
      byKind: Object.fromEntries(TRADE_SPEND_KINDS.map((k) => [k, 0])) as Record<TradeSpendKind, number>,
      total: 0,
      lines: 0,
    };
    row.byKind[line.kind] += line.amount;
    row.total += line.amount;
    row.lines += 1;
    rows.set(line.retailerId, row);
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.retailerName.localeCompare(b.retailerName, DEFAULT_LOCALE));
}

/** The lines of one plan on the brands this person holds. */
export const tradeLinesOf = (lines: readonly TradeChannelLine[], planId: string, heldBrandIds: readonly string[]): TradeChannelLine[] =>
  lines.filter((l) => l.planId === planId && heldBrandIds.includes(l.brandId));
