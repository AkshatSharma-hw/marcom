/**
 * CAL-004. Trade promotions on the Calendar, by retailer and week. The promotions are the
 * trade accounts' own (ACC-001: the data set's "Trade promotions" plus the proposed and
 * agreed ones still to run), so the Calendar and the account page read one record.
 *
 * A promotion takes its brand and region from its account. The data set holds no store
 * promotion such as the fix list's "Silk Hair 2+1 at Bazaar Square": every Meridian trade
 * account sits on Sparkle Dish, so that is what the layer shows.
 */

import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { getAccountsSeed, type TradePromotion } from './accounts';
import { shortWindow } from './storePromotion';

export interface TradePromotionEntry extends TradePromotion {
  accountId: string;
  /** The retailer or distributor the promotion runs with. */
  retailer: string;
  distributor: boolean;
  brandId: string;
  regionId: string;
}

const cache = new Map<DemoPackId, TradePromotionEntry[]>();

/** Every trade promotion in a pack, by start date. Empty for a company that sells B2B. */
export function tradePromotionEntries(pack: DemoPackId = activeDemoPackId()): TradePromotionEntry[] {
  const cached = cache.get(pack);
  if (cached) return cached;
  const seed = getAccountsSeed(pack);
  const entries = seed.trade.flatMap((facts) => {
    const account = seed.accounts.find((a) => a.id === facts.accountId);
    if (!account) return [];
    return facts.promotions.map((p) => ({
      ...p,
      accountId: account.id,
      retailer: account.name,
      distributor: facts.distributor,
      brandId: account.brandIds[0] ?? '',
      regionId: account.regionId,
    }));
  });
  entries.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  cache.set(pack, entries);
  return entries;
}

export interface TradeCalendarScope {
  brandId?: string;
  regionId?: string;
  /** What the person may see at all; a promotion outside them is left out. */
  brandIds: readonly string[];
  regionIds: readonly string[];
}

/** The promotions that overlap the window, in the scope in force and the person's own. */
export function tradePromotionsInRange(
  entries: readonly TradePromotionEntry[],
  scope: TradeCalendarScope,
  start: string,
  end: string,
): TradePromotionEntry[] {
  return entries.filter(
    (e) =>
      e.start <= end &&
      e.end >= start &&
      scope.brandIds.includes(e.brandId) &&
      scope.regionIds.includes(e.regionId) &&
      (!scope.brandId || e.brandId === scope.brandId) &&
      (!scope.regionId || e.regionId === scope.regionId),
  );
}

/** "Sparkle Dish Multi-buy festive at Bazaar Square, Oct 1-24". */
export const tradePromotionLabel = (e: Pick<TradePromotionEntry, 'mechanic' | 'retailer' | 'start' | 'end'>, brandName: string): string =>
  `${brandName} ${e.mechanic} at ${e.retailer}, ${shortWindow(e.start, e.end)}`;

/** The Monday of the week a date falls in (ISO). */
export function weekStartOf(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  const offset = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
}
