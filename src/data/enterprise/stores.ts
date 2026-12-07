/**
 * PLAN-008. The store dimension. A store is a retailer's trade account (its id is the
 * retailer id the trade account and master data share, "RT-IN-001"), and campaigns,
 * activities, events, intake requests and plan lines may name one in `storeId`.
 *
 * Store roles hold a store scope: the Store Marketing Manager and the Store Manager hold
 * the store account their title names; the Field and Store Team holds every store in the
 * regions it holds (**Assumption**: its title names a channel, "India Modern Trade", not a
 * store). A pack with no trade accounts has no stores, so nobody there is store scoped.
 *
 * Dependency-light on purpose: the scope filter (accessView.ts) reads it.
 */

import type { TradeAccountRow } from '@/data/enterprise/accounts';
import { TRADE_ACCOUNTS as CPG_TRADE_ACCOUNTS } from '@/data/seed/packs/cpg/tradeAccounts';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';

/** The roles that work one store or a set of stores, not a region. */
export const STORE_SCOPED_ROLES: readonly string[] = ['Store Marketing Manager', 'Store Manager', 'Field and Store Team'];

export interface StoreRecord {
  /** The retailer id, "RT-IN-001". */
  id: string;
  /** "Bazaar Square". */
  name: string;
  /** The market the retailer id names: "RT-IN-001" is in REG-IN. */
  regionId: string;
}

const TRADE_ROWS: Partial<Record<DemoPackId, readonly TradeAccountRow[]>> = { cpg: CPG_TRADE_ACCOUNTS };

/** One store per retailer: a banner account (an online or convenience one) shares its retailer's id and is not a second store. */
export function storeRecords(pack: DemoPackId = activeDemoPackId()): StoreRecord[] {
  const stores: StoreRecord[] = [];
  for (const row of TRADE_ROWS[pack] ?? []) {
    if (row.distributor || stores.some((s) => s.id === row.partnerRef)) continue;
    const market = row.partnerRef.split('-')[1];
    stores.push({ id: row.partnerRef, name: row.accountName, regionId: `REG-${market}` });
  }
  return stores;
}

/** "Bazaar Square" from its account name. */
export const storeNameOf = (account: string): string => account.replace(/ account$/, '');

/** The store a Store Marketing Manager or Store Manager answers for, read from their title. */
export function storeOfPerson(person: { name: string } | undefined): string | null {
  const account = person?.name.split(', ').slice(1).join(', ');
  return account && / account$/.test(account) ? storeNameOf(account) : null;
}

/** The store id behind a store name, if the pack keeps that store. */
export const storeIdOfName = (name: string | null, pack: DemoPackId = activeDemoPackId()): string | undefined =>
  name ? storeRecords(pack).find((s) => s.name === name)?.id : undefined;

/**
 * The stores a person is limited to, or null when they are not store scoped. `regionIds`
 * is what the person holds (null for every region).
 */
export function storeIdsOf(
  person: { role: string; name: string } | undefined,
  regionIds: readonly string[] | null,
  pack: DemoPackId = activeDemoPackId(),
): string[] | null {
  if (!person || !STORE_SCOPED_ROLES.includes(person.role)) return null;
  const stores = storeRecords(pack);
  if (stores.length === 0) return null;
  const named = storeIdOfName(storeOfPerson(person), pack);
  if (named) return [named];
  return stores.filter((s) => regionIds === null || regionIds.includes(s.regionId)).map((s) => s.id);
}

/** Store names for a scope line, in store order. */
export const storeNamesOf = (ids: readonly string[], pack: DemoPackId = activeDemoPackId()): string[] =>
  storeRecords(pack).filter((s) => ids.includes(s.id)).map((s) => s.name);

/** Whether a record's store is one of the held stores. A record with no store is not a store record. */
export const storeHeld = (row: { storeId?: string }, storeIds: readonly string[] | null): boolean =>
  storeIds === null || (row.storeId !== undefined && storeIds.includes(row.storeId));
