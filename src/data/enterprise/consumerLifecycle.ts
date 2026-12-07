/**
 * AUTO-001. The consumer lifecycle a company that sells through retailers runs (Meridian):
 * Prospect, First purchase, Repeat buyer, Loyalty member, Lapsed. Each stage is read from
 * the person's own purchases (src/data/enterprise/commerce.ts) and loyalty tier, so the
 * stages, the tiles and the commerce page agree. Nothing here is a second copy of a record.
 */

import { TODAY } from '@/data/selectors/campaignSelectors';
import type { GovernedTileView } from './scorecard';
import { automationTile, fmtShare } from './automation';
import type { PurchaseRecord } from './commerce';
import type { Individual } from './customerData';

export const CONSUMER_STAGES = ['Prospect', 'First purchase', 'Repeat buyer', 'Loyalty member', 'Lapsed'] as const;
export type ConsumerStage = (typeof CONSUMER_STAGES)[number];

/** A buyer whose last order is older than this is lapsed (the "Lapsed 60 days" trigger). */
export const LAPSED_DAYS = 60;
/** The KPI dictionary's repeat purchase rate: buyers with 2+ purchases in 90 days / buyers. */
export const REPEAT_WINDOW_DAYS = 90;

const DAY_MS = 86_400_000;
const daysBefore = (iso: string, today: string): number => (Date.parse(today) - Date.parse(iso)) / DAY_MS;

type Order = Pick<PurchaseRecord, 'individualId' | 'orderedOn'>;

/** Each person's order dates, oldest first. */
export function ordersByPerson(purchases: readonly Order[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of purchases) out.set(p.individualId, [...(out.get(p.individualId) ?? []), p.orderedOn]);
  for (const dates of out.values()) dates.sort();
  return out;
}

/**
 * Where a consumer stands. No order: Prospect. Last order more than 60 days ago: Lapsed.
 * An advocate holds the loyalty programme's top tier: Loyalty member. Otherwise two or
 * more orders make a Repeat buyer, one a First purchase.
 */
export function consumerStageOf(
  person: Pick<Individual, 'lifecycleStage'>,
  orderDates: readonly string[],
  today: string = TODAY,
): ConsumerStage {
  if (orderDates.length === 0) return 'Prospect';
  if (daysBefore(orderDates[orderDates.length - 1], today) > LAPSED_DAYS) return 'Lapsed';
  if (person.lifecycleStage === 'Advocate') return 'Loyalty member';
  return orderDates.length >= 2 ? 'Repeat buyer' : 'First purchase';
}

/** A gap of more than 60 days between two orders, then an order: a lapsed buyer won back. */
export const wonBack = (orderDates: readonly string[]): boolean =>
  orderDates.some((d, i) => i > 0 && daysBefore(orderDates[i - 1], d) > LAPSED_DAYS);

/** The two consumer tiles beside the consent pass rate. */
export function consumerTiles(
  people: readonly Pick<Individual, 'id'>[],
  orders: ReadonlyMap<string, readonly string[]>,
  today: string = TODAY,
): GovernedTileView[] {
  const recent = people
    .map((p) => (orders.get(p.id) ?? []).filter((d) => daysBefore(d, today) <= REPEAT_WINDOW_DAYS))
    .filter((dates) => dates.length > 0);
  const repeat = recent.filter((dates) => dates.length >= 2).length;
  const back = people.filter((p) => wonBack(orders.get(p.id) ?? [])).length;
  const buyers = people.filter((p) => (orders.get(p.id) ?? []).length > 0).length;
  return [
    automationTile({
      name: 'Repeat purchase rate',
      definition: `Of the consumers in scope who bought in the last ${REPEAT_WINDOW_DAYS} days, the share who bought two or more times.`,
      unitLabel: 'per individual',
      valueText: recent.length > 0 ? fmtShare(repeat / recent.length) : 'No buyers',
      status: recent.length > 0 ? 'No target' : 'No data yet',
      periodLabel: `Last ${REPEAT_WINDOW_DAYS} days`,
    }),
    automationTile({
      name: 'Lapsed buyers won back',
      definition: `Consumers in scope who went more than ${LAPSED_DAYS} days without an order and then bought again.`,
      unitLabel: 'per individual',
      valueText: buyers > 0 ? String(back) : 'No buyers',
      status: buyers > 0 ? 'No target' : 'No data yet',
      periodLabel: 'Order history',
    }),
  ];
}
